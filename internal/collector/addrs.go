package collector

import (
	"net"
	"net/netip"
)

type addrClass int

const (
	classExternal addrClass = iota // internet / provider network, reached through an external interface
	classLocal                     // an address of this host
	classInner                     // behind the host: containers, VPN clients, loopback, link-local
)

type innerNet struct {
	prefix netip.Prefix
	iface  string
}

// addrSet classifies IPs relative to this host.
type addrSet struct {
	local map[netip.Addr]bool
	inner []innerNet
}

// buildAddrSet reads interface addresses. Subnets of non-external interfaces
// (docker0, br-*, wg0, tun0...) are "inner": peers there are not internet traffic.
func buildAddrSet(external map[string]bool) *addrSet {
	s := &addrSet{local: map[netip.Addr]bool{}}
	ifs, _ := net.Interfaces()
	for _, ifc := range ifs {
		addrs, _ := ifc.Addrs()
		for _, a := range addrs {
			ipn, ok := a.(*net.IPNet)
			if !ok {
				continue
			}
			ip, ok := netip.AddrFromSlice(ipn.IP)
			if !ok {
				continue
			}
			ip = ip.Unmap()
			s.local[ip] = true
			if !external[ifc.Name] {
				ones, _ := ipn.Mask.Size()
				s.inner = append(s.inner, innerNet{netip.PrefixFrom(ip, ones).Masked(), ifc.Name})
			}
		}
	}
	return s
}

func (s *addrSet) class(a netip.Addr) (addrClass, string) {
	a = a.Unmap()
	if s.local[a] {
		return classLocal, ""
	}
	if a.IsLoopback() || a.IsLinkLocalUnicast() || a.IsMulticast() || a.IsLinkLocalMulticast() ||
		a.IsUnspecified() || a == netip.AddrFrom4([4]byte{255, 255, 255, 255}) {
		return classInner, "lo"
	}
	for _, n := range s.inner {
		if n.prefix.Contains(a) {
			return classInner, n.iface
		}
	}
	return classExternal, ""
}
