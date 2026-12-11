//go:build linux

package collector

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/netip"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/mdlayher/netlink"
	"github.com/ti-mo/conntrack"
	"github.com/ti-mo/netfilter"

	"netwho/internal/model"
)

// conntrackCollector attributes traffic using the kernel's per-connection byte counters
// (nf_conntrack_acct). Polling a dump gives deltas for live connections; DESTROY events
// deliver the final counters of connections that end between polls; NEW events let us
// resolve the owning process while its socket still exists.
type conntrackCollector struct {
	opts     Options
	docker   *dockerIndex
	res      *resolver
	addrs    *addrSet
	external []string

	flows      map[flowKey]*flowState
	tombstones map[flowKey]time.Time
	gen        uint64
	pending    map[flowKey]bool

	acc      map[accKey]*model.FlowDelta
	internal uint64

	prevIf map[string]ifCounters

	rulesCh chan map[string]string

	mu       sync.Mutex
	status   model.Status
	nftAdded bool
}

type flowKey struct {
	id       uint32
	proto    uint8
	src, dst netip.AddrPort
}

type flowState struct {
	orig, reply uint64
	attr        *attribution
	seen        uint64
	tries       int
	// bytes held back while the owner is still unconfirmed, so they are not
	// charged to a guess (e.g. the previous container that had the same IP)
	heldO, heldR uint64
}

// attribution says how a connection's bytes are charged.
type attribution struct {
	svc      model.Service
	proto    string
	dir      string
	port     uint16
	remote   string
	relay    bool // traffic passes through: count orig+reply both ways
	internal bool // both ends local/inner, not internet traffic
	resolved bool
	// socket to look up for host-local flows
	lookup      bool
	local, peer netip.AddrPort
	// container / inner host behind a bridge or tunnel
	innerIP netip.Addr
	innerIf string
}

type accKey struct {
	svc, proto, dir, remote string
	port                    uint16
}

// New returns the Linux conntrack collector.
func New(opts Options) (Collector, error) {
	host, _ := os.Hostname()
	c := &conntrackCollector{
		opts:       opts,
		docker:     newDockerIndex(opts.DockerSock),
		flows:      map[flowKey]*flowState{},
		tombstones: map[flowKey]time.Time{},
		pending:    map[flowKey]bool{},
		acc:        map[accKey]*model.FlowDelta{},
		prevIf:     map[string]ifCounters{},
		rulesCh:    make(chan map[string]string, 1),
		status:     model.Status{Collector: "conntrack", Hostname: host, ConntrackMax: readConntrackMax()},
	}
	c.res = newResolver(c.docker, cloneRules(opts.Rules))
	return c, nil
}

func cloneRules(in map[string]string) map[string]string {
	out := make(map[string]string, len(in))
	for k, v := range in {
		out[k] = v
	}
	return out
}

func (c *conntrackCollector) SetRules(rules map[string]string) {
	cp := cloneRules(rules)
	for {
		select {
		case c.rulesCh <- cp:
			return
		default:
			select {
			case <-c.rulesCh:
			default:
			}
		}
	}
}

func readConntrackMax() int {
	for _, p := range []string{
		"/proc/sys/net/netfilter/nf_conntrack_max",
		"/proc/sys/net/nf_conntrack_max",
	} {
		if s := readTrim(p); s != "" {
			if n, err := strconv.Atoi(s); err == nil && n > 0 {
				return n
			}
		}
	}
	return 0
}

func (c *conntrackCollector) Status() model.Status {
	c.mu.Lock()
	defer c.mu.Unlock()
	s := c.status
	s.Warnings = append([]string(nil), s.Warnings...)
	return s
}

func (c *conntrackCollector) setStatus(f func(s *model.Status)) {
	c.mu.Lock()
	f(&c.status)
	c.mu.Unlock()
}

func (c *conntrackCollector) Run(ctx context.Context, out chan<- model.Batch) error {
	warnings := c.prepareKernel()
	dump, err := conntrack.Dial(nil)
	if err != nil {
		return fmt.Errorf("open conntrack netlink (need root / CAP_NET_ADMIN): %w", err)
	}
	defer dump.Close()
	if c.nftAdded {
		defer removeNftHook()
	}

	c.refreshTopology()
	c.docker.refresh(0)
	go c.docker.watch(ctx)

	events := make(chan conntrack.Event, 65536)
	go c.listenLoop(ctx, events)

	// baseline: connections that existed before we started are not charged for past bytes
	if err := c.poll(dump, true); err != nil {
		return err
	}
	if saved := c.loadIfState(); saved != nil {
		c.prevIf = saved // the first tick then includes bytes sent while we were restarting
	} else {
		c.readIfaces(true)
	}
	c.setStatus(func(s *model.Status) {
		s.Conntrack = true
		s.Warnings = warnings
		s.Docker = c.docker.available()
		s.ExternalIfs = c.external
		s.TrackedFlows = len(c.flows)
		s.ConntrackMax = readConntrackMax()
	})

	tick := time.NewTicker(c.opts.Interval)
	defer tick.Stop()
	resolveTick := time.NewTicker(500 * time.Millisecond)
	defer resolveTick.Stop()
	topoTick := time.NewTicker(30 * time.Second)
	defer topoTick.Stop()
	last := time.Now()

	// one tick: charge everything since the previous tick and hand it to the aggregator
	emit := func(now time.Time) {
		if err := c.poll(dump, false); err != nil {
			log.Printf("conntrack dump: %v", err)
		}
		active := make(map[string]int)
		for _, st := range c.flows {
			if st.attr == nil || st.attr.internal {
				continue
			}
			svc := st.attr.svc
			if svc.Key == "" {
				svc = unknownService(st.attr)
			}
			active[svc.Key]++
		}
		b := model.Batch{
			Time:        now,
			Interval:    now.Sub(last),
			Ifaces:      c.readIfaces(false),
			Internal:    c.internal,
			ActiveFlows: active,
		}
		last = now
		for _, d := range c.acc {
			b.Flows = append(b.Flows, *d)
		}
		c.acc = map[accKey]*model.FlowDelta{}
		c.internal = 0
		totalFlows := len(c.flows)
		ctMax := readConntrackMax()
		c.setStatus(func(s *model.Status) {
			s.TrackedFlows = totalFlows
			if ctMax > 0 {
				s.ConntrackMax = ctMax
			}
		})
		out <- b // the aggregator reads until this collector returns, so this never blocks forever
	}

	for {
		select {
		case <-ctx.Done():
			// drain queued events (DESTROYs carry final counters), emit a last tick, remember NIC counters
			for drained := false; !drained; {
				select {
				case ev := <-events:
					c.handleEvent(ev)
				default:
					drained = true
				}
			}
			emit(time.Now())
			c.saveIfState()
			return nil
		case ev := <-events:
			c.handleEvent(ev)
		case rules := <-c.rulesCh:
			c.applyRules(rules)
		case <-resolveTick.C:
			c.resolvePending()
		case <-topoTick.C:
			c.refreshTopology()
			c.docker.refresh(0)
			c.setStatus(func(s *model.Status) {
				s.Docker = c.docker.available()
				s.ExternalIfs = c.external
			})
		case now := <-tick.C:
			emit(now)
		}
	}
}

// ifState lets a quick restart (upgrade, config change) continue from the NIC counters
// the previous process last saw, so traffic during the gap still counts toward the total.
type ifState struct {
	BootID string               `json:"boot_id"`
	Time   time.Time            `json:"time"`
	Ifaces map[string][2]uint64 `json:"ifaces"`
}

const ifStateMaxGap = 2 * time.Minute

func (c *conntrackCollector) saveIfState() {
	if c.opts.StateFile == "" {
		return
	}
	st := ifState{BootID: readTrim("/proc/sys/kernel/random/boot_id"), Time: time.Now(), Ifaces: map[string][2]uint64{}}
	for n, v := range c.prevIf {
		st.Ifaces[n] = [2]uint64{v.rx, v.tx}
	}
	if b, err := json.Marshal(st); err == nil {
		_ = os.WriteFile(c.opts.StateFile, b, 0o600)
	}
}

// loadIfState returns the saved counters when the previous run ended moments ago on this boot.
func (c *conntrackCollector) loadIfState() map[string]ifCounters {
	if c.opts.StateFile == "" {
		return nil
	}
	b, err := os.ReadFile(c.opts.StateFile)
	_ = os.Remove(c.opts.StateFile)
	var st ifState
	if err != nil || json.Unmarshal(b, &st) != nil {
		return nil
	}
	if st.BootID != readTrim("/proc/sys/kernel/random/boot_id") || time.Since(st.Time) > ifStateMaxGap || time.Since(st.Time) < 0 {
		return nil
	}
	out := map[string]ifCounters{}
	for n, v := range st.Ifaces {
		out[n] = ifCounters{v[0], v[1]}
	}
	return out
}

// prepareKernel makes sure conntrack tracks connections and counts bytes.
func (c *conntrackCollector) prepareKernel() []string {
	var warns []string
	const acctPath = "/proc/sys/net/netfilter/nf_conntrack_acct"
	defer c.setStatus(func(s *model.Status) { s.Accounting = readTrim(acctPath) == "1" })
	if !c.opts.EnsureConntrack {
		if readTrim(acctPath) != "1" {
			warns = append(warns, "nf_conntrack_acct 未开启，按服务统计将为 0（去掉 -ensure-conntrack=false 让程序自动开启）")
		}
		return warns
	}
	if _, err := os.Stat(acctPath); err != nil {
		_ = exec.Command("modprobe", "nf_conntrack").Run()
	}
	if err := os.WriteFile(acctPath, []byte("1"), 0o644); err != nil {
		warns = append(warns, "无法开启 nf_conntrack_acct: "+err.Error())
	}

	// Conntrack only tracks a netns once some netfilter rule needs it (Docker, ufw, firewalld do).
	// A tiny accept-only nft table with a "ct state" match guarantees tracking without filtering anything.
	if _, err := exec.LookPath("nft"); err != nil {
		warns = append(warns, "未找到 nft 命令：若系统没有防火墙/Docker，conntrack 可能未启用，请安装 nftables")
		return warns
	}
	// the table name is ours: remove it on exit even if a crashed earlier run left it behind
	c.nftAdded = exec.Command("nft", "list", "table", "inet", "netwho").Run() == nil
	if !c.nftAdded {
		rules := `table inet netwho {
	chain pre { type filter hook prerouting priority -150; policy accept; ct state new counter; }
	chain out { type filter hook output priority -150; policy accept; ct state new counter; }
}`
		cmd := exec.Command("nft", "-f", "-")
		cmd.Stdin = strings.NewReader(rules)
		if outp, err := cmd.CombinedOutput(); err != nil {
			warns = append(warns, "添加 nft conntrack 钩子失败: "+strings.TrimSpace(string(outp)))
		} else {
			c.nftAdded = true
		}
	}
	return warns
}

func removeNftHook() {
	_ = exec.Command("nft", "delete", "table", "inet", "netwho").Run()
}

func (c *conntrackCollector) listenLoop(ctx context.Context, events chan<- conntrack.Event) {
	for ctx.Err() == nil {
		err := c.listenOnce(ctx, events)
		c.setStatus(func(s *model.Status) { s.Events = false })
		if ctx.Err() != nil {
			return
		}
		log.Printf("conntrack events: %v (retrying in 5s)", err)
		select {
		case <-ctx.Done():
			return
		case <-time.After(5 * time.Second):
		}
	}
}

func (c *conntrackCollector) listenOnce(ctx context.Context, events chan<- conntrack.Event) error {
	lc, err := conntrack.Dial(nil)
	if err != nil {
		return err
	}
	defer lc.Close()
	_ = lc.SetReadBuffer(8 << 20)
	// drop events instead of killing the socket when we fall behind; the next dump catches up
	_ = lc.SetOption(netlink.NoENOBUFS, true)
	errCh, err := lc.Listen(events, 1, []netfilter.NetlinkGroup{netfilter.GroupCTNew, netfilter.GroupCTDestroy})
	if err != nil {
		return err
	}
	c.setStatus(func(s *model.Status) { s.Events = true })
	select {
	case <-ctx.Done():
		return nil
	case err := <-errCh:
		return err
	}
}

func keyOf(f *conntrack.Flow) flowKey {
	o := f.TupleOrig
	return flowKey{
		id:    f.ID,
		proto: o.Proto.Protocol,
		src:   netip.AddrPortFrom(o.IP.SourceAddress.Unmap(), o.Proto.SourcePort),
		dst:   netip.AddrPortFrom(o.IP.DestinationAddress.Unmap(), o.Proto.DestinationPort),
	}
}

func (c *conntrackCollector) handleEvent(ev conntrack.Event) {
	if ev.Flow == nil {
		return
	}
	k := keyOf(ev.Flow)
	switch ev.Type {
	case conntrack.EventNew:
		if _, dead := c.tombstones[k]; dead {
			return
		}
		if _, ok := c.flows[k]; !ok {
			st := &flowState{seen: c.gen, attr: c.classify(ev.Flow)}
			c.flows[k] = st
			if !st.attr.resolved {
				c.pending[k] = true
			}
		}
	case conntrack.EventDestroy:
		st := c.flows[k]
		if st == nil {
			st = &flowState{attr: c.classify(ev.Flow)}
		}
		c.account(k, st, ev.Flow, true)
		delete(c.flows, k)
		delete(c.pending, k)
		c.tombstones[k] = time.Now()
	}
}

// poll dumps the table and charges every connection's growth since the last look.
func (c *conntrackCollector) poll(conn *conntrack.Conn, baseline bool) error {
	flows, err := conn.Dump(nil)
	if err != nil {
		return err
	}
	c.gen++
	for i := range flows {
		f := &flows[i]
		k := keyOf(f)
		if _, dead := c.tombstones[k]; dead {
			continue
		}
		st := c.flows[k]
		if st == nil {
			st = &flowState{attr: c.classify(f)}
			c.flows[k] = st
			if baseline {
				st.orig, st.reply = f.CountersOrig.Bytes, f.CountersReply.Bytes
			}
		}
		st.seen = c.gen
		c.account(k, st, f, false)
	}
	for k, st := range c.flows {
		if c.gen-st.seen > 2 { // vanished without a DESTROY event (dropped)
			c.charge(st, 0, 0)
			delete(c.flows, k)
			delete(c.pending, k)
		}
	}
	for k, t := range c.tombstones {
		if time.Since(t) > 2*time.Minute {
			delete(c.tombstones, k)
		}
	}
	return nil
}

// account adds the counter growth of one connection to the tick accumulator.
// final is set for a DESTROY event: the last chance to charge the connection.
func (c *conntrackCollector) account(k flowKey, st *flowState, f *conntrack.Flow, final bool) {
	o, r := f.CountersOrig.Bytes, f.CountersReply.Bytes
	do, dr := o-st.orig, r-st.reply
	if o < st.orig {
		do = o
	}
	if r < st.reply {
		dr = r
	}
	st.orig, st.reply = o, r
	if do == 0 && dr == 0 && st.heldO == 0 && st.heldR == 0 {
		return
	}
	a := st.attr
	if a.internal {
		c.internal += do + dr
		return
	}
	if !a.resolved && st.tries < 4 {
		st.tries++
		c.resolve(a, 2*time.Second)
		if !a.resolved && !final && st.tries < 4 {
			st.heldO += do
			st.heldR += dr
			return
		}
	}
	c.charge(st, do, dr)
}

// charge books bytes (plus anything held back) to the connection's current owner.
func (c *conntrackCollector) charge(st *flowState, do, dr uint64) {
	do, dr = do+st.heldO, dr+st.heldR
	st.heldO, st.heldR = 0, 0
	if do == 0 && dr == 0 {
		return
	}
	a := st.attr
	var rx, tx uint64
	switch {
	case a.relay:
		rx, tx = do+dr, do+dr
	case a.dir == model.DirIn:
		rx, tx = do, dr
	default:
		tx, rx = do, dr
	}
	svc := a.svc
	if svc.Key == "" {
		svc = unknownService(a)
	}
	ak := accKey{svc.Key, a.proto, a.dir, a.remote, a.port}
	d := c.acc[ak]
	if d == nil {
		d = &model.FlowDelta{Service: svc, Proto: a.proto, Dir: a.dir, Port: a.port, Remote: a.remote}
		c.acc[ak] = d
	}
	d.Rx += rx
	d.Tx += tx
}

func unknownService(a *attribution) model.Service {
	if a.innerIP.IsValid() { // on a Docker bridge but the container is unknown (already gone)
		return model.Service{Key: "fwd:nat:" + a.innerIf, Name: "容器 (" + a.innerIf + ", 已退出)", Kind: model.KindDocker}
	}
	if a.dir == model.DirIn {
		// one bucket for all ports (scanners hit thousands); the port stays visible in the drill-down
		return model.Service{Key: "unknown:in", Name: "未识别 (入站)", Kind: model.KindUnknown}
	}
	return model.Service{Key: "unknown:out", Name: "未识别 (出站)", Kind: model.KindUnknown}
}

func (c *conntrackCollector) applyRules(rules map[string]string) {
	c.res.rules = rules
	for _, st := range c.flows {
		a := st.attr
		if a == nil || a.internal || a.dir != model.DirIn {
			continue
		}
		port := a.port
		if a.lookup && a.local.Port() != 0 {
			port = a.local.Port()
		}
		if svc, ok := RuleService(rules, a.proto, port); ok {
			a.svc = svc
			a.resolved = true
		} else if strings.HasPrefix(a.svc.Key, "rule:") {
			a.svc = model.Service{}
			a.resolved = false
			c.resolve(a, 0)
		}
	}
}

func (c *conntrackCollector) resolvePending() {
	if len(c.pending) == 0 {
		return
	}
	// brand-new sockets: read the tables fresh once, then resolve the whole batch against them
	c.res.refreshSockets(0)
	for k := range c.pending {
		if st := c.flows[k]; st != nil && !st.attr.resolved {
			c.resolve(st.attr, time.Hour)
		}
		delete(c.pending, k)
	}
}

func (c *conntrackCollector) resolve(a *attribution, maxAge time.Duration) {
	if a.innerIP.IsValid() {
		if name, ok, running := c.docker.lookupIP(a.innerIP); ok {
			// a name from an exited container stays tentative and is checked again later
			a.svc = model.Service{Key: "docker:" + name, Name: name, Kind: model.KindDocker}
			a.resolved = running
		} else if !strings.HasPrefix(a.innerIf, "docker") && !strings.HasPrefix(a.innerIf, "br-") {
			// VPN / tunnel clients: not a container, nothing more to learn
			a.svc = model.Service{Key: "fwd:nat:" + a.innerIf, Name: "NAT 转发 (" + a.innerIf + ")", Kind: model.KindForward}
			a.resolved = true
		}
		return
	}
	if !a.lookup {
		return
	}
	c.res.refreshSockets(maxAge)
	if svc, ok := c.res.lookup(a.proto, a.local, a.peer, a.dir == model.DirIn); ok {
		a.svc, a.resolved = svc, true
	}
}

func protoName(p uint8) string {
	switch p {
	case 6:
		return "tcp"
	case 17:
		return "udp"
	case 1:
		return "icmp"
	case 58:
		return "icmpv6"
	case 132:
		return "sctp"
	case 47:
		return "gre"
	}
	return "ip" + strconv.Itoa(int(p))
}

// classify decides, from the original and reply tuples, which side is remote,
// which way the bytes go, and who on this host owns the connection.
func (c *conntrackCollector) classify(f *conntrack.Flow) *attribution {
	o, r := f.TupleOrig, f.TupleReply
	osrc := netip.AddrPortFrom(o.IP.SourceAddress.Unmap(), o.Proto.SourcePort)
	odst := netip.AddrPortFrom(o.IP.DestinationAddress.Unmap(), o.Proto.DestinationPort)
	rsrc := netip.AddrPortFrom(r.IP.SourceAddress.Unmap(), r.Proto.SourcePort)
	rdst := netip.AddrPortFrom(r.IP.DestinationAddress.Unmap(), r.Proto.DestinationPort)
	cos, osIf := c.addrs.class(osrc.Addr())
	cod, odIf := c.addrs.class(odst.Addr())
	crs, rsIf := c.addrs.class(rsrc.Addr())

	a := &attribution{proto: protoName(o.Proto.Protocol)}
	icmp := a.proto == "icmp" || a.proto == "icmpv6"

	inner := func(ip netip.Addr, iface string) {
		a.innerIP, a.innerIf = ip, iface
		c.resolve(a, 0)
	}
	host := func(local, peer netip.AddrPort) {
		if icmp {
			a.svc = model.Service{Key: "kernel:icmp", Name: "ICMP (ping)", Kind: model.KindKernel}
			a.resolved = true
			return
		}
		a.lookup, a.local, a.peer = true, local, peer
		c.resolve(a, 2*time.Second)
	}

	switch {
	case cos == classExternal && cod == classLocal: // someone connected to us
		a.dir, a.remote, a.port = model.DirIn, osrc.Addr().String(), rsrc.Port()
		switch crs {
		case classLocal:
			host(rsrc, rdst)
		case classInner: // DNAT to a container / inner host; report the published port
			a.port = odst.Port()
			inner(rsrc.Addr(), rsIf)
		default: // DNAT to another server: port relay, bytes cross the NIC twice
			a.relay, a.port = true, odst.Port()
			p := a.proto + "/" + strconv.Itoa(int(odst.Port()))
			a.svc = model.Service{Key: "fwd:relay:" + p, Name: "端口中转 " + p + " → " + rsrc.String(), Kind: model.KindForward}
			a.resolved = true
		}
	case cos == classExternal && cod == classInner: // routed straight to an inner host
		a.dir, a.remote, a.port = model.DirIn, osrc.Addr().String(), odst.Port()
		inner(odst.Addr(), odIf)
	case cos == classExternal && cod == classExternal: // routed through, no NAT
		a.dir, a.remote, a.port, a.relay = model.DirIn, osrc.Addr().String(), odst.Port(), true
		a.svc = model.Service{Key: "fwd:route", Name: "路由转发", Kind: model.KindForward}
		a.resolved = true
	case cos == classLocal && cod == classExternal: // a local process connected out
		a.dir, a.remote, a.port = model.DirOut, odst.Addr().String(), odst.Port()
		host(osrc, odst)
	case cos == classInner && cod == classExternal: // container / VPN client going out via NAT
		a.dir, a.remote, a.port = model.DirOut, odst.Addr().String(), odst.Port()
		inner(osrc.Addr(), osIf)
	case cos != classExternal && crs == classExternal: // output DNAT to an external target
		a.dir, a.remote, a.port = model.DirOut, rsrc.Addr().String(), rsrc.Port()
		if cos == classLocal {
			host(osrc, rsrc)
		} else {
			inner(osrc.Addr(), osIf)
		}
	default:
		a.internal = true
	}
	return a
}

// refreshTopology re-reads interfaces and addresses (containers come and go, IPs change).
func (c *conntrackCollector) refreshTopology() {
	ext := c.opts.Ifaces
	if len(ext) == 0 {
		ext = defaultRouteIfaces()
	}
	m := map[string]bool{}
	for _, n := range ext {
		m[n] = true
	}
	c.external = ext
	c.addrs = buildAddrSet(m)
}

func (c *conntrackCollector) readIfaces(baseline bool) []model.IfaceDelta {
	cur := readNetDev()
	ext := map[string]bool{}
	for _, n := range c.external {
		ext[n] = true
	}
	var out []model.IfaceDelta
	for name, v := range cur {
		if skipIface(name) {
			continue
		}
		p, seen := c.prevIf[name]
		c.prevIf[name] = v
		if baseline || !seen {
			continue
		}
		d := model.IfaceDelta{Name: name, External: ext[name], Rx: v.rx - p.rx, Tx: v.tx - p.tx}
		if v.rx < p.rx {
			d.Rx = v.rx
		}
		if v.tx < p.tx {
			d.Tx = v.tx
		}
		out = append(out, d)
	}
	return out
}
