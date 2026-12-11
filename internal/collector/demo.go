package collector

import (
	"context"
	"fmt"
	"math"
	"math/rand"
	"sync"
	"time"

	"netwho/internal/model"
)

// Demo generates plausible traffic so the panel can be tried on any OS.
type Demo struct {
	Interval time.Duration
	rng      *rand.Rand

	mu      sync.RWMutex
	rules   map[string]string
	tracked int
}

func NewDemo(interval time.Duration) *Demo {
	return &Demo{Interval: interval, rng: rand.New(rand.NewSource(42)), rules: map[string]string{}, tracked: 186}
}

func (d *Demo) SetRules(rules map[string]string) {
	cp := make(map[string]string, len(rules))
	for k, v := range rules {
		cp[k] = v
	}
	d.mu.Lock()
	d.rules = cp
	d.mu.Unlock()
}

type demoSvc struct {
	svc     model.Service
	proto   string
	dir     string
	port    uint16
	rxMBh   float64 // average MB/hour received
	txMBh   float64
	peakHr  float64 // local hour of peak, -1 = flat
	burst   [2]int  // active only between these hours (inclusive start, exclusive end), {0,0} = always
	remotes []string
}

func remotes(prefix string, n int) []string {
	out := make([]string, n)
	for i := range out {
		out[i] = fmt.Sprintf("%s.%d", prefix, 10+i*7)
	}
	return out
}

var demoServices = []demoSvc{
	{model.Service{Key: "systemd:nginx", Name: "nginx", Kind: model.KindSystemd}, "tcp", "in", 443, 180, 2600, 21, [2]int{}, remotes("203.0.113", 30)},
	{model.Service{Key: "systemd:nginx", Name: "nginx", Kind: model.KindSystemd}, "tcp", "in", 80, 8, 60, 21, [2]int{}, remotes("198.51.100", 12)},
	{model.Service{Key: "systemd:xray", Name: "xray", Kind: model.KindSystemd}, "tcp", "in", 8443, 300, 2100, 22, [2]int{}, remotes("114.85.20", 4)},
	{model.Service{Key: "systemd:xray", Name: "xray", Kind: model.KindSystemd}, "tcp", "out", 443, 2000, 280, 22, [2]int{}, remotes("142.250.66", 20)},
	{model.Service{Key: "docker:wordpress", Name: "wordpress", Kind: model.KindDocker}, "tcp", "in", 8080, 40, 520, 14, [2]int{}, remotes("192.0.2", 25)},
	{model.Service{Key: "docker:minio", Name: "minio", Kind: model.KindDocker}, "tcp", "in", 9000, 650, 120, 11, [2]int{}, remotes("100.64.3", 5)},
	{model.Service{Key: "proc:rclone", Name: "rclone", Kind: model.KindProcess}, "tcp", "out", 443, 60, 9000, -1, [2]int{3, 5}, remotes("52.219.8", 6)},
	{model.Service{Key: "systemd:ssh", Name: "ssh", Kind: model.KindSystemd}, "tcp", "in", 22, 3, 9, 10, [2]int{}, remotes("114.85.20", 2)},
	{model.Service{Key: "kernel:udp/51820", Name: "wireguard", Kind: model.KindKernel}, "udp", "in", 51820, 420, 1500, 20, [2]int{}, remotes("117.136.5", 3)},
	{model.Service{Key: "fwd:nat:wg0", Name: "NAT 转发 (wg0)", Kind: model.KindForward}, "tcp", "out", 443, 1300, 380, 20, [2]int{}, remotes("151.101.1", 15)},
	{model.Service{Key: "systemd:apt-daily", Name: "apt-daily", Kind: model.KindSystemd}, "tcp", "out", 80, 350, 4, -1, [2]int{6, 7}, remotes("91.189.91", 3)},
	{model.Service{Key: "unknown:in", Name: "未识别 (入站)", Kind: model.KindUnknown}, "tcp", "in", 23, 1.5, 0.8, -1, [2]int{}, remotes("45.143.200", 40)},
}

func (d *Demo) Status() model.Status {
	d.mu.RLock()
	tr := d.tracked
	d.mu.RUnlock()
	return model.Status{
		Collector: "demo", Hostname: "demo-vps", ExternalIfs: []string{"eth0"},
		Conntrack: true, Accounting: true, Events: true, Docker: true,
		TrackedFlows: tr, ConntrackMax: 65536,
		Warnings: []string{"演示模式：数据为模拟生成"},
	}
}

// batch synthesises the traffic of one interval ending at t.
func (d *Demo) batch(t time.Time, dt time.Duration) model.Batch {
	d.mu.RLock()
	rules := d.rules
	d.mu.RUnlock()

	b := model.Batch{Time: t, Interval: dt, ActiveFlows: map[string]int{}}
	hrs := dt.Hours()
	hour := float64(t.Hour()) + float64(t.Minute())/60
	day := float64(t.YearDay())
	var sumRx, sumTx float64
	totalConns := 0
	for _, s := range demoServices {
		if s.burst != [2]int{} && (t.Hour() < s.burst[0] || t.Hour() >= s.burst[1]) {
			continue
		}
		svc := s.svc
		if s.dir == model.DirIn {
			if named, ok := RuleService(rules, s.proto, s.port); ok {
				svc = named
			}
		}
		f := 1.0
		if s.peakHr >= 0 {
			dist := math.Abs(hour - s.peakHr)
			if dist > 12 {
				dist = 24 - dist
			}
			f = 0.25 + 1.5*math.Exp(-dist*dist/18)
		}
		f *= 0.85 + 0.3*math.Sin(day/3+float64(len(svc.Key))) // day-to-day drift
		f *= 0.7 + 0.6*d.rng.Float64()
		if s.burst != [2]int{} {
			f *= 24 / float64(s.burst[1]-s.burst[0]) / 4
		}
		rx := s.rxMBh * hrs * f * 1e6
		tx := s.txMBh * hrs * f * 1e6
		sumRx += rx
		sumTx += tx
		conns := max(1, int(math.Round(math.Sqrt(s.rxMBh+s.txMBh)*0.75*f)))
		b.ActiveFlows[svc.Key] += conns
		totalConns += conns
		// split over a few remotes (skewed)
		n := 1 + d.rng.Intn(3)
		for i := 0; i < n; i++ {
			share := 1.0 / float64(n)
			r := s.remotes[int(math.Floor(math.Pow(d.rng.Float64(), 2.2)*float64(len(s.remotes))))]
			b.Flows = append(b.Flows, model.FlowDelta{Service: svc, Proto: s.proto, Dir: s.dir, Port: s.port, Remote: r,
				Rx: uint64(rx * share), Tx: uint64(tx * share)})
		}
	}
	d.mu.Lock()
	d.tracked = totalConns
	d.mu.Unlock()
	// NIC sees a bit more than attributed: L2 headers, ARP, untracked packets
	b.Ifaces = []model.IfaceDelta{
		{Name: "eth0", External: true, Rx: uint64(sumRx * (1.025 + 0.01*d.rng.Float64())), Tx: uint64(sumTx * (1.018 + 0.01*d.rng.Float64()))},
		{Name: "docker0", Rx: uint64(sumRx * 0.08), Tx: uint64(sumTx * 0.1)},
		{Name: "wg0", Rx: uint64(sumRx * 0.15), Tx: uint64(sumTx * 0.05)},
	}
	return b
}

// Backfill produces history: hourly batches for older days, per-minute for the last 2 days.
func (d *Demo) Backfill(days int, emit func(model.Batch)) {
	now := time.Now()
	start := now.Add(-time.Duration(days) * 24 * time.Hour).Truncate(time.Hour)
	fine := now.Add(-48 * time.Hour).Truncate(time.Hour)
	for t := start; t.Before(fine); t = t.Add(time.Hour) {
		emit(d.batch(t, time.Hour))
	}
	for t := fine; t.Before(now.Truncate(time.Minute)); t = t.Add(time.Minute) {
		emit(d.batch(t, time.Minute))
	}
}

func (d *Demo) Run(ctx context.Context, out chan<- model.Batch) error {
	t := time.NewTicker(d.Interval)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return nil
		case now := <-t.C:
			select {
			case out <- d.batch(now, d.Interval):
			case <-ctx.Done():
				return nil
			}
		}
	}
}
