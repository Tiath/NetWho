package store

import (
	"path/filepath"
	"testing"
	"time"

	"netwho/internal/model"
)

func count(t *testing.T, s *Store, q string, args ...any) int64 {
	t.Helper()
	var n int64
	if err := s.db.QueryRow(q, args...).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func TestMaintainFoldsPastHoursInSQL(t *testing.T) {
	s, err := Open(filepath.Join(t.TempDir(), "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	svc := model.Service{Key: "systemd:nginx", Name: "nginx", Kind: model.KindSystemd}

	past := int64(1_600_000_000 - 1_600_000_000%3600)
	now := time.Now().Unix()
	for _, minute := range []int64{past, now - now%60} {
		c := NewChunk(minute)
		c.Services[svc.Key] = svc
		c.Svc[svc.Key] = &RxTx{Rx: 1000, Tx: 1000}
		// six remotes with equal bytes (ties at the cut), one big one, and an existing "other" row
		for _, r := range []string{"f", "e", "d", "c", "b", "a"} {
			c.Remotes[RemoteKey{svc.Key, r}] = &RxTx{Rx: 10, Tx: 10}
		}
		c.Remotes[RemoteKey{svc.Key, "big"}] = &RxTx{Rx: 500, Tx: 0}
		c.Remotes[RemoteKey{svc.Key, OtherRemote}] = &RxTx{Rx: 5, Tx: 5}
		for i, p := range []uint16{80, 81, 82, 83} {
			c.Ports[PortKey{svc.Key, "tcp", model.DirIn, p}] = &RxTx{Rx: uint64(10 + i), Tx: 0}
			c.Ports[PortKey{svc.Key, "tcp", model.DirOut, p}] = &RxTx{Rx: 1, Tx: 1}
		}
		if err := s.Write(c); err != nil {
			t.Fatal(err)
		}
	}
	cur := now - now%3600

	sums := func(table string, ts int64) (int64, int64) {
		return count(t, s, `SELECT SUM(rx) FROM `+table+` WHERE ts=?`, ts), count(t, s, `SELECT SUM(tx) FROM `+table+` WHERE ts=?`, ts)
	}
	rRx, rTx := sums("remote_hour", past)
	pRx, pTx := sums("port_hour", past)

	for run := 0; run < 2; run++ { // a second run must change nothing
		if err := s.Maintain(0, 0, 0, 3, 2); err != nil {
			t.Fatal(err)
		}
		if n := count(t, s, `SELECT COUNT(*) FROM remote_hour WHERE ts=?`, past); n != 4 {
			t.Fatalf("run %d: remote rows = %d, want 4 (top 3 + other)", run, n)
		}
		// ties break on the remote name: big, a, b stay; c..f fold
		if n := count(t, s, `SELECT COUNT(*) FROM remote_hour WHERE ts=? AND remote IN ('big','a','b')`, past); n != 3 {
			t.Errorf("run %d: kept wrong remotes", run)
		}
		if rx := count(t, s, `SELECT rx FROM remote_hour WHERE ts=? AND remote=?`, past, OtherRemote); rx != 5+40 {
			t.Errorf("run %d: other rx = %d, want 45", run, rx)
		}
		if rx, tx := sums("remote_hour", past); rx != rRx || tx != rTx {
			t.Errorf("run %d: remote sums %d/%d, want %d/%d", run, rx, tx, rRx, rTx)
		}
		// ports: top 2 of 8 stay (in/83, in/82); the rest fold into port 0 per direction
		if n := count(t, s, `SELECT COUNT(*) FROM port_hour WHERE ts=? AND port<>0`, past); n != 2 {
			t.Errorf("run %d: kept ports = %d, want 2", run, n)
		}
		if n := count(t, s, `SELECT COUNT(*) FROM port_hour WHERE ts=? AND port=0`, past); n != 2 {
			t.Errorf("run %d: port-0 rows = %d, want 2 (in, out)", run, n)
		}
		if rx, tx := sums("port_hour", past); rx != pRx || tx != pTx {
			t.Errorf("run %d: port sums %d/%d, want %d/%d", run, rx, tx, pRx, pTx)
		}
		// the current hour is still being written and is left alone
		// (skipped if the clock crossed into a new hour mid-test)
		if n := count(t, s, `SELECT COUNT(*) FROM remote_hour WHERE ts=?`, cur); time.Now().Unix()/3600*3600 == cur && n != 8 {
			t.Errorf("run %d: current hour remote rows = %d, want 8", run, n)
		}
	}
}
