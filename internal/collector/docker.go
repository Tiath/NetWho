package collector

import (
	"context"
	"encoding/json"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"sync"
	"time"
)

// dockerIndex maps container IPs and IDs to container names via the Docker Engine API.
type dockerIndex struct {
	client *http.Client
	mu     sync.RWMutex
	byIP   map[netip.Addr]dockerName
	byID   map[string]dockerName // full 64-hex id -> name
	ok     bool
	last   time.Time // last refresh attempt
	listed time.Time // last successful listing; entries stamped with it are running now
}

// dockerName remembers when a container was last listed, so connections that close
// shortly after a container exits (docker run --rm) still resolve to its name.
type dockerName struct {
	name string
	seen time.Time
}

const dockerKeep = 10 * time.Minute

func newDockerIndex(sock string) *dockerIndex {
	tr := &http.Transport{
		DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
			var d net.Dialer
			return d.DialContext(ctx, "unix", sock)
		},
	}
	return &dockerIndex{
		client: &http.Client{Transport: tr, Timeout: 3 * time.Second},
		byIP:   map[netip.Addr]dockerName{},
		byID:   map[string]dockerName{},
	}
}

type dockerContainer struct {
	ID              string   `json:"Id"`
	Names           []string `json:"Names"`
	NetworkSettings struct {
		Networks map[string]struct {
			IPAddress         string `json:"IPAddress"`
			GlobalIPv6Address string `json:"GlobalIPv6Address"`
		} `json:"Networks"`
	} `json:"NetworkSettings"`
}

// refresh reloads the container list; minGap rate-limits calls triggered by lookups.
func (d *dockerIndex) refresh(minGap time.Duration) {
	d.mu.RLock()
	recent := time.Since(d.last) < minGap
	d.mu.RUnlock()
	if recent {
		return
	}
	d.mu.Lock()
	d.last = time.Now()
	d.mu.Unlock()

	resp, err := d.client.Get("http://docker/containers/json")
	if err != nil {
		d.mu.Lock()
		d.ok = false
		d.mu.Unlock()
		return
	}
	defer resp.Body.Close()
	var list []dockerContainer
	if resp.StatusCode != 200 || json.NewDecoder(resp.Body).Decode(&list) != nil {
		d.mu.Lock()
		d.ok = false
		d.mu.Unlock()
		return
	}
	now := time.Now()
	d.mu.RLock()
	byIP := make(map[netip.Addr]dockerName, len(d.byIP))
	byID := make(map[string]dockerName, len(d.byID))
	for k, v := range d.byIP {
		if now.Sub(v.seen) < dockerKeep {
			byIP[k] = v
		}
	}
	for k, v := range d.byID {
		if now.Sub(v.seen) < dockerKeep {
			byID[k] = v
		}
	}
	d.mu.RUnlock()
	for _, c := range list {
		name := c.ID
		if len(name) > 12 {
			name = name[:12]
		}
		if len(c.Names) > 0 {
			name = strings.TrimPrefix(c.Names[0], "/")
		}
		byID[c.ID] = dockerName{name, now}
		for _, n := range c.NetworkSettings.Networks {
			for _, s := range []string{n.IPAddress, n.GlobalIPv6Address} {
				if a, err := netip.ParseAddr(s); err == nil {
					byIP[a] = dockerName{name, now}
				}
			}
		}
	}
	d.mu.Lock()
	d.byIP, d.byID, d.ok, d.listed = byIP, byID, true, now
	d.mu.Unlock()
}

func (d *dockerIndex) nameByIP(a netip.Addr) (string, bool) {
	n, ok, _ := d.lookupIP(a)
	return n, ok
}

// lookupIP also reports whether the container is running now. A name for an exited
// container is only a fallback: its IP may since have been handed to a new container.
func (d *dockerIndex) lookupIP(a netip.Addr) (name string, ok, running bool) {
	get := func() (string, bool, bool) {
		d.mu.RLock()
		defer d.mu.RUnlock()
		n, ok := d.byIP[a]
		return n.name, ok, ok && n.seen.Equal(d.listed)
	}
	if name, ok, running = get(); running {
		return
	}
	d.refresh(200 * time.Millisecond)
	return get()
}

func (d *dockerIndex) nameByID(id string) string {
	d.mu.RLock()
	n, ok := d.byID[id]
	d.mu.RUnlock()
	if !ok {
		d.refresh(time.Second)
		d.mu.RLock()
		n, ok = d.byID[id]
		d.mu.RUnlock()
	}
	if !ok {
		if len(id) > 12 {
			id = id[:12]
		}
		return id
	}
	return n.name
}

// watch follows the Docker event stream and refreshes as soon as a container starts or exits,
// so its IP is known before its first connection is classified.
func (d *dockerIndex) watch(ctx context.Context) {
	streamer := &http.Client{Transport: d.client.Transport} // no timeout: long-lived stream
	for ctx.Err() == nil {
		q := url.Values{"filters": {`{"type":["container"],"event":["start","connect","die","disconnect"]}`}}
		req, _ := http.NewRequestWithContext(ctx, "GET", "http://docker/events?"+q.Encode(), nil)
		resp, err := streamer.Do(req)
		if err == nil {
			dec := json.NewDecoder(resp.Body)
			for {
				var ev map[string]any
				if dec.Decode(&ev) != nil {
					break
				}
				d.refresh(0)
			}
			resp.Body.Close()
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(10 * time.Second):
		}
	}
}

func (d *dockerIndex) available() bool {
	d.mu.RLock()
	defer d.mu.RUnlock()
	return d.ok
}
