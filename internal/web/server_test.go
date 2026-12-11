package web

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"netwho/internal/agg"
	"netwho/internal/collector"
	"netwho/internal/model"
	"netwho/internal/store"
)

func TestLoopbackHost(t *testing.T) {
	for host, want := range map[string]bool{
		"localhost":              true,
		"localhost:8090":         true,
		"LOCALHOST:8090":         true,
		"127.0.0.1":              true,
		"127.0.0.1:8090":         true,
		"[::1]:8090":             true,
		"::1":                    true,
		"evil.example:8090":      false,
		"localhost.evil.example": false,
		"10.0.0.1:8090":          false,
		"":                       false,
	} {
		if got := loopbackHost(host); got != want {
			t.Errorf("loopbackHost(%q) = %v, want %v", host, got, want)
		}
	}
}

func TestNoAuthLoopbackChecksHost(t *testing.T) {
	s := New(Config{NoAuth: true, LoopbackListen: true}, nil, nil, nil)
	h := s.auth(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
	for host, want := range map[string]int{
		"127.0.0.1:8090":      http.StatusOK,
		"rebind.example:8090": http.StatusForbidden,
	} {
		r := httptest.NewRequest("GET", "/api/meta", nil)
		r.Host = host
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != want {
			t.Errorf("host %q: got %d, want %d", host, w.Code, want)
		}
	}
}

func TestIndexInitialViewByAuthState(t *testing.T) {
	s := New(Config{User: "admin", Password: "pw"}, nil, nil, nil)
	h := s.Handler()

	// Unauthenticated visit must stamp data-view="login" immediately with no-store.
	for _, path := range []string{"/", "/index.html"} {
		w := do(h, "GET", path, "", nil)
		if w.Code != http.StatusOK {
			t.Fatalf("GET %s unauth: got %d, want 200", path, w.Code)
		}
		if got := w.Header().Get("Cache-Control"); got != "no-store" {
			t.Errorf("GET %s Cache-Control = %q, want no-store", path, got)
		}
		body := w.Body.String()
		if !strings.Contains(body, `<html lang="zh-CN" data-view="login">`) {
			t.Errorf("GET %s unauth: expected <html lang=\"zh-CN\" data-view=\"login\"> in HTML", path)
		}
	}

	// After login, GET / must stamp data-view="app".
	loginRes := do(h, "POST", "/api/login", `{"user":"admin","password":"pw"}`, nil)
	c := sessionOf(loginRes)
	if c == nil {
		t.Fatal("expected session cookie after login")
	}
	w := do(h, "GET", "/", "", c)
	if w.Code != http.StatusOK || !strings.Contains(w.Body.String(), `<html lang="zh-CN" data-view="app">`) {
		t.Fatalf("GET / with session: got %d, want <html lang=\"zh-CN\" data-view=\"app\">", w.Code)
	}

	// Static CSS/JS remain served normally.
	for _, asset := range []string{"/style.css", "/app.js"} {
		aw := do(h, "GET", asset, "", nil)
		if aw.Code != http.StatusOK || aw.Body.Len() == 0 {
			t.Fatalf("GET %s: got %d (%d bytes)", asset, aw.Code, aw.Body.Len())
		}
	}
}

func TestIndexNoAuthStartsInAppView(t *testing.T) {
	s := New(Config{NoAuth: true}, nil, nil, nil)
	h := s.Handler()
	w := do(h, "GET", "/", "", nil)
	if w.Code != http.StatusOK || !strings.Contains(w.Body.String(), `<html lang="zh-CN" data-view="app">`) {
		t.Fatalf("GET / with NoAuth: got %d, want <html lang=\"zh-CN\" data-view=\"app\">", w.Code)
	}
}

func TestSettingsPersistenceBillingAndTelemetryAPIs(t *testing.T) {
	st, err := store.Open(filepath.Join(t.TempDir(), "web.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()

	a := agg.New(st, agg.Limits{Remotes: 100, Ports: 100})
	demo := collector.NewDemo(3 * time.Second)
	now := time.Now()
	a.Add(model.Batch{
		Time:     now,
		Interval: 3 * time.Second,
		Flows: []model.FlowDelta{
			{
				Service: model.Service{Key: "systemd:nginx", Name: "nginx", Kind: model.KindSystemd},
				Proto:   "tcp", Dir: model.DirIn, Port: 443, Remote: "203.0.113.10",
				Rx: 1024, Tx: 4096,
			},
		},
		Ifaces:      []model.IfaceDelta{{Name: "eth0", External: true, Rx: 2048, Tx: 8192}},
		ActiveFlows: map[string]int{"systemd:nginx": 17},
	})
	a.Flush()

	cliDef := Settings{QuotaGB: 500, QuotaUnit: "gb", QuotaMode: "sum", ResetDay: 1, Rules: ""}
	eff, cust := LoadEffectiveSettings(st, cliDef)
	if cust || eff.QuotaGB != 500 {
		t.Fatalf("initial effective = %+v, cust=%v", eff, cust)
	}

	s := New(Config{
		NoAuth:          true,
		MinuteRetention: 7 * 24 * time.Hour,
		QuotaGB:         eff.QuotaGB,
		QuotaUnit:       eff.QuotaUnit,
		QuotaMode:       eff.QuotaMode,
		ResetDay:        eff.ResetDay,
		Rules:           eff.Rules,
		Defaults:        cliDef,
		HasDefaults:     true,
	}, st, a, demo)
	h := s.Handler()

	// Invalid rule is rejected with 400
	bad := do(h, "POST", "/api/settings", `{"quota_gb":100,"quota_unit":"gib","quota_mode":"out","reset_day":5,"rules":"bad-rule"}`, nil)
	if bad.Code != http.StatusBadRequest {
		t.Fatalf("bad rule status = %d, want 400", bad.Code)
	}

	// Valid GiB settings save and apply immediately
	okRes := do(h, "POST", "/api/settings", `{"quota_gb":100,"quota_unit":"gib","quota_mode":"out","reset_day":5,"rules":"udp/51820=wg"}`, nil)
	if okRes.Code != http.StatusOK {
		t.Fatalf("save settings status = %d: %s", okRes.Code, okRes.Body.String())
	}

	// Billing reflects 100 GiB (100 * 2^30) and mode "out"
	billRes := do(h, "GET", "/api/billing", "", nil)
	if billRes.Code != http.StatusOK {
		t.Fatalf("GET /api/billing = %d", billRes.Code)
	}
	var bill struct {
		Quota     uint64 `json:"quota"`
		QuotaUnit string `json:"quota_unit"`
		Mode      string `json:"mode"`
		ResetDay  int    `json:"reset_day"`
	}
	if err := json.Unmarshal(billRes.Body.Bytes(), &bill); err != nil {
		t.Fatal(err)
	}
	wantQuota := uint64(100) * (1 << 30)
	if bill.Quota != wantQuota || bill.QuotaUnit != "gib" || bill.Mode != "out" || bill.ResetDay != 5 {
		t.Errorf("billing = %+v, want quota %d gib out day 5", bill, wantQuota)
	}

	// Restart with unchanged CLI flags preserves saved Web UI settings
	eff2, cust2 := LoadEffectiveSettings(st, cliDef)
	if !cust2 || eff2.QuotaGB != 100 || eff2.QuotaUnit != "gib" || eff2.Rules != "udp/51820=wg" {
		t.Errorf("after restart unchanged CLI: eff=%+v cust=%v", eff2, cust2)
	}

	// Restart with explicitly changed CLI quota adopts the new CLI quota
	cliChanged := cliDef
	cliChanged.QuotaGB = 1200
	eff3, _ := LoadEffectiveSettings(st, cliChanged)
	if eff3.QuotaGB != 1200 || eff3.Rules != "udp/51820=wg" {
		t.Errorf("after CLI quota change: eff=%+v", eff3)
	}

	// Reset restores CLI defaults
	rst := do(h, "POST", "/api/settings", `{"reset":true}`, nil)
	if rst.Code != http.StatusOK {
		t.Fatalf("reset status = %d", rst.Code)
	}

	// Live endpoint exposes active_flows and conntrack_max
	lvRes := do(h, "GET", "/api/live?since=0", "", nil)
	var lv agg.Live
	if err := json.Unmarshal(lvRes.Body.Bytes(), &lv); err != nil {
		t.Fatal(err)
	}
	if lv.ActiveFlows["systemd:nginx"] != 17 || lv.ConntrackMax != 65536 {
		t.Errorf("live = %+v", lv)
	}

	// Remotes, Ports, and rDNS endpoints respond cleanly
	for _, ep := range []string{"/api/remotes?subnet=1", "/api/ports", "/api/rdns?ips=203.0.113.10"} {
		rw := do(h, "GET", ep, "", nil)
		if rw.Code != http.StatusOK {
			t.Errorf("GET %s = %d", ep, rw.Code)
		}
	}
}
