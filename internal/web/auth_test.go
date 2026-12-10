package web

import (
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"
)

func authHandler(cfg Config) (*Server, http.Handler) {
	s := New(cfg, nil, nil, nil)
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/meta", func(w http.ResponseWriter, r *http.Request) {})
	mux.HandleFunc("GET /", func(w http.ResponseWriter, r *http.Request) {})
	mux.HandleFunc("POST /api/login", s.login)
	mux.HandleFunc("POST /api/logout", s.logout)
	return s, s.auth(mux)
}

func do(h http.Handler, method, path, body string, cookie *http.Cookie) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	r.RemoteAddr = "203.0.113.7:5555"
	if cookie != nil {
		r.AddCookie(cookie)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

func sessionOf(w *httptest.ResponseRecorder) *http.Cookie {
	for _, c := range w.Result().Cookies() {
		if c.Name == sessionCookie {
			return c
		}
	}
	return nil
}

func TestLoginFlow(t *testing.T) {
	_, h := authHandler(Config{User: "admin", Password: "s3cret"})

	if w := do(h, "GET", "/api/meta", "", nil); w.Code != http.StatusUnauthorized {
		t.Fatalf("no session: got %d, want 401", w.Code)
	} else if w.Header().Get("WWW-Authenticate") != "" {
		t.Fatal("401 must not trigger the browser's Basic dialog")
	}
	if w := do(h, "GET", "/", "", nil); w.Code != http.StatusOK {
		t.Fatalf("static page must stay public to show the login form, got %d", w.Code)
	}
	if w := do(h, "POST", "/api/login", `{"user":"admin","password":"nope"}`, nil); w.Code != http.StatusUnauthorized || sessionOf(w) != nil {
		t.Fatalf("wrong password: got %d", w.Code)
	}
	if w := do(h, "GET", "/api/meta", "", &http.Cookie{Name: sessionCookie, Value: "forged"}); w.Code != http.StatusUnauthorized {
		t.Fatalf("forged cookie: got %d", w.Code)
	}

	w := do(h, "POST", "/api/login", `{"user":"admin","password":"s3cret"}`, nil)
	c := sessionOf(w)
	if w.Code != http.StatusOK || c == nil {
		t.Fatalf("login: got %d, cookie %v", w.Code, c)
	}
	if !c.HttpOnly || c.Secure || c.SameSite != http.SameSiteLaxMode {
		t.Errorf("cookie flags: %+v", c)
	}
	if w := do(h, "GET", "/api/meta", "", c); w.Code != http.StatusOK {
		t.Fatalf("with session: got %d", w.Code)
	}

	do(h, "POST", "/api/logout", "", c)
	if w := do(h, "GET", "/api/meta", "", c); w.Code != http.StatusUnauthorized {
		t.Fatalf("after logout: got %d, want 401", w.Code)
	}
}

func TestSecureCookieBehindHTTPSProxy(t *testing.T) {
	_, h := authHandler(Config{User: "admin", Password: "pw"})
	r := httptest.NewRequest("POST", "/api/login", strings.NewReader(`{"user":"admin","password":"pw"}`))
	r.Header.Set("X-Forwarded-Proto", "https")
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if c := sessionOf(w); c == nil || !c.Secure {
		t.Fatalf("want Secure cookie, got %+v", c)
	}
}

func TestBasicAuthForScripts(t *testing.T) {
	_, h := authHandler(Config{User: "admin", Password: "pw"})
	for pw, want := range map[string]int{"pw": http.StatusOK, "bad": http.StatusUnauthorized} {
		r := httptest.NewRequest("GET", "/api/meta", nil)
		r.SetBasicAuth("admin", pw)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != want {
			t.Errorf("basic auth %q: got %d, want %d", pw, w.Code, want)
		}
	}
}

func TestEmptyPasswordFailsClosed(t *testing.T) {
	_, h := authHandler(Config{})
	if w := do(h, "POST", "/api/login", `{"user":"","password":""}`, nil); w.Code == http.StatusOK {
		t.Fatal("empty password must never log in")
	}
	r := httptest.NewRequest("GET", "/api/meta", nil)
	r.Host = "127.0.0.1:8090"
	r.SetBasicAuth("", "")
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("zero config: got %d, want 401", w.Code)
	}
}

func TestLoginLockout(t *testing.T) {
	_, h := authHandler(Config{User: "admin", Password: "pw"})
	for i := 0; i < maxFails; i++ {
		do(h, "POST", "/api/login", `{"user":"admin","password":"x"}`, nil)
	}
	w := do(h, "POST", "/api/login", `{"user":"admin","password":"pw"}`, nil)
	if w.Code != http.StatusTooManyRequests || w.Header().Get("Retry-After") == "" {
		t.Fatalf("after %d failures: got %d, want 429", maxFails, w.Code)
	}
}

func TestNoAuthPublicListener(t *testing.T) {
	_, h := authHandler(Config{NoAuth: true})
	r := httptest.NewRequest("GET", "/api/meta", nil)
	r.Host = "panel.example.com"
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if w.Code != http.StatusOK {
		t.Fatalf("-no-auth: got %d, want 200", w.Code)
	}
}

func TestSessionExpiry(t *testing.T) {
	ss := newSessions(time.Hour)
	now := time.Now()
	tok := ss.create(now)
	if !ss.valid(tok, now.Add(59*time.Minute)) {
		t.Fatal("session should still be valid")
	}
	if ss.valid(tok, now.Add(61*time.Minute)) {
		t.Fatal("session should have expired")
	}
}

func TestBasicAuthCountsTowardLockout(t *testing.T) {
	_, h := authHandler(Config{User: "admin", Password: "pw"})
	basic := func(pw string) int {
		r := httptest.NewRequest("GET", "/api/meta", nil)
		r.RemoteAddr = "203.0.113.7:5555"
		r.SetBasicAuth("admin", pw)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w.Code
	}
	for i := 0; i < maxFails; i++ {
		basic("guess")
	}
	if got := basic("pw"); got != http.StatusTooManyRequests {
		t.Fatalf("correct Basic after %d failures: got %d, want 429", maxFails, got)
	}
	if w := do(h, "POST", "/api/login", `{"user":"admin","password":"pw"}`, nil); w.Code != http.StatusTooManyRequests {
		t.Fatalf("login form after Basic failures: got %d, want 429", w.Code)
	}
}

func TestClientIPBehindLocalProxy(t *testing.T) {
	for _, c := range []struct{ remote, xff, want string }{
		{"203.0.113.7:1", "", "203.0.113.7"},
		{"203.0.113.7:1", "198.51.100.9", "203.0.113.7"}, // not from a local proxy: ignore the header
		{"127.0.0.1:1", "", "127.0.0.1"},
		{"127.0.0.1:1", "10.0.0.1, 198.51.100.9", "198.51.100.9"},
		{"[::1]:1", "198.51.100.9", "198.51.100.9"},
		{"[2001:db8:1:2:aaaa::1]:1", "", "2001:db8:1:2::/64"},
		{"[::1]:1", "2001:db8:1:2:bbbb::9", "2001:db8:1:2::/64"},
		{"127.0.0.1:1", "garbage", "127.0.0.1"},
	} {
		r := httptest.NewRequest("GET", "/", nil)
		r.RemoteAddr = c.remote
		if c.xff != "" {
			r.Header.Set("X-Forwarded-For", c.xff)
		}
		if got := clientIP(r); got != c.want {
			t.Errorf("clientIP(%s, xff %q) = %s, want %s", c.remote, c.xff, got, c.want)
		}
	}
}

func TestFailMapBoundedKeepsLockouts(t *testing.T) {
	ss := newSessions(time.Hour)
	now := time.Now()
	for i := 0; i < maxFails; i++ {
		ss.fail("attacker", now)
	}
	for i := 0; i < maxFailIPs+500; i++ {
		ss.fail(strconv.Itoa(i), now)
	}
	if n := len(ss.fails); n > maxFailIPs {
		t.Fatalf("fails map grew to %d", n)
	}
	if f := ss.fails["attacker"]; f == nil || !now.Before(f.until) {
		t.Fatal("an active lockout was evicted by an address spray")
	}
}

func TestGlobalFailureCap(t *testing.T) {
	_, h := authHandler(Config{User: "admin", Password: "pw"})
	w := do(h, "POST", "/api/login", `{"user":"admin","password":"pw"}`, nil)
	c := sessionOf(w)
	for i := 0; i < maxGlobalFails; i++ { // one failure each from many addresses
		r := httptest.NewRequest("POST", "/api/login", strings.NewReader(`{"user":"admin","password":"x"}`))
		r.RemoteAddr = "127.0.0.1:1"
		r.Header.Set("X-Forwarded-For", "198.51.100."+strconv.Itoa(i))
		h.ServeHTTP(httptest.NewRecorder(), r)
	}
	r := httptest.NewRequest("POST", "/api/login", strings.NewReader(`{"user":"admin","password":"pw"}`))
	r.RemoteAddr = "192.0.2.50:1"
	w = httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if w.Code != http.StatusTooManyRequests {
		t.Fatalf("after %d failures from rotating IPs: got %d, want 429", maxGlobalFails, w.Code)
	}
	if w := do(h, "GET", "/api/meta", "", c); w.Code != http.StatusOK {
		t.Fatalf("existing session during the cap: got %d, want 200", w.Code)
	}
}
