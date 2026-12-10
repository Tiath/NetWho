//go:build linux

package collector

import (
	"bufio"
	"os"
	"strconv"
	"strings"
)

type ifCounters struct{ rx, tx uint64 }

// readNetDev parses /proc/net/dev.
func readNetDev() map[string]ifCounters {
	out := map[string]ifCounters{}
	f, err := os.Open("/proc/net/dev")
	if err != nil {
		return out
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	for i := 0; sc.Scan(); i++ {
		if i < 2 {
			continue
		}
		name, rest, ok := strings.Cut(sc.Text(), ":")
		if !ok {
			continue
		}
		fs := strings.Fields(rest)
		if len(fs) < 9 {
			continue
		}
		rx, _ := strconv.ParseUint(fs[0], 10, 64)
		tx, _ := strconv.ParseUint(fs[8], 10, 64)
		out[strings.TrimSpace(name)] = ifCounters{rx, tx}
	}
	return out
}

// skipIface hides per-container veth pairs and loopback from the interface list.
func skipIface(name string) bool {
	return name == "lo" || strings.HasPrefix(name, "veth")
}

// defaultRouteIfaces returns interfaces carrying an IPv4 or IPv6 default route.
func defaultRouteIfaces() []string {
	seen := map[string]bool{}
	var out []string
	add := func(n string) {
		if n != "" && n != "lo" && !seen[n] {
			seen[n] = true
			out = append(out, n)
		}
	}
	if f, err := os.Open("/proc/net/route"); err == nil {
		sc := bufio.NewScanner(f)
		for sc.Scan() {
			fs := strings.Fields(sc.Text())
			if len(fs) >= 8 && fs[1] == "00000000" && fs[7] == "00000000" {
				add(fs[0])
			}
		}
		f.Close()
	}
	if f, err := os.Open("/proc/net/ipv6_route"); err == nil {
		sc := bufio.NewScanner(f)
		for sc.Scan() {
			fs := strings.Fields(sc.Text())
			// dest(0) plen(1) ... flags(8) iface(9); ::/0 with RTF_GATEWAY
			if len(fs) >= 10 && fs[0] == strings.Repeat("0", 32) && fs[1] == "00" {
				flags, _ := strconv.ParseUint(fs[8], 16, 32)
				if flags&0x0002 != 0 && fs[9] != "lo" {
					add(fs[9])
				}
			}
		}
		f.Close()
	}
	return out
}
