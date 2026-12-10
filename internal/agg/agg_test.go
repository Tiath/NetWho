package agg

import (
	"database/sql"
	"fmt"
	"path/filepath"
	"testing"
	"time"

	"netwho/internal/model"
	"netwho/internal/store"
)

func openStore(t *testing.T) (*store.Store, *sql.DB) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "t.db")
	st, err := store.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	return st, db
}

func q(t *testing.T, db *sql.DB, query string, args ...any) int64 {
	t.Helper()
	var n sql.NullInt64
	if err := db.QueryRow(query, args...).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n.Int64
}

var svc = model.Service{Key: "systemd:sshd", Name: "sshd", Kind: model.KindSystemd}

// flood sends n distinct remotes and ports for one service, spread over batches
// in the hour starting at hour, flushing after each batch.
func flood(a *Agg, hour time.Time, n, perBatch int, prefix string) {
	for i := 0; i < n; i += perBatch {
		b := model.Batch{Time: hour.Add(time.Duration(i/perBatch) * 20 * time.Second), Interval: 3 * time.Second}
		for j := i; j < i+perBatch && j < n; j++ {
			b.Flows = append(b.Flows, model.FlowDelta{
				Service: svc, Proto: "tcp", Dir: model.DirIn,
				Port:   uint16(1 + j%60000),
				Remote: fmt.Sprintf("%s.%d.%d", prefix, j/256, j%256),
				Rx:     1, Tx: 2,
			})
		}
		a.Add(b)
		a.Flush()
	}
}

func TestIngestCapBoundsRowsAndKeepsTotals(t *testing.T) {
	st, db := openStore(t)
	a := New(st, Limits{Remotes: 100, Ports: 50})
	hour := time.Unix(1_800_000_000-1_800_000_000%3600, 0)

	flood(a, hour, 100_000, 2000, "10.0")
	// a remote admitted early keeps its own row when it shows up again
	a.Add(model.Batch{Time: hour.Add(50 * time.Minute), Flows: []model.FlowDelta{
		{Service: svc, Proto: "tcp", Dir: model.DirIn, Port: 1, Remote: "10.0.0.0", Rx: 7, Tx: 7},
	}})
	a.Flush()

	ts := hour.Unix()
	if n := q(t, db, `SELECT COUNT(*) FROM remote_hour WHERE ts=?`, ts); n > 101 {
		t.Errorf("remote rows = %d, want <= 101", n)
	}
	if n := q(t, db, `SELECT COUNT(*) FROM port_hour WHERE ts=?`, ts); n > 51 {
		t.Errorf("port rows = %d, want <= 51", n)
	}
	svcRx := q(t, db, `SELECT SUM(rx) FROM svc_hour WHERE ts=?`, ts)
	svcTx := q(t, db, `SELECT SUM(tx) FROM svc_hour WHERE ts=?`, ts)
	if svcRx != 100_007 || svcTx != 200_007 {
		t.Errorf("svc totals = %d/%d", svcRx, svcTx)
	}
	for _, tbl := range []string{"remote_hour", "port_hour"} {
		rx := q(t, db, `SELECT SUM(rx) FROM `+tbl+` WHERE ts=?`, ts)
		tx := q(t, db, `SELECT SUM(tx) FROM `+tbl+` WHERE ts=?`, ts)
		if rx != svcRx || tx != svcTx {
			t.Errorf("%s totals = %d/%d, want %d/%d", tbl, rx, tx, svcRx, svcTx)
		}
	}
	if rx := q(t, db, `SELECT rx FROM remote_hour WHERE ts=? AND remote='10.0.0.0'`, ts); rx != 8 {
		t.Errorf("early remote rx = %d, want 8", rx)
	}
	if rx := q(t, db, `SELECT rx FROM remote_hour WHERE ts=? AND remote=?`, ts, store.OtherRemote); rx != 100_000-100 {
		t.Errorf("other rx = %d, want %d", rx, 100_000-100)
	}

	// a new hour gets a fresh budget
	next := hour.Add(time.Hour)
	flood(a, next, 500, 100, "10.1")
	if n := q(t, db, `SELECT COUNT(*) FROM remote_hour WHERE ts=? AND remote<>?`, next.Unix(), store.OtherRemote); n != 100 {
		t.Errorf("next hour remotes = %d, want 100", n)
	}
}

func TestNoLimits(t *testing.T) {
	st, db := openStore(t)
	a := New(st, Limits{})
	hour := time.Unix(1_800_000_000-1_800_000_000%3600, 0)
	flood(a, hour, 1000, 250, "10.0")
	if n := q(t, db, `SELECT COUNT(*) FROM remote_hour`); n != 1000 {
		t.Errorf("remote rows = %d, want 1000", n)
	}
}
