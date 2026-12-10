// Package store keeps traffic in SQLite as time buckets: per-minute rows for recent
// detail, per-hour rows for long ranges, and hourly port / remote-IP breakdowns.
package store

import (
	"database/sql"
	"fmt"
	"sync"
	"time"

	_ "modernc.org/sqlite"

	"netwho/internal/model"
)

const schema = `
CREATE TABLE IF NOT EXISTS services(id INTEGER PRIMARY KEY, key TEXT UNIQUE NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, last_seen INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS svc_min (ts INTEGER NOT NULL, svc INTEGER NOT NULL, rx INTEGER NOT NULL, tx INTEGER NOT NULL, PRIMARY KEY(ts, svc)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS svc_hour(ts INTEGER NOT NULL, svc INTEGER NOT NULL, rx INTEGER NOT NULL, tx INTEGER NOT NULL, PRIMARY KEY(ts, svc)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS nic_min (ts INTEGER NOT NULL, iface TEXT NOT NULL, ext INTEGER NOT NULL, rx INTEGER NOT NULL, tx INTEGER NOT NULL, PRIMARY KEY(ts, iface)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS nic_hour(ts INTEGER NOT NULL, iface TEXT NOT NULL, ext INTEGER NOT NULL, rx INTEGER NOT NULL, tx INTEGER NOT NULL, PRIMARY KEY(ts, iface)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS port_hour(ts INTEGER NOT NULL, svc INTEGER NOT NULL, proto TEXT NOT NULL, dir TEXT NOT NULL, port INTEGER NOT NULL, rx INTEGER NOT NULL, tx INTEGER NOT NULL, PRIMARY KEY(ts, svc, proto, dir, port)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS remote_hour(ts INTEGER NOT NULL, svc INTEGER NOT NULL, remote TEXT NOT NULL, rx INTEGER NOT NULL, tx INTEGER NOT NULL, PRIMARY KEY(ts, svc, remote)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT NOT NULL);
`

// OtherRemote collects remote IPs pruned out of the per-hour top list.
const OtherRemote = "(其他)"

type Store struct {
	db  *sql.DB
	mu  sync.Mutex
	ids map[string]int64
}

func Open(path string) (*Store, error) {
	db, err := sql.Open("sqlite", "file:"+path+"?_pragma=journal_mode(WAL)&_pragma=synchronous(NORMAL)&_pragma=busy_timeout(5000)")
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(4)
	if _, err := db.Exec(schema); err != nil {
		return nil, fmt.Errorf("init schema: %w", err)
	}
	s := &Store{db: db, ids: map[string]int64{}}
	rows, err := db.Query(`SELECT id, key FROM services`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var id int64
		var k string
		if err := rows.Scan(&id, &k); err != nil {
			return nil, err
		}
		s.ids[k] = id
	}
	return s, rows.Err()
}

func (s *Store) Close() error { return s.db.Close() }

func (s *Store) GetKV(k string) string {
	var v string
	_ = s.db.QueryRow(`SELECT v FROM kv WHERE k=?`, k).Scan(&v)
	return v
}

func (s *Store) SetKV(k, v string) error {
	_, err := s.db.Exec(`INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`, k, v)
	return err
}

// RxTx is a byte pair.
type RxTx struct{ Rx, Tx uint64 }

func (a *RxTx) Add(rx, tx uint64) { a.Rx += rx; a.Tx += tx }

type PortKey struct {
	Svc   string
	Proto string
	Dir   string
	Port  uint16
}

type RemoteKey struct{ Svc, Remote string }

type NicKey struct {
	Iface string
	Ext   bool
}

// Chunk is the traffic of one minute (possibly a partial minute; writes are additive).
type Chunk struct {
	Minute   int64 // unix seconds, multiple of 60
	Services map[string]model.Service
	Svc      map[string]*RxTx
	Nic      map[NicKey]*RxTx
	Ports    map[PortKey]*RxTx
	Remotes  map[RemoteKey]*RxTx
}

func NewChunk(minute int64) *Chunk {
	return &Chunk{
		Minute:   minute,
		Services: map[string]model.Service{},
		Svc:      map[string]*RxTx{},
		Nic:      map[NicKey]*RxTx{},
		Ports:    map[PortKey]*RxTx{},
		Remotes:  map[RemoteKey]*RxTx{},
	}
}

func (c *Chunk) Empty() bool { return len(c.Svc) == 0 && len(c.Nic) == 0 }

func (s *Store) serviceID(tx *sql.Tx, svc model.Service, ts int64) (int64, error) {
	if id, ok := s.ids[svc.Key]; ok {
		_, err := tx.Exec(`UPDATE services SET name=?, kind=?, last_seen=MAX(last_seen, ?) WHERE id=?`, svc.Name, svc.Kind, ts, id)
		return id, err
	}
	res, err := tx.Exec(`INSERT INTO services(key,name,kind,last_seen) VALUES(?,?,?,?)
		ON CONFLICT(key) DO UPDATE SET name=excluded.name, kind=excluded.kind`, svc.Key, svc.Name, svc.Kind, ts)
	if err != nil {
		return 0, err
	}
	id, err := res.LastInsertId()
	if err != nil || id == 0 {
		err = tx.QueryRow(`SELECT id FROM services WHERE key=?`, svc.Key).Scan(&id)
	}
	if err == nil {
		s.ids[svc.Key] = id
	}
	return id, err
}

// Write adds a chunk to the minute and hour tables in one transaction.
func (s *Store) Write(c *Chunk) error {
	if c.Empty() {
		return nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	hour := c.Minute - c.Minute%3600
	ids := map[string]int64{}
	for k, svc := range c.Services {
		id, err := s.serviceID(tx, svc, c.Minute)
		if err != nil {
			return err
		}
		ids[k] = id
	}
	up := func(q string, args ...any) error {
		_, err := tx.Exec(q, args...)
		return err
	}
	for k, v := range c.Svc {
		for _, t := range []struct {
			table string
			ts    int64
		}{{"svc_min", c.Minute}, {"svc_hour", hour}} {
			if err := up(`INSERT INTO `+t.table+`(ts,svc,rx,tx) VALUES(?,?,?,?) ON CONFLICT(ts,svc) DO UPDATE SET rx=rx+excluded.rx, tx=tx+excluded.tx`,
				t.ts, ids[k], int64(v.Rx), int64(v.Tx)); err != nil {
				return err
			}
		}
	}
	for k, v := range c.Nic {
		for _, t := range []struct {
			table string
			ts    int64
		}{{"nic_min", c.Minute}, {"nic_hour", hour}} {
			if err := up(`INSERT INTO `+t.table+`(ts,iface,ext,rx,tx) VALUES(?,?,?,?,?) ON CONFLICT(ts,iface) DO UPDATE SET rx=rx+excluded.rx, tx=tx+excluded.tx, ext=excluded.ext`,
				t.ts, k.Iface, b2i(k.Ext), int64(v.Rx), int64(v.Tx)); err != nil {
				return err
			}
		}
	}
	for k, v := range c.Ports {
		if err := up(`INSERT INTO port_hour(ts,svc,proto,dir,port,rx,tx) VALUES(?,?,?,?,?,?,?) ON CONFLICT(ts,svc,proto,dir,port) DO UPDATE SET rx=rx+excluded.rx, tx=tx+excluded.tx`,
			hour, ids[k.Svc], k.Proto, k.Dir, int(k.Port), int64(v.Rx), int64(v.Tx)); err != nil {
			return err
		}
	}
	for k, v := range c.Remotes {
		if err := up(`INSERT INTO remote_hour(ts,svc,remote,rx,tx) VALUES(?,?,?,?,?) ON CONFLICT(ts,svc,remote) DO UPDATE SET rx=rx+excluded.rx, tx=tx+excluded.tx`,
			hour, ids[k.Svc], k.Remote, int64(v.Rx), int64(v.Tx)); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func b2i(b bool) int {
	if b {
		return 1
	}
	return 0
}

// Maintain prunes old rows and folds remote IPs outside each hour's top N into one "(其他)" row.
func (s *Store) Maintain(minuteRetention, hourRetention, remoteRetention time.Duration, topRemotes, topPorts int) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now().Unix()
	stmts := []struct {
		q  string
		ts int64
	}{
		{`DELETE FROM svc_min WHERE ts < ?`, now - int64(minuteRetention.Seconds())},
		{`DELETE FROM nic_min WHERE ts < ?`, now - int64(minuteRetention.Seconds())},
		{`DELETE FROM svc_hour WHERE ts < ?`, now - int64(hourRetention.Seconds())},
		{`DELETE FROM nic_hour WHERE ts < ?`, now - int64(hourRetention.Seconds())},
		{`DELETE FROM port_hour WHERE ts < ?`, now - int64(hourRetention.Seconds())},
		{`DELETE FROM remote_hour WHERE ts < ?`, now - int64(remoteRetention.Seconds())},
	}
	for i, st := range stmts {
		ret := []time.Duration{minuteRetention, minuteRetention, hourRetention, hourRetention, hourRetention, remoteRetention}[i]
		if ret <= 0 { // 0 = keep forever
			continue
		}
		if _, err := s.db.Exec(st.q, st.ts); err != nil {
			return err
		}
	}
	// compact finished hours only
	cur := now - now%3600
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	const ranked = `SELECT ts, svc, remote, rx, tx FROM (
		SELECT ts, svc, remote, rx, tx, ROW_NUMBER() OVER (PARTITION BY ts, svc ORDER BY rx+tx DESC) AS rn
		FROM remote_hour WHERE ts < ? AND remote <> ?) WHERE rn > ?`
	rows, err := tx.Query(ranked, cur, OtherRemote, topRemotes)
	if err != nil {
		return err
	}
	type row struct {
		ts, svc int64
		remote  string
		rx, tx  int64
	}
	var extra []row
	for rows.Next() {
		var r row
		if err := rows.Scan(&r.ts, &r.svc, &r.remote, &r.rx, &r.tx); err != nil {
			rows.Close()
			return err
		}
		extra = append(extra, r)
	}
	rows.Close()
	for _, r := range extra {
		if _, err := tx.Exec(`DELETE FROM remote_hour WHERE ts=? AND svc=? AND remote=?`, r.ts, r.svc, r.remote); err != nil {
			return err
		}
		if _, err := tx.Exec(`INSERT INTO remote_hour(ts,svc,remote,rx,tx) VALUES(?,?,?,?,?) ON CONFLICT(ts,svc,remote) DO UPDATE SET rx=rx+excluded.rx, tx=tx+excluded.tx`,
			r.ts, r.svc, OtherRemote, r.rx, r.tx); err != nil {
			return err
		}
	}
	// ports: outbound rows are keyed by remote port, scans hit many inbound ports;
	// keep each hour's top N per service and fold the rest into port 0 ("其他端口")
	const rankedPorts = `SELECT ts, svc, proto, dir, port, rx, tx FROM (
		SELECT ts, svc, proto, dir, port, rx, tx, ROW_NUMBER() OVER (PARTITION BY ts, svc ORDER BY rx+tx DESC) AS rn
		FROM port_hour WHERE ts < ? AND port <> 0) WHERE rn > ?`
	prows, err := tx.Query(rankedPorts, cur, topPorts)
	if err != nil {
		return err
	}
	type prow struct {
		ts, svc    int64
		proto, dir string
		port       int
		rx, tx     int64
	}
	var pextra []prow
	for prows.Next() {
		var r prow
		if err := prows.Scan(&r.ts, &r.svc, &r.proto, &r.dir, &r.port, &r.rx, &r.tx); err != nil {
			prows.Close()
			return err
		}
		pextra = append(pextra, r)
	}
	prows.Close()
	for _, r := range pextra {
		if _, err := tx.Exec(`DELETE FROM port_hour WHERE ts=? AND svc=? AND proto=? AND dir=? AND port=?`, r.ts, r.svc, r.proto, r.dir, r.port); err != nil {
			return err
		}
		if _, err := tx.Exec(`INSERT INTO port_hour(ts,svc,proto,dir,port,rx,tx) VALUES(?,?,?,?,0,?,?) ON CONFLICT(ts,svc,proto,dir,port) DO UPDATE SET rx=rx+excluded.rx, tx=tx+excluded.tx`,
			r.ts, r.svc, r.proto, r.dir, r.rx, r.tx); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// ---- queries ----

// Resolution picks the bucket table for a range: minute rows while they are retained.
func Resolution(from, to int64, minuteRetention time.Duration) (svcTable, nicTable string, bucket int64) {
	inRetention := minuteRetention <= 0 || from >= time.Now().Unix()-int64(minuteRetention.Seconds())+60
	if inRetention && to-from <= 7*86400 {
		return "svc_min", "nic_min", 60
	}
	return "svc_hour", "nic_hour", 3600
}

type ServiceTotal struct {
	ID    int64       `json:"id"`
	Key   string      `json:"key"`
	Name  string      `json:"name"`
	Kind  string      `json:"kind"`
	Rx    uint64      `json:"rx"`
	Tx    uint64      `json:"tx"`
	Ports []PortTotal `json:"ports"`
}

type PortTotal struct {
	Proto string `json:"proto"`
	Dir   string `json:"dir"`
	Port  int    `json:"port"`
	Rx    uint64 `json:"rx"`
	Tx    uint64 `json:"tx"`
}

type IfaceTotal struct {
	Name string `json:"name"`
	Ext  bool   `json:"ext"`
	Rx   uint64 `json:"rx"`
	Tx   uint64 `json:"tx"`
}

type Summary struct {
	From       int64          `json:"from"`
	To         int64          `json:"to"`
	Bucket     int64          `json:"bucket"`
	Nic        RxTxJSON       `json:"nic"`
	Attributed RxTxJSON       `json:"attributed"`
	Services   []ServiceTotal `json:"services"`
	Ifaces     []IfaceTotal   `json:"ifaces"`
}

type RxTxJSON struct {
	Rx uint64 `json:"rx"`
	Tx uint64 `json:"tx"`
}

func floorTo(ts, b int64) int64 { return ts - ((ts%b)+b)%b }

func (s *Store) Summary(from, to int64, minuteRetention time.Duration, portsPerSvc int) (*Summary, error) {
	svcT, nicT, b := Resolution(from, to, minuteRetention)
	f := floorTo(from, b)
	out := &Summary{From: from, To: to, Bucket: b, Services: []ServiceTotal{}, Ifaces: []IfaceTotal{}}
	rows, err := s.db.Query(`SELECT s.id, s.key, s.name, s.kind, SUM(t.rx), SUM(t.tx) FROM `+svcT+` t JOIN services s ON s.id=t.svc
		WHERE t.ts >= ? AND t.ts < ? GROUP BY s.id ORDER BY SUM(t.rx)+SUM(t.tx) DESC`, f, to)
	if err != nil {
		return nil, err
	}
	idx := map[int64]int{}
	for rows.Next() {
		var st ServiceTotal
		var rx, tx int64
		if err := rows.Scan(&st.ID, &st.Key, &st.Name, &st.Kind, &rx, &tx); err != nil {
			rows.Close()
			return nil, err
		}
		st.Rx, st.Tx = uint64(rx), uint64(tx)
		st.Ports = []PortTotal{}
		out.Attributed.Rx += st.Rx
		out.Attributed.Tx += st.Tx
		idx[st.ID] = len(out.Services)
		out.Services = append(out.Services, st)
	}
	rows.Close()

	rows, err = s.db.Query(`SELECT iface, MAX(ext), SUM(rx), SUM(tx) FROM `+nicT+` WHERE ts >= ? AND ts < ? GROUP BY iface ORDER BY SUM(rx)+SUM(tx) DESC`, f, to)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var it IfaceTotal
		var ext int
		var rx, tx int64
		if err := rows.Scan(&it.Name, &ext, &rx, &tx); err != nil {
			rows.Close()
			return nil, err
		}
		it.Ext, it.Rx, it.Tx = ext == 1, uint64(rx), uint64(tx)
		if it.Ext {
			out.Nic.Rx += it.Rx
			out.Nic.Tx += it.Tx
		}
		out.Ifaces = append(out.Ifaces, it)
	}
	rows.Close()

	if portsPerSvc > 0 {
		rows, err = s.db.Query(`SELECT svc, proto, dir, port, rx, tx FROM (
			SELECT svc, proto, dir, port, SUM(rx) rx, SUM(tx) tx,
			ROW_NUMBER() OVER (PARTITION BY svc ORDER BY SUM(rx)+SUM(tx) DESC) rn
			FROM port_hour WHERE ts >= ? AND ts < ? GROUP BY svc, proto, dir, port) WHERE rn <= ?`, floorTo(from, 3600), to, portsPerSvc)
		if err != nil {
			return nil, err
		}
		for rows.Next() {
			var id int64
			var p PortTotal
			var rx, tx int64
			if err := rows.Scan(&id, &p.Proto, &p.Dir, &p.Port, &rx, &tx); err != nil {
				rows.Close()
				return nil, err
			}
			p.Rx, p.Tx = uint64(rx), uint64(tx)
			if i, ok := idx[id]; ok {
				out.Services[i].Ports = append(out.Services[i].Ports, p)
			}
		}
		rows.Close()
	}
	return out, nil
}

type Series struct {
	Step     int64       `json:"step"`
	TS       []int64     `json:"ts"`
	Nic      SeriesPair  `json:"nic"`
	Services []SeriesSvc `json:"services"`
}

type SeriesPair struct {
	Rx []uint64 `json:"rx"`
	Tx []uint64 `json:"tx"`
}

type SeriesSvc struct {
	Key  string `json:"key"`
	Name string `json:"name"`
	Kind string `json:"kind"`
	SeriesPair
}

var steps = []int64{60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200, 86400, 7 * 86400}

// PickStep chooses a bucket size giving at most maxPoints points.
func PickStep(from, to, minStep int64, maxPoints int64) int64 {
	for _, s := range steps {
		if s >= minStep && (to-from)/s <= maxPoints {
			return s
		}
	}
	return steps[len(steps)-1]
}

// Series returns per-step traffic for every service and the external NICs.
// tzOffset (seconds east of UTC) aligns day buckets to the viewer's midnight.
func (s *Store) Series(from, to int64, tzOffset int64, minuteRetention time.Duration, maxPoints int64) (*Series, error) {
	svcT, nicT, b := Resolution(from, to, minuteRetention)
	step := PickStep(from, to, b, maxPoints)
	start := floorTo(from+tzOffset, step) - tzOffset
	n := int((to - start + step - 1) / step)
	if n <= 0 {
		n = 1
	}
	out := &Series{Step: step, TS: make([]int64, n), Services: []SeriesSvc{}}
	for i := range out.TS {
		out.TS[i] = start + int64(i)*step
	}
	out.Nic = SeriesPair{make([]uint64, n), make([]uint64, n)}
	bucketOf := func(ts int64) int {
		i := int((ts - start) / step)
		if i < 0 {
			return -1
		}
		if i >= n {
			return n - 1
		}
		return i
	}

	rows, err := s.db.Query(`SELECT ts, SUM(rx), SUM(tx) FROM `+nicT+` WHERE ext=1 AND ts >= ? AND ts < ? GROUP BY ts`, floorTo(start, b), to)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var ts, rx, tx int64
		if err := rows.Scan(&ts, &rx, &tx); err != nil {
			rows.Close()
			return nil, err
		}
		if i := bucketOf(ts); i >= 0 {
			out.Nic.Rx[i] += uint64(rx)
			out.Nic.Tx[i] += uint64(tx)
		}
	}
	rows.Close()

	rows, err = s.db.Query(`SELECT t.ts, s.key, s.name, s.kind, t.rx, t.tx FROM `+svcT+` t JOIN services s ON s.id=t.svc WHERE t.ts >= ? AND t.ts < ?`, floorTo(start, b), to)
	if err != nil {
		return nil, err
	}
	idx := map[string]int{}
	for rows.Next() {
		var ts, rx, tx int64
		var key, name, kind string
		if err := rows.Scan(&ts, &key, &name, &kind, &rx, &tx); err != nil {
			rows.Close()
			return nil, err
		}
		j, ok := idx[key]
		if !ok {
			j = len(out.Services)
			idx[key] = j
			out.Services = append(out.Services, SeriesSvc{Key: key, Name: name, Kind: kind,
				SeriesPair: SeriesPair{make([]uint64, n), make([]uint64, n)}})
		}
		if i := bucketOf(ts); i >= 0 {
			out.Services[j].Rx[i] += uint64(rx)
			out.Services[j].Tx[i] += uint64(tx)
		}
	}
	rows.Close()
	return out, nil
}

type Detail struct {
	Ports   []PortTotal   `json:"ports"`
	Remotes []RemoteTotal `json:"remotes"`
}

type RemoteTotal struct {
	IP string `json:"ip"`
	Rx uint64 `json:"rx"`
	Tx uint64 `json:"tx"`
}

// ServiceDetail returns the port and remote-IP breakdown of one service (hour granularity).
func (s *Store) ServiceDetail(key string, from, to int64, limit int) (*Detail, error) {
	out := &Detail{Ports: []PortTotal{}, Remotes: []RemoteTotal{}}
	var id int64
	if err := s.db.QueryRow(`SELECT id FROM services WHERE key=?`, key).Scan(&id); err != nil {
		if err == sql.ErrNoRows {
			return out, nil
		}
		return nil, err
	}
	f := floorTo(from, 3600)
	rows, err := s.db.Query(`SELECT proto, dir, port, SUM(rx), SUM(tx) FROM port_hour WHERE svc=? AND ts >= ? AND ts < ?
		GROUP BY proto, dir, port ORDER BY SUM(rx)+SUM(tx) DESC LIMIT ?`, id, f, to, limit)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var p PortTotal
		var rx, tx int64
		if err := rows.Scan(&p.Proto, &p.Dir, &p.Port, &rx, &tx); err != nil {
			rows.Close()
			return nil, err
		}
		p.Rx, p.Tx = uint64(rx), uint64(tx)
		out.Ports = append(out.Ports, p)
	}
	rows.Close()
	rows, err = s.db.Query(`SELECT remote, SUM(rx), SUM(tx) FROM remote_hour WHERE svc=? AND ts >= ? AND ts < ?
		GROUP BY remote ORDER BY (remote = ?) ASC, SUM(rx)+SUM(tx) DESC LIMIT ?`, id, f, to, OtherRemote, limit)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var r RemoteTotal
		var rx, tx int64
		if err := rows.Scan(&r.IP, &rx, &tx); err != nil {
			rows.Close()
			return nil, err
		}
		r.Rx, r.Tx = uint64(rx), uint64(tx)
		out.Remotes = append(out.Remotes, r)
	}
	rows.Close()
	return out, nil
}

// NicTotal sums external-interface traffic in [from, to) using hour rows,
// plus minute rows for the trailing partial hour; used for billing cycles.
func (s *Store) NicTotal(from, to int64) (rx, tx uint64, err error) {
	var r, t sql.NullInt64
	err = s.db.QueryRow(`SELECT SUM(rx), SUM(tx) FROM nic_hour WHERE ext=1 AND ts >= ? AND ts < ?`, floorTo(from, 3600), to).Scan(&r, &t)
	return uint64(r.Int64), uint64(t.Int64), err
}
