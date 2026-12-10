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

type Agg struct {
	st *store.Store

	mu       sync.Mutex
	chunk    *store.Chunk
	lastSave time.Time
	live     []LivePoint
	services map[string]model.Service
}

func New(st *store.Store) *Agg {
	return &Agg{st: st, services: map[string]model.Service{}}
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
	c := a.chunk
	lp := LivePoint{T: b.Time.UnixMilli(), Dt: b.Interval.Seconds(), Svc: map[string][2]uint64{}}
	for _, f := range b.Flows {
		k := f.Service.Key
		c.Services[k] = f.Service
		a.services[k] = f.Service
		add(c.Svc, k, f.Rx, f.Tx)
		add(c.Ports, store.PortKey{Svc: k, Proto: f.Proto, Dir: f.Dir, Port: f.Port}, f.Rx, f.Tx)
		if f.Remote != "" {
			add(c.Remotes, store.RemoteKey{Svc: k, Remote: f.Remote}, f.Rx, f.Tx)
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
	a.mu.Unlock()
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
	Points   []LivePoint              `json:"points"`
	Services map[string]model.Service `json:"services"`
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
	return Live{Points: pts, Services: svcs}
}
