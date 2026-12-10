// netwho: per-service traffic panel for a Linux VPS.
package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"flag"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"netwho/internal/agg"
	"netwho/internal/collector"
	"netwho/internal/model"
	"netwho/internal/store"
	"netwho/internal/web"
)

var version = "dev"

func main() {
	var (
		listen      = flag.String("listen", "127.0.0.1:8090", "HTTP listen address")
		dataDir     = flag.String("data", "/var/lib/netwho", "data directory (SQLite database lives here)")
		user        = flag.String("user", "admin", "panel login user")
		password    = flag.String("password", os.Getenv("NETWHO_PASSWORD"), "panel password (env NETWHO_PASSWORD); generated when listening publicly without one")
		interval    = flag.Duration("interval", 3*time.Second, "collection interval")
		ifaces      = flag.String("iface", "", "external interfaces, comma separated (default: interfaces with a default route)")
		rules       = flag.String("rules", "", "name traffic on local ports, e.g. udp/51820=wireguard,tcp/8443=api")
		ensureCT    = flag.Bool("ensure-conntrack", true, "load nf_conntrack, enable byte accounting and add a no-op nft hook so connections are tracked")
		dockerSock  = flag.String("docker-sock", "/var/run/docker.sock", "Docker Engine API socket")
		retMinute   = flag.Duration("retention-minute", 7*24*time.Hour, "keep per-minute detail this long (0 = forever)")
		retHour     = flag.Duration("retention-hour", 0, "keep hourly totals this long (0 = forever)")
		retRemote   = flag.Duration("retention-remote", 90*24*time.Hour, "keep per-remote-IP detail this long (0 = forever)")
		topRemotes  = flag.Int("top-remotes", 50, "remote IPs kept per service per hour; the rest fold into (其他)")
		topPorts    = flag.Int("top-ports", 30, "ports kept per service per hour; the rest fold into port 0 (其他端口)")
		quotaGB     = flag.Float64("quota-gb", 0, "monthly traffic allowance in GB (0 = none)")
		quotaMode   = flag.String("quota-mode", "sum", "how the provider counts: sum | out | in | max")
		resetDay    = flag.Int("reset-day", 1, "day of month the billing cycle resets (1-28)")
		demo        = flag.Bool("demo", false, "simulate traffic (works on any OS) instead of reading the kernel")
		showVersion = flag.Bool("version", false, "print version")
	)
	flag.Parse()
	if *showVersion {
		println(version)
		return
	}

	ruleMap, err := collector.ParseRules(*rules)
	if err != nil {
		log.Fatal(err)
	}
	if *demo && *dataDir == "/var/lib/netwho" {
		*dataDir = "./data-demo"
	}
	if err := os.MkdirAll(*dataDir, 0o700); err != nil {
		log.Fatal(err)
	}
	pw := *password
	if pw == "" && !isLoopback(*listen) {
		pwPath := filepath.Join(*dataDir, "password")
		var created bool
		pw, created = loadOrCreatePassword(pwPath)
		if created {
			log.Printf("面板对外监听且未设置密码，已生成密码，用户 %s，密码见 %s", *user, pwPath)
		} else {
			log.Printf("面板对外监听，使用 %s 中的密码，用户 %s", pwPath, *user)
		}
	}

	st, err := store.Open(filepath.Join(*dataDir, "netwho.db"))
	if err != nil {
		log.Fatal(err)
	}
	defer st.Close()

	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()

	// hard per-hour caps applied as data arrives; Maintain later trims each hour to the top N
	a := agg.New(st, agg.Limits{Remotes: max(20**topRemotes, 2000), Ports: max(20**topPorts, 1000)})
	var coll collector.Collector
	if *demo {
		d := collector.NewDemo(*interval)
		if st.GetKV("demo_backfilled") == "" {
			log.Printf("demo: generating 30 days of history...")
			d.Backfill(30, a.Add)
			a.Flush()
			_ = st.SetKV("demo_backfilled", "1")
		}
		coll = d
	} else {
		var ifs []string
		for _, s := range strings.Split(*ifaces, ",") {
			if s = strings.TrimSpace(s); s != "" {
				ifs = append(ifs, s)
			}
		}
		coll, err = collector.New(collector.Options{
			Interval: *interval, Ifaces: ifs, Rules: ruleMap,
			EnsureConntrack: *ensureCT, DockerSock: *dockerSock,
			StateFile: filepath.Join(*dataDir, "nic-state.json"),
		})
		if err != nil {
			log.Fatal(err)
		}
	}

	batches := make(chan model.Batch, 64)
	aggDone := make(chan struct{})
	// The aggregator runs until the collector closes the channel, so the collector's final
	// tick on shutdown is still stored.
	go func() { a.Run(context.Background(), batches); close(aggDone) }()
	go func() {
		if err := coll.Run(ctx, batches); err != nil {
			log.Printf("collector stopped: %v", err)
			cancel()
		}
		close(batches)
	}()
	go func() {
		for {
			if err := st.Maintain(*retMinute, *retHour, *retRemote, *topRemotes, *topPorts); err != nil {
				log.Printf("maintenance: %v", err)
			}
			select {
			case <-ctx.Done():
				return
			case <-time.After(time.Hour):
			}
		}
	}()

	srv := &http.Server{
		Addr: *listen,
		Handler: web.New(web.Config{
			User: *user, Password: pw, Interval: *interval,
			MinuteRetention: *retMinute, HourRetention: *retHour, RemoteRetention: *retRemote,
			QuotaGB: *quotaGB, QuotaMode: *quotaMode, ResetDay: *resetDay, Version: version,
		}, st, a, coll).Handler(),
		ReadHeaderTimeout: 10 * time.Second,
	}
	go func() {
		<-ctx.Done()
		sctx, c := context.WithTimeout(context.Background(), 5*time.Second)
		defer c()
		_ = srv.Shutdown(sctx)
	}()
	log.Printf("netwho %s listening on http://%s (data: %s)", version, *listen, *dataDir)
	if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Print(err)
		cancel()
	}
	<-aggDone // final flush before the database closes
}

func isLoopback(addr string) bool {
	host, _, err := net.SplitHostPort(addr)
	if err != nil {
		return false
	}
	if host == "localhost" {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

// loadOrCreatePassword returns the saved password, generating one on first use.
func loadOrCreatePassword(path string) (pw string, created bool) {
	if b, err := os.ReadFile(path); err == nil && len(strings.TrimSpace(string(b))) > 0 {
		return strings.TrimSpace(string(b)), false
	}
	buf := make([]byte, 12)
	_, _ = rand.Read(buf)
	pw = hex.EncodeToString(buf)
	if err := os.WriteFile(path, []byte(pw+"\n"), 0o600); err != nil {
		log.Printf("cannot save password: %v", err)
	}
	return pw, true
}
