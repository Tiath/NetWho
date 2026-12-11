package web

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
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
