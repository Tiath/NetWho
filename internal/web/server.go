// Package web serves the JSON API and the embedded single-page panel.
package web

import (
	"bytes"
	"embed"
	"encoding/json"
	"io/fs"
	"log"
	"math"
	"net"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"netwho/internal/agg"
	"netwho/internal/collector"
	"netwho/internal/store"
)

//go:embed static
var static embed.FS

var (
	bootViewAttr  = []byte(`data-view="boot"`)
	appViewAttr   = []byte(`data-view="app"`)
	loginViewAttr = []byte(`data-view="login"`)
)

const (
	settingsKVKey = "settings"
	cliSnapKVKey  = "settings_cli"
)

// Settings holds runtime-editable billing and port-naming configuration persisted in SQLite.
type Settings struct {
	QuotaGB   float64 `json:"quota_gb"`
	QuotaUnit string  `json:"quota_unit"` // gb (1000^3) | gib (1024^3)
	QuotaMode string  `json:"quota_mode"` // sum | out | in | max
	ResetDay  int     `json:"reset_day"`  // 1..28
	Rules     string  `json:"rules"`      // proto/port=name,...
}

func normalizeSettings(s Settings) Settings {
	if math.IsNaN(s.QuotaGB) || math.IsInf(s.QuotaGB, 0) || s.QuotaGB < 0 {
		s.QuotaGB = 0
	}
	switch s.QuotaUnit {
	case "gib":
	default:
		s.QuotaUnit = "gb"
	}
	switch s.QuotaMode {
	case "sum", "out", "in", "max":
	default:
		s.QuotaMode = "sum"
	}
	if s.ResetDay < 1 || s.ResetDay > 28 {
		s.ResetDay = 1
	}
	if m, err := collector.ParseRules(s.Rules); err == nil {
		s.Rules = formatRules(m)
	} else {
		s.Rules = strings.TrimSpace(s.Rules)
	}
	return s
}

func formatRules(m map[string]string) string {
	if len(m) == 0 {
		return ""
	}
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	parts := make([]string, 0, len(keys))
	for _, k := range keys {
		parts = append(parts, k+"="+m[k])
	}
	return strings.Join(parts, ",")
}

// LoadEffectiveSettings reconciles CLI flag defaults with any user settings saved in SQLite.
// If a CLI flag changed since the previous startup, the updated CLI flag wins; otherwise saved UI settings persist.
func LoadEffectiveSettings(st *store.Store, cliDefaults Settings) (effective Settings, customized bool) {
	cli := normalizeSettings(cliDefaults)
	if st == nil {
		return cli, false
	}
	rawSaved := st.GetKV(settingsKVKey)
	rawSnap := st.GetKV(cliSnapKVKey)
	if b, err := json.Marshal(cli); err == nil {
		_ = st.SetKV(cliSnapKVKey, string(b))
	}
	if rawSaved == "" {
		return cli, false
	}
	var saved Settings
	if err := json.Unmarshal([]byte(rawSaved), &saved); err != nil {
		return cli, false
	}
	saved = normalizeSettings(saved)
	var prevCLI Settings
	if rawSnap != "" && json.Unmarshal([]byte(rawSnap), &prevCLI) == nil {
		prevCLI = normalizeSettings(prevCLI)
		changed := false
		if cli.QuotaGB != prevCLI.QuotaGB {
			saved.QuotaGB = cli.QuotaGB
			changed = true
		}
		if cli.QuotaMode != prevCLI.QuotaMode {
			saved.QuotaMode = cli.QuotaMode
			changed = true
		}
		if cli.ResetDay != prevCLI.ResetDay {
			saved.ResetDay = cli.ResetDay
			changed = true
		}
		if cli.Rules != prevCLI.Rules {
			saved.Rules = cli.Rules
			changed = true
		}
		if changed {
			if b, err := json.Marshal(saved); err == nil {
				_ = st.SetKV(settingsKVKey, string(b))
			}
		}
	}
	return saved, true
}

type Config struct {
	User, Password     string
	NoAuth             bool          // -no-auth: serve without login
	LoopbackListen     bool          // listener only reachable from this machine
	SessionTTL         time.Duration // how long a login lasts
	MinuteRetention    time.Duration
	HourRetention      time.Duration
	RemoteRetention    time.Duration
	Interval           time.Duration
	QuotaGB            float64 // monthly allowance, 0 = none (legacy fallback if Settings unset)
	QuotaUnit          string  // gb | gib
	QuotaMode          string  // sum | out | in | max
	ResetDay           int     // day of month the billing cycle starts
	Rules              string
	Defaults           Settings
	HasDefaults        bool
	SettingsCustomized bool
	Version            string
}

type Server struct {
	cfg  Config
	st   *store.Store
	agg  *agg.Agg
	coll collector.Collector
	sess *sessions
	rdns *rdnsCache

	cfgMu      sync.RWMutex
	defaults   Settings
	settings   Settings
	customized bool
}

func New(cfg Config, st *store.Store, a *agg.Agg, c collector.Collector) *Server {
	cur := normalizeSettings(Settings{
		QuotaGB:   cfg.QuotaGB,
		QuotaUnit: cfg.QuotaUnit,
		QuotaMode: cfg.QuotaMode,
		ResetDay:  cfg.ResetDay,
		Rules:     cfg.Rules,
	})
	def := cur
	if cfg.HasDefaults {
		def = normalizeSettings(cfg.Defaults)
	}
	return &Server{
		cfg:        cfg,
		st:         st,
		agg:        a,
		coll:       c,
		sess:       newSessions(cfg.SessionTTL),
		rdns:       newRDNSCache(),
		defaults:   def,
		settings:   cur,
		customized: cfg.SettingsCustomized,
	}
}

func (s *Server) currentSettings() (cur, def Settings, customized bool) {
	s.cfgMu.RLock()
	defer s.cfgMu.RUnlock()
	return s.settings, s.defaults, s.customized
}

func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	sub, _ := fs.Sub(static, "static")
	mux.HandleFunc("GET /{$}", s.index)
	mux.HandleFunc("GET /index.html", s.index)
	mux.Handle("GET /", http.FileServerFS(sub))
	mux.HandleFunc("GET /api/meta", s.meta)
	mux.HandleFunc("GET /api/summary", s.summary)
	mux.HandleFunc("GET /api/series", s.series)
	mux.HandleFunc("GET /api/service", s.service)
	mux.HandleFunc("GET /api/remotes", s.remotes)
	mux.HandleFunc("GET /api/ports", s.ports)
	mux.HandleFunc("GET /api/rdns", s.rdnsLookup)
	mux.HandleFunc("GET /api/live", s.live)
	mux.HandleFunc("GET /api/billing", s.billing)
	mux.HandleFunc("GET /api/settings", s.getSettings)
	mux.HandleFunc("POST /api/settings", s.saveSettings)
	mux.HandleFunc("POST /api/login", s.login)
	mux.HandleFunc("POST /api/logout", s.logout)
	return s.auth(mux)
}

func (s *Server) hasSession(r *http.Request) bool {
	if s.cfg.NoAuth {
		return true
	}
	c, err := r.Cookie(sessionCookie)
	return err == nil && s.sess.valid(c.Value, time.Now())
}

// index serves index.html with the initial view stamped server-side so
// unauthenticated visits render the login screen directly without flashing the dashboard.
func (s *Server) index(w http.ResponseWriter, r *http.Request) {
	raw, err := static.ReadFile("static/index.html")
	if err != nil {
		http.Error(w, "missing index.html", http.StatusInternalServerError)
		return
	}
	view := loginViewAttr
	if s.hasSession(r) {
		view = appViewAttr
	}
	page := bytes.Replace(raw, bootViewAttr, view, 1)
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Vary", "Cookie")
	_, _ = w.Write(page)
}

// loopbackHost reports whether a Host header names this machine's loopback.
func loopbackHost(host string) bool {
	if h, _, err := net.SplitHostPort(host); err == nil {
		host = h
	}
	host = strings.TrimSuffix(strings.TrimPrefix(host, "["), "]")
	if strings.EqualFold(host, "localhost") {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

func writeJSON(w http.ResponseWriter, v any, err error) {
	if err != nil {
		log.Printf("api: %v", err)
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	_ = json.NewEncoder(w).Encode(v)
}

// rangeOf reads from/to (unix seconds); defaults to the last 24h.
func rangeOf(r *http.Request) (int64, int64) {
	now := time.Now().Unix()
	to, err := strconv.ParseInt(r.URL.Query().Get("to"), 10, 64)
	if err != nil || to <= 0 || to > now+60 {
		to = now + 60
	}
	from, err := strconv.ParseInt(r.URL.Query().Get("from"), 10, 64)
	if err != nil || from <= 0 || from >= to {
		from = to - 86400
	}
	return from, to
}

func (s *Server) meta(w http.ResponseWriter, r *http.Request) {
	var st any
	if s.coll != nil {
		st = s.coll.Status()
	}
	cur, _, customized := s.currentSettings()
	writeJSON(w, map[string]any{
		"status":              st,
		"version":             s.cfg.Version,
		"auth":                !s.cfg.NoAuth,
		"interval_sec":        s.cfg.Interval.Seconds(),
		"minute_retention":    s.cfg.MinuteRetention.Seconds(),
		"hour_retention":      s.cfg.HourRetention.Seconds(),
		"settings":            cur,
		"settings_customized": customized,
		"now":                 time.Now().Unix(),
	}, nil)
}

func (s *Server) summary(w http.ResponseWriter, r *http.Request) {
	from, to := rangeOf(r)
	sum, err := s.st.Summary(from, to, s.cfg.MinuteRetention, 4)
	writeJSON(w, sum, err)
}

func (s *Server) series(w http.ResponseWriter, r *http.Request) {
	from, to := rangeOf(r)
	tz, _ := strconv.ParseInt(r.URL.Query().Get("tz"), 10, 64) // seconds east of UTC
	ser, err := s.st.Series(from, to, tz, s.cfg.MinuteRetention, 120)
	writeJSON(w, ser, err)
}

func (s *Server) service(w http.ResponseWriter, r *http.Request) {
	from, to := rangeOf(r)
	subnet := r.URL.Query().Get("subnet") == "1"
	d, err := s.st.ServiceDetail(r.URL.Query().Get("key"), from, to, subnet, 50)
	writeJSON(w, d, err)
}

func (s *Server) remotes(w http.ResponseWriter, r *http.Request) {
	from, to := rangeOf(r)
	subnet := r.URL.Query().Get("subnet") == "1"
	list, err := s.st.GlobalRemotes(from, to, subnet, 100)
	writeJSON(w, map[string]any{"from": from, "to": to, "subnet": subnet, "remotes": list}, err)
}

func (s *Server) ports(w http.ResponseWriter, r *http.Request) {
	from, to := rangeOf(r)
	list, err := s.st.GlobalPorts(from, to, 100)
	writeJSON(w, map[string]any{"from": from, "to": to, "ports": list}, err)
}

func (s *Server) rdnsLookup(w http.ResponseWriter, r *http.Request) {
	raw := r.URL.Query().Get("ips")
	if raw == "" {
		writeJSON(w, map[string]string{}, nil)
		return
	}
	demoMode := s.coll != nil && s.coll.Status().Collector == "demo"
	res := s.rdns.LookupBatch(r.Context(), strings.Split(raw, ","), demoMode)
	writeJSON(w, res, nil)
}

func (s *Server) live(w http.ResponseWriter, r *http.Request) {
	since, _ := strconv.ParseInt(r.URL.Query().Get("since"), 10, 64)
	lv := s.agg.Live(since)
	if s.coll != nil {
		st := s.coll.Status()
		lv.TrackedFlows = st.TrackedFlows
		lv.ConntrackMax = st.ConntrackMax
	}
	writeJSON(w, lv, nil)
}

// billing reports usage in the current monthly cycle against the quota.
func (s *Server) billing(w http.ResponseWriter, r *http.Request) {
	cur, _, _ := s.currentSettings()
	now := time.Now()
	day := cur.ResetDay
	if day < 1 || day > 28 {
		day = 1
	}
	start := time.Date(now.Year(), now.Month(), day, 0, 0, 0, 0, time.Local)
	if now.Before(start) {
		start = start.AddDate(0, -1, 0)
	}
	end := start.AddDate(0, 1, 0)
	rx, tx, err := s.st.NicTotal(start.Unix(), now.Unix()+3600)
	if err != nil {
		writeJSON(w, nil, err)
		return
	}
	var used uint64
	switch cur.QuotaMode {
	case "out":
		used = tx
	case "in":
		used = rx
	case "max":
		used = max(rx, tx)
	default:
		used = rx + tx
	}
	elapsed := now.Sub(start).Seconds()
	total := end.Sub(start).Seconds()
	projected := uint64(0)
	if elapsed > 3600 {
		projected = uint64(float64(used) / elapsed * total)
	}
	unitBytes := 1e9
	if cur.QuotaUnit == "gib" {
		unitBytes = float64(1 << 30)
	}
	writeJSON(w, map[string]any{
		"start": start.Unix(), "end": end.Unix(), "now": now.Unix(),
		"rx": rx, "tx": tx, "used": used, "mode": cur.QuotaMode,
		"quota": uint64(cur.QuotaGB * unitBytes), "quota_gb": cur.QuotaGB,
		"quota_unit": cur.QuotaUnit, "reset_day": day, "projected": projected,
	}, nil)
}

func (s *Server) getSettings(w http.ResponseWriter, r *http.Request) {
	cur, def, customized := s.currentSettings()
	writeJSON(w, map[string]any{
		"settings":   cur,
		"defaults":   def,
		"customized": customized,
	}, nil)
}

func (s *Server) saveSettings(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Reset     bool    `json:"reset"`
		QuotaGB   float64 `json:"quota_gb"`
		QuotaUnit string  `json:"quota_unit"`
		QuotaMode string  `json:"quota_mode"`
		ResetDay  int     `json:"reset_day"`
		Rules     string  `json:"rules"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16384)).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid JSON payload")
		return
	}

	s.cfgMu.Lock()
	def := s.defaults
	if req.Reset {
		if s.st != nil {
			if err := s.st.DeleteKV(settingsKVKey); err != nil {
				s.cfgMu.Unlock()
				writeErr(w, http.StatusInternalServerError, err.Error())
				return
			}
		}
		s.settings = def
		s.customized = false
		s.cfgMu.Unlock()
		if s.coll != nil {
			if m, err := collector.ParseRules(def.Rules); err == nil {
				s.coll.SetRules(m)
			}
		}
		writeJSON(w, map[string]any{"settings": def, "defaults": def, "customized": false}, nil)
		return
	}
	s.cfgMu.Unlock()

	if math.IsNaN(req.QuotaGB) || math.IsInf(req.QuotaGB, 0) || req.QuotaGB < 0 || req.QuotaGB > 1e7 {
		writeErr(w, http.StatusBadRequest, "invalid quota_gb (must be >= 0)")
		return
	}
	if req.QuotaUnit == "" {
		req.QuotaUnit = "gb"
	}
	if req.QuotaUnit != "gb" && req.QuotaUnit != "gib" {
		writeErr(w, http.StatusBadRequest, "invalid quota_unit (want gb or gib)")
		return
	}
	switch req.QuotaMode {
	case "sum", "out", "in", "max":
	default:
		writeErr(w, http.StatusBadRequest, "invalid quota_mode (want sum, out, in, or max)")
		return
	}
	if req.ResetDay < 1 || req.ResetDay > 28 {
		writeErr(w, http.StatusBadRequest, "invalid reset_day (want 1..28)")
		return
	}
	ruleMap, err := collector.ParseRules(req.Rules)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	next := Settings{
		QuotaGB:   req.QuotaGB,
		QuotaUnit: req.QuotaUnit,
		QuotaMode: req.QuotaMode,
		ResetDay:  req.ResetDay,
		Rules:     formatRules(ruleMap),
	}
	if s.st != nil {
		raw, err := json.Marshal(next)
		if err != nil {
			writeErr(w, http.StatusInternalServerError, err.Error())
			return
		}
		if err := s.st.SetKV(settingsKVKey, string(raw)); err != nil {
			writeErr(w, http.StatusInternalServerError, err.Error())
			return
		}
	}
	s.cfgMu.Lock()
	s.settings = next
	s.customized = true
	def = s.defaults
	s.cfgMu.Unlock()

	if s.coll != nil {
		s.coll.SetRules(ruleMap)
	}
	writeJSON(w, map[string]any{"settings": next, "defaults": def, "customized": true}, nil)
}
