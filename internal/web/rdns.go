package web

import (
	"context"
	"fmt"
	"net"
	"net/netip"
	"strings"
	"sync"
	"time"
)

const (
	rdnsMaxEntries = 4096
	rdnsPosTTL     = time.Hour
	rdnsNegTTL     = 15 * time.Minute
	rdnsPerTimeout = 1200 * time.Millisecond
	rdnsMaxBatch   = 60
)

type rdnsEntry struct {
	host    string
	expires time.Time
}

type rdnsCache struct {
	mu      sync.Mutex
	entries map[string]rdnsEntry
	sem     chan struct{}
}

func newRDNSCache() *rdnsCache {
	return &rdnsCache{
		entries: map[string]rdnsEntry{},
		sem:     make(chan struct{}, 6),
	}
}

func (rc *rdnsCache) get(ip string, now time.Time) (string, bool) {
	rc.mu.Lock()
	defer rc.mu.Unlock()
	e, ok := rc.entries[ip]
	if !ok {
		return "", false
	}
	if now.After(e.expires) {
		delete(rc.entries, ip)
		return "", false
	}
	return e.host, true
}

func (rc *rdnsCache) set(ip, host string, now time.Time) {
	ttl := rdnsNegTTL
	if host != "" {
		ttl = rdnsPosTTL
	}
	rc.mu.Lock()
	defer rc.mu.Unlock()
	if len(rc.entries) >= rdnsMaxEntries {
		for k, e := range rc.entries {
			if now.After(e.expires) {
				delete(rc.entries, k)
			}
		}
		// Still full: evict an arbitrary batch to keep memory strictly bounded.
		if len(rc.entries) >= rdnsMaxEntries {
			n := 0
			for k := range rc.entries {
				delete(rc.entries, k)
				if n++; n >= 256 {
					break
				}
			}
		}
	}
	rc.entries[ip] = rdnsEntry{host: host, expires: now.Add(ttl)}
}

// LookupBatch resolves PTR hostnames for up to rdnsMaxBatch raw IPs with bounded concurrency.
func (rc *rdnsCache) LookupBatch(ctx context.Context, ips []string, demoMode bool) map[string]string {
	out := map[string]string{}
	now := time.Now()
	var todo []string
	seen := map[string]bool{}
	for _, raw := range ips {
		ip := strings.TrimSpace(raw)
		if ip == "" || seen[ip] || strings.Contains(ip, "/") || strings.HasPrefix(ip, "(") {
			continue
		}
		if _, err := netip.ParseAddr(ip); err != nil {
			continue
		}
		seen[ip] = true
		if host, ok := rc.get(ip, now); ok {
			if host != "" {
				out[ip] = host
			}
			continue
		}
		todo = append(todo, ip)
		if len(seen) >= rdnsMaxBatch {
			break
		}
	}
	if len(todo) == 0 {
		return out
	}

	var mu sync.Mutex
	var wg sync.WaitGroup
	for _, ip := range todo {
		wg.Add(1)
		go func(addr string) {
			defer wg.Done()
			select {
			case rc.sem <- struct{}{}:
				defer func() { <-rc.sem }()
			case <-ctx.Done():
				return
			}
			host := lookupSinglePTR(ctx, addr, demoMode)
			rc.set(addr, host, time.Now())
			if host != "" {
				mu.Lock()
				out[addr] = host
				mu.Unlock()
			}
		}(ip)
	}
	wg.Wait()
	return out
}

func lookupSinglePTR(parent context.Context, ip string, demoMode bool) string {
	if demoMode {
		if h := demoSyntheticPTR(ip); h != "" {
			return h
		}
	}
	ctx, cancel := context.WithTimeout(parent, rdnsPerTimeout)
	defer cancel()
	names, err := net.DefaultResolver.LookupAddr(ctx, ip)
	if err == nil && len(names) > 0 {
		return strings.TrimSuffix(names[0], ".")
	}
	return ""
}

// demoSyntheticPTR provides realistic PTR hostnames for the simulated -demo prefixes
// so local offline evaluation works without external DNS.
func demoSyntheticPTR(ip string) string {
	a, err := netip.ParseAddr(ip)
	if err != nil || !a.Is4() {
		return ""
	}
	b := a.As4()
	last := int(b[3])
	switch {
	case b[0] == 203 && b[1] == 0 && b[2] == 113:
		return fmt.Sprintf("edge-%d.cloudflare-cdn.example", last)
	case b[0] == 198 && b[1] == 51 && b[2] == 100:
		return fmt.Sprintf("crawl-66-249-%d.googlebot.example", last)
	case b[0] == 192 && b[1] == 0 && b[2] == 2:
		return fmt.Sprintf("visitor-%d.broadband-isp.example", last)
	case b[0] == 142 && b[1] == 250 && b[2] == 66:
		return fmt.Sprintf("lax17s51-in-f%d.1e100.net", last)
	case b[0] == 52 && b[1] == 219 && b[2] == 8:
		return fmt.Sprintf("s3-us-west-2-%d.amazonaws.com", last)
	case b[0] == 151 && b[1] == 101 && b[2] == 1:
		return fmt.Sprintf("cdn-151-101-1-%d.fastly.net", last)
	case b[0] == 91 && b[1] == 189 && b[2] == 91:
		return fmt.Sprintf("archive-%d.canonical.com", last)
	case b[0] == 45 && b[1] == 143 && b[2] == 200:
		return fmt.Sprintf("scanner-%d.censys-inspect.example", last)
	case b[0] == 114 && b[1] == 85 && b[2] == 20:
		return fmt.Sprintf("sh-telecom-%d.chinatelecom.example", last)
	case b[0] == 117 && b[1] == 136 && b[2] == 5:
		return fmt.Sprintf("lte-peer-%d.chinamobile.example", last)
	case b[0] == 100 && b[1] == 64 && b[2] == 3:
		return fmt.Sprintf("tailscale-node-%d.ts.net", last)
	}
	return ""
}
