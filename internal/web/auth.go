package web

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	sessionCookie = "netwho_session"
	defaultTTL    = 7 * 24 * time.Hour
	maxSessions   = 1000 // oldest sessions are dropped past this

	failWindow = 15 * time.Minute // failures counted per client IP within this window
	maxFails   = 10               // ... before that IP is locked out
	lockout    = 5 * time.Minute
	maxFailIPs = 10000 // client IPs tracked for failures at most

	// Global cap on failed attempts, whatever the source address: rotating IPs
	// (or a spoofed X-Forwarded-For) cannot get past it. Logged-in sessions are unaffected.
	globalWindow   = time.Minute
	maxGlobalFails = 30
)

// sessions keeps login tokens in memory: a restart logs everyone out.
type sessions struct {
	mu    sync.Mutex
	ttl   time.Duration
	byTok map[string]time.Time // token -> expiry
	fails map[string]*failure  // client IP -> recent failures

	gStart time.Time // current global window
	gFails int       // failures in it
}

type failure struct {
	n     int
	first time.Time
	until time.Time // locked out until
}

func newSessions(ttl time.Duration) *sessions {
	if ttl <= 0 {
		ttl = defaultTTL
	}
	return &sessions{ttl: ttl, byTok: map[string]time.Time{}, fails: map[string]*failure{}}
}

func (ss *sessions) create(now time.Time) string {
	b := make([]byte, 32)
	_, _ = rand.Read(b)
	tok := hex.EncodeToString(b)
	ss.mu.Lock()
	defer ss.mu.Unlock()
	for t, exp := range ss.byTok {
		if now.After(exp) {
			delete(ss.byTok, t)
		}
	}
	for len(ss.byTok) >= maxSessions {
		var oldest string
		var oe time.Time
		for t, exp := range ss.byTok {
			if oldest == "" || exp.Before(oe) {
				oldest, oe = t, exp
			}
		}
		delete(ss.byTok, oldest)
	}
	ss.byTok[tok] = now.Add(ss.ttl)
	return tok
}

func (ss *sessions) valid(tok string, now time.Time) bool {
	if tok == "" {
		return false
	}
	ss.mu.Lock()
	defer ss.mu.Unlock()
	exp, ok := ss.byTok[tok]
	if ok && now.After(exp) {
		delete(ss.byTok, tok)
		return false
	}
	return ok
}

func (ss *sessions) revoke(tok string) {
	ss.mu.Lock()
	delete(ss.byTok, tok)
	ss.mu.Unlock()
}

// locked reports whether ip has failed too often and how long it must wait.
func (ss *sessions) locked(ip string, now time.Time) time.Duration {
	ss.mu.Lock()
	defer ss.mu.Unlock()
	if f := ss.fails[ip]; f != nil && now.Before(f.until) {
		return f.until.Sub(now)
	}
	if end := ss.gStart.Add(globalWindow); ss.gFails >= maxGlobalFails && now.Before(end) {
		return end.Sub(now)
	}
	return 0
}

func (ss *sessions) fail(ip string, now time.Time) {
	ss.mu.Lock()
	defer ss.mu.Unlock()
	if now.Sub(ss.gStart) >= globalWindow {
		ss.gStart, ss.gFails = now, 0
	}
	ss.gFails++
	f := ss.fails[ip]
	if f == nil && len(ss.fails) >= maxFailIPs {
		// Bound memory under a spray of source addresses: evict entries that are not
		// locked out, never active lockouts. If every entry is locked, this IP goes
		// untracked and only the global cap applies to it.
		for k, e := range ss.fails {
			if !now.Before(e.until) {
				delete(ss.fails, k)
			}
		}
		if len(ss.fails) >= maxFailIPs {
			return
		}
	}
	if f == nil || now.Sub(f.first) > failWindow {
		f = &failure{first: now, until: timeOr(f)}
		ss.fails[ip] = f
	}
	f.n++
	if f.n >= maxFails {
		f.until = now.Add(lockout)
		f.n, f.first = 0, now
	}
}

// timeOr keeps a running lockout when a failure window restarts.
func timeOr(f *failure) time.Time {
	if f == nil {
		return time.Time{}
	}
	return f.until
}

func (ss *sessions) succeed(ip string) {
	ss.mu.Lock()
	delete(ss.fails, ip)
	ss.mu.Unlock()
}

// clientIP keys the failure counter. Behind a reverse proxy on this machine every
// request comes from loopback, so then use the hop the proxy appended to
// X-Forwarded-For; otherwise all clients would share one lockout. That header can
// be forged when the proxy does not append to it, which the global cap covers.
// IPv6 clients are grouped by /64, since one host usually owns the whole prefix.
func clientIP(r *http.Request) string {
	ip := rawClientIP(r)
	if p := net.ParseIP(ip); p != nil && p.To4() == nil {
		return p.Mask(net.CIDRMask(64, 128)).String() + "/64"
	}
	return ip
}

func rawClientIP(r *http.Request) string {
	host := r.RemoteAddr
	if h, _, err := net.SplitHostPort(host); err == nil {
		host = h
	}
	if ip := net.ParseIP(host); ip != nil && ip.IsLoopback() {
		if xff := r.Header.Values("X-Forwarded-For"); len(xff) > 0 {
			hops := strings.Split(xff[len(xff)-1], ",")
			if last := strings.TrimSpace(hops[len(hops)-1]); net.ParseIP(last) != nil {
				return last
			}
		}
	}
	return host
}

func (s *Server) checkCreds(u, p string) bool {
	if s.cfg.Password == "" { // fail closed: an unset password never matches
		return false
	}
	// evaluate both so timing does not reveal which one was wrong
	uok := subtle.ConstantTimeCompare([]byte(u), []byte(s.cfg.User))
	pok := subtle.ConstantTimeCompare([]byte(p), []byte(s.cfg.Password))
	return uok&pok == 1
}

// authorize checks the session cookie or, for scripts, HTTP Basic credentials.
// Basic attempts count toward the same lockout as the login form.
// It returns 0 when the request may proceed, else the status to answer with.
func (s *Server) authorize(w http.ResponseWriter, r *http.Request) int {
	now := time.Now()
	if c, err := r.Cookie(sessionCookie); err == nil && s.sess.valid(c.Value, now) {
		return 0
	}
	u, p, ok := r.BasicAuth()
	if !ok {
		return http.StatusUnauthorized
	}
	ip := clientIP(r)
	if d := s.sess.locked(ip, now); d > 0 {
		w.Header().Set("Retry-After", strconv.Itoa(int(d.Seconds())+1))
		return http.StatusTooManyRequests
	}
	if !s.checkCreds(u, p) {
		s.sess.fail(ip, now)
		return http.StatusUnauthorized
	}
	s.sess.succeed(ip)
	return 0
}

// auth guards the API. The static page itself holds no data and is always
// served, so it can show the login form when the API answers 401.
func (s *Server) auth(next http.Handler) http.Handler {
	if s.cfg.NoAuth {
		if !s.cfg.LoopbackListen {
			return next
		}
		// Login is off and only loopback can connect: still refuse requests whose
		// Host is not a loopback name, so a web page cannot read the panel
		// through DNS rebinding.
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if !loopbackHost(r.Host) {
				http.Error(w, "forbidden: open the panel via localhost / 127.0.0.1, or turn login back on (drop -no-auth)", http.StatusForbidden)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		public := r.URL.Path == "/api/login" || r.URL.Path == "/api/logout"
		if strings.HasPrefix(r.URL.Path, "/api/") && !public {
			switch s.authorize(w, r) {
			case 0:
			case http.StatusTooManyRequests:
				writeErr(w, http.StatusTooManyRequests, "too many failed attempts")
				return
			default:
				// no WWW-Authenticate: that would pop the browser's own dialog
				writeErr(w, http.StatusUnauthorized, "unauthorized")
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

func writeErr(w http.ResponseWriter, code int, msg string) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(map[string]string{"error": msg})
}

func isHTTPS(r *http.Request) bool {
	return r.TLS != nil || strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https")
}

func (s *Server) login(w http.ResponseWriter, r *http.Request) {
	if s.cfg.NoAuth {
		writeJSON(w, map[string]bool{"ok": true}, nil)
		return
	}
	var req struct{ User, Password string }
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "bad request")
		return
	}
	now, ip := time.Now(), clientIP(r)
	if d := s.sess.locked(ip, now); d > 0 {
		w.Header().Set("Retry-After", strconv.Itoa(int(d.Seconds())+1))
		writeErr(w, http.StatusTooManyRequests, "too many failed attempts")
		return
	}
	if !s.checkCreds(req.User, req.Password) {
		s.sess.fail(ip, now)
		writeErr(w, http.StatusUnauthorized, "wrong user or password")
		return
	}
	s.sess.succeed(ip)
	http.SetCookie(w, &http.Cookie{
		Name: sessionCookie, Value: s.sess.create(now), Path: "/",
		MaxAge: int(s.sess.ttl.Seconds()), HttpOnly: true, SameSite: http.SameSiteLaxMode,
		// Secure only over HTTPS, or a login over plain http://ip:port would never stick
		Secure: isHTTPS(r),
	})
	writeJSON(w, map[string]bool{"ok": true}, nil)
}

func (s *Server) logout(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie(sessionCookie); err == nil {
		s.sess.revoke(c.Value)
	}
	http.SetCookie(w, &http.Cookie{Name: sessionCookie, Value: "", Path: "/", MaxAge: -1, HttpOnly: true, SameSite: http.SameSiteLaxMode, Secure: isHTTPS(r)})
	writeJSON(w, map[string]bool{"ok": true}, nil)
}
