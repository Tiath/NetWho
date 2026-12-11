// Package model holds the types shared by the collector, aggregator, store and web layers.
package model

import "time"

// Service kinds.
const (
	KindSystemd = "systemd" // a systemd unit (nginx.service -> "nginx")
	KindDocker  = "docker"  // a Docker container
	KindProcess = "process" // a process outside any service unit (ssh session, cron script...)
	KindKernel  = "kernel"  // kernel-owned socket (WireGuard, ICMP...)
	KindForward = "forward" // traffic routed/NATed through the host (VPN clients, port relays)
	KindUnknown = "unknown" // no owner could be found
)

// Direction of who opened the connection.
const (
	DirIn  = "in"  // remote peer connected to us (we serve)
	DirOut = "out" // we connected to the remote peer (we are the client)
)

// Service identifies who the traffic belongs to.
type Service struct {
	Key  string `json:"key"`  // stable identity, e.g. "systemd:nginx", "docker:web"
	Name string `json:"name"` // display name
	Kind string `json:"kind"`
}

// FlowDelta is traffic of one (service, port, peer) seen during one collection tick.
// Rx = bytes received by this host from the peer, Tx = bytes sent to the peer.
type FlowDelta struct {
	Service Service
	Proto   string // tcp / udp / icmp / ...
	Dir     string // DirIn / DirOut
	Port    uint16 // service port: local port for DirIn, remote port for DirOut
	Remote  string // remote IP
	Rx, Tx  uint64
}

// IfaceDelta is the byte delta of one network interface during a tick.
type IfaceDelta struct {
	Name     string
	External bool // carries internet traffic (default route); these sum up to the billed total
	Rx, Tx   uint64
}

// Batch is everything one collection tick produced.
type Batch struct {
	Time        time.Time
	Interval    time.Duration
	Flows       []FlowDelta
	Ifaces      []IfaceDelta
	Internal    uint64         // bytes between local endpoints (loopback, host<->container), excluded from totals
	ActiveFlows map[string]int // service key -> currently active external connections
}

// Status describes collector health, shown in the UI so missing data is never silent.
type Status struct {
	Collector    string   `json:"collector"`
	Hostname     string   `json:"hostname"`
	ExternalIfs  []string `json:"external_ifaces"`
	Conntrack    bool     `json:"conntrack"`
	Accounting   bool     `json:"accounting"`
	Events       bool     `json:"events"`
	Docker       bool     `json:"docker"`
	TrackedFlows int      `json:"tracked_flows"`
	ConntrackMax int      `json:"conntrack_max"`
	Warnings     []string `json:"warnings"`
}
