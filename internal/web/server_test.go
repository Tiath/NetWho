package web

import (
	"net/http"
	"net/http/httptest"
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
