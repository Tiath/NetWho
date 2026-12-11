// Package collector produces per-tick traffic deltas attributed to services.
package collector

import (
	"context"
	"fmt"
	"strconv"
	"strings"
	"time"

	"netwho/internal/model"
)

// Collector emits one Batch per tick until ctx is cancelled.
type Collector interface {
	Run(ctx context.Context, out chan<- model.Batch) error
	Status() model.Status
	SetRules(rules map[string]string)
}

// Options configure the real (Linux) collector.
type Options struct {
	Interval        time.Duration
	Ifaces          []string          // override the external interfaces (default: default-route interfaces)
	Rules           map[string]string // "tcp/51820" -> "wireguard": names traffic on a local port
	EnsureConntrack bool              // load nf_conntrack, enable accounting, add a no-op nft hook if needed
	DockerSock      string
	StateFile       string // NIC counters saved on exit, so a quick restart loses nothing
}

// ParseRules parses "udp/51820=wireguard,tcp/8443=api".
func ParseRules(s string) (map[string]string, error) {
	rules := map[string]string{}
	for _, part := range strings.Split(s, ",") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		k, name, ok := strings.Cut(part, "=")
		proto, port, ok2 := strings.Cut(strings.ToLower(strings.TrimSpace(k)), "/")
		if !ok || !ok2 || strings.TrimSpace(name) == "" {
			return nil, fmt.Errorf("bad rule %q, want proto/port=name", part)
		}
		if _, err := strconv.ParseUint(port, 10, 16); err != nil {
			return nil, fmt.Errorf("bad port in rule %q", part)
		}
		rules[proto+"/"+port] = strings.TrimSpace(name)
	}
	return rules, nil
}

// RuleService returns the service a port rule names, if any.
func RuleService(rules map[string]string, proto string, port uint16) (model.Service, bool) {
	name, ok := rules[proto+"/"+strconv.Itoa(int(port))]
	if !ok {
		return model.Service{}, false
	}
	return model.Service{Key: "rule:" + name, Name: name, Kind: model.KindProcess}, true
}
