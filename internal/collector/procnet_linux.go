//go:build linux

package collector

import (
	"bufio"
	"encoding/binary"
	"encoding/hex"
	"net/netip"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	"netwho/internal/model"
)

type sockKey struct {
	proto         string
	local, remote netip.AddrPort
}

type listenEnt struct {
	addr  netip.Addr
	inode uint64
}

// resolver maps a local socket to the service that owns it:
// socket tuple -> inode (/proc/net/*) -> pid (/proc/*/fd) -> cgroup (systemd unit / container) or process name.
// Only used from the collector's single goroutine, so no locking.
type resolver struct {
	docker *dockerIndex
	rules  map[string]string

	exact  map[sockKey]uint64
	listen map[string][]listenEnt // "tcp/443"
	sockAt time.Time

	inodePID map[uint64]int
	inodeAt  time.Time

	pidSvc map[int]pidEntry
}

type pidEntry struct {
	svc model.Service
	at  time.Time
}

func newResolver(d *dockerIndex, rules map[string]string) *resolver {
	return &resolver{docker: d, rules: rules, pidSvc: map[int]pidEntry{}, inodePID: map[uint64]int{}}
}

// refreshSockets re-reads the socket tables if older than maxAge.
func (r *resolver) refreshSockets(maxAge time.Duration) {
	if r.exact != nil && time.Since(r.sockAt) < maxAge {
		return
	}
	r.exact = map[sockKey]uint64{}
	r.listen = map[string][]listenEnt{}
	for _, p := range []struct{ file, proto string }{
		{"/proc/net/tcp", "tcp"}, {"/proc/net/tcp6", "tcp"},
		{"/proc/net/udp", "udp"}, {"/proc/net/udp6", "udp"},
	} {
		r.readSockFile(p.file, p.proto)
	}
	r.sockAt = time.Now()
}

func (r *resolver) readSockFile(path, proto string) {
	f, err := os.Open(path)
	if err != nil {
		return
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	sc.Buffer(make([]byte, 64*1024), 64*1024)
	sc.Scan() // header
	for sc.Scan() {
		fs := strings.Fields(sc.Text())
		if len(fs) < 10 {
			continue
		}
		local, ok1 := parseHexAddrPort(fs[1])
		remote, ok2 := parseHexAddrPort(fs[2])
		if !ok1 || !ok2 {
			continue
		}
		inode, _ := strconv.ParseUint(fs[9], 10, 64)
		st := fs[3]
		isListen := (proto == "tcp" && st == "0A") || (proto == "udp" && remote.Port() == 0)
		if isListen {
			k := proto + "/" + strconv.Itoa(int(local.Port()))
			r.listen[k] = append(r.listen[k], listenEnt{local.Addr(), inode})
		} else if inode != 0 {
			r.exact[sockKey{proto, local, remote}] = inode
		}
	}
}

// parseHexAddrPort parses "0100007F:0050" (IPv4) or a 32-hex-digit IPv6 address, in host byte order words.
func parseHexAddrPort(s string) (netip.AddrPort, bool) {
	a, p, ok := strings.Cut(s, ":")
	if !ok {
		return netip.AddrPort{}, false
	}
	port, err := strconv.ParseUint(p, 16, 16)
	if err != nil {
		return netip.AddrPort{}, false
	}
	raw, err := hex.DecodeString(a)
	if err != nil || (len(raw) != 4 && len(raw) != 16) {
		return netip.AddrPort{}, false
	}
	// each 32-bit word is printed in host byte order
	b := make([]byte, len(raw))
	for i := 0; i < len(raw); i += 4 {
		w := binary.BigEndian.Uint32(raw[i : i+4])
		binary.NativeEndian.PutUint32(b[i:i+4], w)
	}
	addr, _ := netip.AddrFromSlice(b)
	return netip.AddrPortFrom(addr.Unmap(), uint16(port)), true
}

// lookup finds the owner of a local socket. inbound prefers the listening socket,
// since accepted-but-pending connections have no inode yet.
func (r *resolver) lookup(proto string, local, remote netip.AddrPort, inbound bool) (model.Service, bool) {
	if inbound { // rules name served ports; an outbound flow's local port is ephemeral
		if svc, ok := RuleService(r.rules, proto, local.Port()); ok {
			return svc, true
		}
	}
	if proto != "tcp" && proto != "udp" {
		return model.Service{}, false
	}
	exact := func() (uint64, bool) {
		i, ok := r.exact[sockKey{proto, local, remote}]
		return i, ok
	}
	listen := func() (uint64, bool) {
		for _, e := range r.listen[proto+"/"+strconv.Itoa(int(local.Port()))] {
			if e.addr.IsUnspecified() || e.addr == local.Addr() {
				return e.inode, true
			}
		}
		return 0, false
	}
	first, second := exact, listen
	if inbound {
		first, second = listen, exact
	}
	inode, ok := first()
	fromListen := ok && inbound
	if !ok {
		inode, ok = second()
		fromListen = ok && !inbound
	}
	if !ok {
		return model.Service{}, false
	}
	kernel := model.Service{
		Key:  "kernel:" + proto + "/" + strconv.Itoa(int(local.Port())),
		Name: "内核 " + proto + "/" + strconv.Itoa(int(local.Port())),
		Kind: model.KindKernel,
	}
	if inode == 0 { // socket owned by the kernel itself, e.g. WireGuard
		return kernel, true
	}
	pid, ok := r.pidOf(inode)
	if !ok {
		// a listening socket no process holds, even after a full fd scan newer than
		// the socket table: a kernel socket (some kernels show WireGuard with an inode)
		// The socket must still exist after that scan: a closed one is just gone, not kernel-owned.
		if fromListen && r.inodeAt.After(r.sockAt) {
			r.refreshSockets(0)
			if i2, still := listen(); still && i2 == inode {
				return kernel, true
			}
		}
		return model.Service{}, false
	}
	return r.serviceOfPID(pid), true
}

func (r *resolver) pidOf(inode uint64) (int, bool) {
	if pid, ok := r.inodePID[inode]; ok {
		if _, err := os.Stat("/proc/" + strconv.Itoa(pid)); err == nil {
			return pid, true
		}
	}
	if time.Since(r.inodeAt) < time.Second {
		return 0, false
	}
	r.scanFDs()
	pid, ok := r.inodePID[inode]
	return pid, ok
}

// scanFDs rebuilds inode -> pid from /proc/*/fd.
func (r *resolver) scanFDs() {
	r.inodeAt = time.Now()
	m := make(map[uint64]int, len(r.inodePID))
	procs, _ := os.ReadDir("/proc")
	for _, p := range procs {
		pid, err := strconv.Atoi(p.Name())
		if err != nil {
			continue
		}
		dir := "/proc/" + p.Name() + "/fd"
		fds, err := os.ReadDir(dir)
		if err != nil {
			continue
		}
		for _, fd := range fds {
			link, err := os.Readlink(dir + "/" + fd.Name())
			if err != nil || !strings.HasPrefix(link, "socket:[") {
				continue
			}
			inode, err := strconv.ParseUint(link[8:len(link)-1], 10, 64)
			if err == nil {
				if _, dup := m[inode]; !dup {
					m[inode] = pid
				}
			}
		}
	}
	r.inodePID = m
	// drop stale pid cache entries
	for pid, e := range r.pidSvc {
		if time.Since(e.at) > 2*time.Minute {
			delete(r.pidSvc, pid)
		}
	}
}

var (
	reDockerScope = regexp.MustCompile(`(?:docker-|/docker/|libpod-)([0-9a-f]{64})`)
)

// serviceOfPID names the owner: container > systemd unit > process name.
func (r *resolver) serviceOfPID(pid int) model.Service {
	if e, ok := r.pidSvc[pid]; ok && time.Since(e.at) < time.Minute {
		return e.svc
	}
	svc := r.computeService(pid)
	r.pidSvc[pid] = pidEntry{svc, time.Now()}
	return svc
}

func (r *resolver) computeService(pid int) model.Service {
	base := "/proc/" + strconv.Itoa(pid)
	comm := readTrim(base + "/comm")
	if comm == "" {
		comm = "pid-" + strconv.Itoa(pid)
	}
	// docker-proxy forwards published ports in userland: charge the container it serves.
	if comm == "docker-proxy" {
		args := strings.Split(readTrim(base+"/cmdline"), "\x00")
		for i := 0; i+1 < len(args); i++ {
			if args[i] == "-container-ip" {
				if a, err := netip.ParseAddr(args[i+1]); err == nil {
					if name, ok := r.docker.nameByIP(a); ok {
						return model.Service{Key: "docker:" + name, Name: name, Kind: model.KindDocker}
					}
				}
			}
		}
	}
	cg := readTrim(base + "/cgroup")
	if m := reDockerScope.FindStringSubmatch(cg); m != nil {
		name := r.docker.nameByID(m[1])
		return model.Service{Key: "docker:" + name, Name: name, Kind: model.KindDocker}
	}
	unit := ""
	for _, line := range strings.Split(cg, "\n") {
		parts := strings.SplitN(line, ":", 3)
		if len(parts) != 3 {
			continue
		}
		for _, c := range strings.Split(parts[2], "/") {
			if strings.HasSuffix(c, ".service") && !strings.HasPrefix(c, "user@") {
				unit = c
			}
		}
		if unit != "" {
			break
		}
	}
	if unit != "" {
		name := strings.TrimSuffix(filepath.Base(unit), ".service")
		return model.Service{Key: "systemd:" + name, Name: name, Kind: model.KindSystemd}
	}
	return model.Service{Key: "proc:" + comm, Name: comm, Kind: model.KindProcess}
}

func readTrim(path string) string {
	b, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(b))
}
