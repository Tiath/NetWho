// Package agg turns collector batches into stored minute chunks and an in-memory live view.
package agg

import (
	"context"
	"log"
	"sort"
	"sync"
	"time"

	"netwho/internal/model"
	"netwho/internal/store"
)

const livePoints = 200 // ~10 min at 3s ticks

type LivePoint struct {
	T   int64                `json:"t"`  // unix ms
	Dt  float64              `json:"dt"` // seconds covered
	Nic [2]uint64            `json:"nic"`
	Svc map[string][2]uint64 `json:"svc"` // key -> [rx, tx] bytes in this tick
}

// Limits caps the distinct remote IPs and ports each service may add per hour.
// Keys seen first are kept; later new keys fold into store.OtherRemote / port 0,
// so a flood of spoofed sources or a port scan cannot grow memory or the database
// without bound. Zero means unlimited. Set them well above the top-N kept by
// store.Maintain: the cap is first-come, the top-N is ranked by bytes.
type Limits struct{ Remotes, Ports int }

type Agg struct {
	st  *store.Store
	lim Limits

	// keys admitted this hour, per service
	hour        int64
	seenRemotes map[string]map[string]struct{}
	seenPorts   map[string]map[store.PortKey]struct{}

	mu          sync.Mutex
	chunk       *store.Chunk
	lastSave    time.Time
	live        []LivePoint
	services    map[string]model.Service
	activeFlows map[string]int
}

func New(st *store.Store, lim Limits) *Agg {
	return &Agg{st: st, lim: lim, services: map[string]model.Service{}, activeFlows: map[string]int{}}
}

// Run consumes batches until the channel closes, flushing to the store every 10s and on minute change.
func (a *Agg) Run(ctx context.Context, in <-chan model.Batch) {
	t := time.NewTicker(10 * time.Second)
	defer t.Stop()
	for {
		select {
		case b, ok := <-in:
			if !ok {
				a.Flush()
				return
			}
			a.Add(b)
		case <-t.C:
			a.Flush()
		case <-ctx.Done():
			// drain whatever is queued, then save
			for {
				select {
				case b := <-in:
					a.Add(b)
				default:
					a.Flush()
					return
				}
			}
		}
	}
}

// Add folds one batch into the current minute chunk and the live ring.
func (a *Agg) Add(b model.Batch) {
	a.mu.Lock()
	minute := b.Time.Unix() - b.Time.Unix()%60
	if a.chunk != nil && a.chunk.Minute != minute {
		a.flushLocked()
		if a.chunk.Empty() {
			a.chunk = nil
		} // else the write failed: keep accumulating so nothing is lost; it retries on the next flush
	}
	if a.chunk == nil {
		a.chunk = store.NewChunk(minute)
	}
	if h := minute - minute%3600; h != a.hour || a.seenRemotes == nil {
		a.hour = h
		a.seenRemotes = map[string]map[string]struct{}{}
		a.seenPorts = map[string]map[store.PortKey]struct{}{}
	}
	c := a.chunk
	lp := LivePoint{T: b.Time.UnixMilli(), Dt: b.Interval.Seconds(), Svc: map[string][2]uint64{}}
	for _, f := range b.Flows {
		k := f.Service.Key
		c.Services[k] = f.Service
		a.services[k] = f.Service
		add(c.Svc, k, f.Rx, f.Tx)
		add(c.Ports, a.admitPort(store.PortKey{Svc: k, Proto: f.Proto, Dir: f.Dir, Port: f.Port}), f.Rx, f.Tx)
		if f.Remote != "" {
			add(c.Remotes, store.RemoteKey{Svc: k, Remote: a.admitRemote(k, f.Remote)}, f.Rx, f.Tx)
		}
		v := lp.Svc[k]
		lp.Svc[k] = [2]uint64{v[0] + f.Rx, v[1] + f.Tx}
	}
	for _, i := range b.Ifaces {
		add(c.Nic, store.NicKey{Iface: i.Name, Ext: i.External}, i.Rx, i.Tx)
		if i.External {
			lp.Nic[0] += i.Rx
			lp.Nic[1] += i.Tx
		}
	}
	a.live = append(a.live, lp)
	if len(a.live) > livePoints {
		a.live = a.live[len(a.live)-livePoints:]
	}
	if b.ActiveFlows != nil {
		af := make(map[string]int, len(b.ActiveFlows))
		for k, n := range b.ActiveFlows {
			if n > 0 {
				af[k] = n
			}
		}
		a.activeFlows = af
	}
	a.mu.Unlock()
}

// admitRemote returns remote, or store.OtherRemote once the service's hourly budget is spent.
func (a *Agg) admitRemote(svc, remote string) string {
	if a.lim.Remotes <= 0 {
		return remote
	}
	set := a.seenRemotes[svc]
	if set == nil {
		set = map[string]struct{}{}
		a.seenRemotes[svc] = set
	}
	if _, ok := set[remote]; ok {
		return remote
	}
	if len(set) >= a.lim.Remotes {
		return store.OtherRemote
	}
	set[remote] = struct{}{}
	return remote
}

// admitPort returns k, or k with port 0 (其他端口) once the service's hourly budget is spent.
func (a *Agg) admitPort(k store.PortKey) store.PortKey {
	if a.lim.Ports <= 0 || k.Port == 0 {
		return k
	}
	set := a.seenPorts[k.Svc]
	if set == nil {
		set = map[store.PortKey]struct{}{}
		a.seenPorts[k.Svc] = set
	}
	if _, ok := set[k]; ok {
		return k
	}
	if len(set) >= a.lim.Ports {
		k.Port = 0
		return k
	}
	set[k] = struct{}{}
	return k
}

func add[K comparable](m map[K]*store.RxTx, k K, rx, tx uint64) {
	v := m[k]
	if v == nil {
		v = &store.RxTx{}
		m[k] = v
	}
	v.Add(rx, tx)
}

func (a *Agg) Flush() {
	a.mu.Lock()
	a.flushLocked()
	a.mu.Unlock()
}

func (a *Agg) flushLocked() {
	if a.chunk == nil || a.chunk.Empty() {
		return
	}
	if err := a.st.Write(a.chunk); err != nil {
		log.Printf("store write: %v (keeping data for retry)", err)
		return
	}
	// writes are additive, so continue the same minute with a fresh chunk
	a.chunk = store.NewChunk(a.chunk.Minute)
	a.lastSave = time.Now()
}

type Live struct {
	Points       []LivePoint              `json:"points"`
	Services     map[string]model.Service `json:"services"`
	ActiveFlows  map[string]int           `json:"active_flows"`
	TrackedFlows int                      `json:"tracked_flows"`
	ConntrackMax int                      `json:"conntrack_max"`
}

// Live returns the recent ticks, at most `since` ms back.
func (a *Agg) Live(sinceMs int64) Live {
	a.mu.Lock()
	defer a.mu.Unlock()
	i := sort.Search(len(a.live), func(i int) bool { return a.live[i].T > sinceMs })
	pts := append([]LivePoint(nil), a.live[i:]...)
	svcs := map[string]model.Service{}
	for _, p := range pts {
		for k := range p.Svc {
			svcs[k] = a.services[k]
		}
	}
	af := make(map[string]int, len(a.activeFlows))
	for k, n := range a.activeFlows {
		af[k] = n
		if _, ok := svcs[k]; !ok {
			if svc, ok2 := a.services[k]; ok2 {
				svcs[k] = svc
			}
		}
	}
	return Live{Points: pts, Services: svcs, ActiveFlows: af}
}
