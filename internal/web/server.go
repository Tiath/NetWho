// Package web serves the JSON API and the embedded single-page panel.
package web

import (
	"bytes"
	"embed"
	"encoding/json"
	"io/fs"
	"log"
	"net"
	"net/http"
	"strconv"
	"strings"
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

type Config struct {
	User, Password  string
	NoAuth          bool          // -no-auth: serve without login
	LoopbackListen  bool          // listener only reachable from this machine
	SessionTTL      time.Duration // how long a login lasts
	MinuteRetention time.Duration
	HourRetention   time.Duration
	RemoteRetention time.Duration
	Interval        time.Duration
	QuotaGB         float64 // monthly allowance, 0 = none
	QuotaMode       string  // sum | out | in | max
	ResetDay        int     // day of month the billing cycle starts
	Version         string
}

type Server struct {
	cfg  Config
	st   *store.Store
	agg  *agg.Agg
	coll collector.Collector
	sess *sessions
}

func New(cfg Config, st *store.Store, a *agg.Agg, c collector.Collector) *Server {
	return &Server{cfg: cfg, st: st, agg: a, coll: c, sess: newSessions(cfg.SessionTTL)}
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
	mux.HandleFunc("GET /api/live", s.live)
	mux.HandleFunc("GET /api/billing", s.billing)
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
	writeJSON(w, map[string]any{
		"status":           s.coll.Status(),
		"version":          s.cfg.Version,
		"auth":             !s.cfg.NoAuth,
		"interval_sec":     s.cfg.Interval.Seconds(),
		"minute_retention": s.cfg.MinuteRetention.Seconds(),
		"hour_retention":   s.cfg.HourRetention.Seconds(),
		"now":              time.Now().Unix(),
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
	d, err := s.st.ServiceDetail(r.URL.Query().Get("key"), from, to, 30)
	writeJSON(w, d, err)
}

func (s *Server) live(w http.ResponseWriter, r *http.Request) {
	since, _ := strconv.ParseInt(r.URL.Query().Get("since"), 10, 64)
	writeJSON(w, s.agg.Live(since), nil)
}

// billing reports usage in the current monthly cycle against the quota.
func (s *Server) billing(w http.ResponseWriter, r *http.Request) {
	now := time.Now()
	day := s.cfg.ResetDay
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
	switch s.cfg.QuotaMode {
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
	writeJSON(w, map[string]any{
		"start": start.Unix(), "end": end.Unix(),
		"rx": rx, "tx": tx, "used": used, "mode": s.cfg.QuotaMode,
		"quota": uint64(s.cfg.QuotaGB * 1e9), "projected": projected,
	}, nil)
}
