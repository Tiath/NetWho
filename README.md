<div align="center">

# netwho

**Who's using my VPS bandwidth?**  
A lightweight, single-binary per-service traffic telemetry panel for Linux VPS.

[![Release](https://img.shields.io/github/v/release/Tiath/netwho?style=flat-square&color=84a4b8)](https://github.com/Tiath/netwho/releases)
[![Go Version](https://img.shields.io/github/go-mod/go-version/Tiath/netwho?style=flat-square&color=8faa96)](go.mod)
[![Platform](https://img.shields.io/badge/platform-Linux%20amd64%20%7C%20arm64-8b8780?style=flat-square)](https://github.com/Tiath/netwho/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-b295a8?style=flat-square)](LICENSE)

**English** · [简体中文](README.zh-CN.md)

</div>

---

**netwho** is a self-contained Go binary (pure Go, zero cgo, embedded web UI) that runs on your Linux VPS and answers one question clearly: **which service used how much inbound and outbound bandwidth, and when?**

## Features

- **Per-Service Attribution** — Automatically attributes traffic to **systemd units** (`nginx`, `xray`, …), **Docker containers** (resolved by container name, even across short-lived `--rm` IP reuse), **standalone processes**, **kernel sockets** (e.g. WireGuard), and **forwarded traffic** (NAT / VPN clients / iptables port relay).
- **Deep Service & Multi-Dimension Drill-Down** — Switch seamlessly across **Top Services**, **Global Remote IPs**, and **Global Ports** views; inspect per-service historical & 10-minute live throughput curves, live active connection counts, async reverse DNS (PTR) hostnames, and `/24` · `/48` subnet aggregation.
- **NIC Total & Conntrack Reconciliation** — Cross-checks attributed per-service bytes against measured external NIC counters (`/proc/net/dev`), surfacing the exact *Unattributed* delta alongside live kernel `conntrack` table capacity watermarks (`tracked_flows / nf_conntrack_max`).
- **Billing Cycle, Quota & Online Settings** — Track monthly allowance (`sum`, `out`, `in`, or `max` in `GB` or `GiB`), cycle time-elapsed cursor, remaining daily allowance, period-over-period KPI deltas, and edit quota / inbound port naming rules live in the Web UI without restarting.
- **Zero-Dependency Modern Web UI** — Hand-crafted SVG charts with drag-to-brush zoom & bar click drill-down, live per-service rate tooltips, `GB/GiB` & `Mbps/MB/s` unit toggles, **EN / 中文** tab switch, Light & Dark themes (Champagne Slate × Morandi palette), and keyboard navigation (`1–6` range, `R` refresh, `/` search, `↑/↓` drawer patrol, `Esc` close).
- **Secure by Default** — Built-in login screen with `HttpOnly` session cookies, auto-generated password when unspecified, HTTP Basic Auth for scripts, per-IP and global brute-force lockouts, plus loopback Host validation when `-no-auth` is enabled.
- **Persistent SQLite Storage** — WAL-mode SQLite database with configurable retention (default: 7 days per-minute detail, **forever** for hourly totals & ports, 90 days for remote IPs).

## Quick Start

### Option 1: Install from GitHub Releases (Recommended)

Download the prebuilt tarball for your architecture (`amd64` or `arm64`) from [Releases](https://github.com/Tiath/netwho/releases), verify the checksum, and run the installer as `root`:

```bash
# Replace v0.3.0 and amd64 (or arm64) as needed
VERSION=v0.3.0
ARCH=amd64

curl -LO "https://github.com/Tiath/netwho/releases/download/${VERSION}/netwho-${VERSION}-linux-${ARCH}.tar.gz"
tar -xzf "netwho-${VERSION}-linux-${ARCH}.tar.gz"
cd "netwho-${VERSION}-linux-${ARCH}"
sudo ./install.sh
```

The installer installs `/usr/local/bin/netwho`, creates `/etc/default/netwho`, and enables the `netwho.service` systemd unit.

### Option 2: Build from Source

```bash
make linux   # Builds static dist/netwho-linux-amd64 and dist/netwho-linux-arm64 (CGO_ENABLED=0)
scp dist/netwho-linux-amd64 deploy/* root@your-vps:/root/netwho/
ssh root@your-vps 'cd /root/netwho && ./install.sh'
```

### Try Locally (Demo Mode — Any OS)

You can preview the full UI on macOS, Linux, or Windows without root or Linux conntrack:

```bash
make demo    # Generates 30 days of simulated traffic and listens on http://127.0.0.1:8090
```

Demo mode prints the generated login password directly in the startup log.

### Accessing the Panel

By default, `netwho` listens only on `127.0.0.1:8090`. Forward it securely over SSH:

```bash
ssh -L 8090:127.0.0.1:8090 root@your-vps
# Then open http://127.0.0.1:8090 in your browser
```

To expose the panel externally, edit `/etc/default/netwho` (e.g. `-listen 0.0.0.0:8090`) and restart with `systemctl restart netwho`. Placing it behind an HTTPS reverse proxy is strongly recommended.

## Authentication & Security

Authentication is enabled by default using a web login form backed by in-memory `HttpOnly` session cookies (default TTL: 7 days):

- **Username**: Defaults to `admin` (override via `-user` or `NETWHO_USER`).
- **Password**: Set via `-password` or `NETWHO_PASSWORD`. If omitted, `netwho` **automatically generates a random password** and writes it to `/var/lib/netwho/password` (`0600`) without printing it to logs. Read it with `cat /var/lib/netwho/password`; delete the file and restart to rotate it.
- **Brute-Force Protection**:
  - **Per-IP lockout**: 10 failed attempts within 15 minutes (login form and HTTP Basic Auth combined) locks out the client IP (IPv6 grouped by `/64`) for 5 minutes. Behind a loopback reverse proxy, the last hop appended to `X-Forwarded-For` is used to distinguish clients.
  - **Global cap**: 30 failed attempts per minute across all sources temporarily pauses password verification for the remainder of that minute without affecting already logged-in sessions, mitigating IP rotation or spoofed headers.
- **Sessions**: Stored in memory; restarting `netwho` invalidates all active sessions.
- **Script / API Access**: Scripts can authenticate directly with HTTP Basic Auth:
  ```bash
  curl -u admin:<password> http://127.0.0.1:8090/api/summary
  ```
- **HTTPS Reverse Proxy**: Pass `X-Forwarded-Proto: https` so session cookies are issued with the `Secure` attribute.

> **Disabling login (`-no-auth`)**  
> Intended only behind an authenticating reverse proxy (e.g. Cloudflare Access, nginx with Basic Auth). When `-no-auth` is paired with a loopback listener, `netwho` still enforces a `Host` header check (`localhost`, `127.0.0.1`, or `[::1]`) to prevent DNS rebinding — configure your reverse proxy to rewrite `Host` to the upstream address (`proxy_set_header Host $proxy_host;` in nginx, or `header_up Host {upstream_hostport}` in Caddy), otherwise requests return `403`. When listening on a non-loopback address with `-no-auth`, anyone who can reach the port can view the panel (a startup warning is logged).

## Configuration

Pass flags via CLI or set `NETWHO_ARGS` in `/etc/default/netwho` (then run `systemctl restart netwho`):

| Flag / Env | Default | Description |
|---|---|---|
| `-listen` | `127.0.0.1:8090` | HTTP listen address |
| `-data` | `/var/lib/netwho` | Data directory storing `netwho.db` and generated `password` (`./data-demo` in `-demo`) |
| `-user` / `NETWHO_USER` | `admin` | Panel login username |
| `-password` / `NETWHO_PASSWORD` | *(empty)* | Login password; auto-generated into `<data>/password` if unset |
| `-no-auth` | `false` | Disable login authentication (see [Authentication & Security](#authentication--security)) |
| `-session-ttl` | `168h` | Login session lifetime |
| `-interval` | `3s` | Telemetry polling interval |
| `-iface` | *(auto)* | Comma-separated external interfaces counted toward totals (defaults to default-route NICs) |
| `-rules` | *(empty)* | Name inbound traffic on local ports, e.g. `udp/51820=wireguard,tcp/8443=api` |
| `-quota-gb` | `0` | Monthly bandwidth allowance in GB (`0` disables quota bar) |
| `-quota-mode` | `sum` | Billing calculation mode: `sum` (in+out), `out`, `in`, or `max` |
| `-reset-day` | `1` | Billing cycle reset day of month (`1`–`28`) |
| `-retention-minute` | `168h` | Retention for per-minute detail (`0` = forever) |
| `-retention-hour` | `0` | Retention for hourly summaries & ports (`0` = forever) |
| `-retention-remote` | `2160h` | Retention for per-remote-IP detail (`0` = forever) |
| `-top-ports` / `-top-remotes` | `30` / `50` | Top ports / remote IPs kept per service per hour (rest folded into *Other*). Hard per-hour ingest caps of `max(20×N, 1000)` ports and `max(20×N, 2000)` remotes protect memory and disk against port scans or spoofed floods |
| `-ensure-conntrack` | `true` | Automatically load `nf_conntrack`, enable `nf_conntrack_acct`, and install a passive accept-only nftables table (`inet netwho`) removed cleanly on exit |
| `-docker-sock` | `/var/run/docker.sock` | Docker Engine API Unix socket path |
| `-demo` | `false` | Run with simulated traffic (works on any OS) |
| `-version` | `false` | Print version and exit |

## How It Works

| Metric | Source | Mechanism |
|---|---|---|
| Per-connection bytes | Kernel conntrack (`nf_conntrack_acct`) | Low-overhead kernel accounting. Periodic dumps capture active flow deltas; netlink `DESTROY` events capture final bytes so short-lived flows are never lost. |
| Flow → Service | `/proc/net/{tcp,udp}*` → inode → `/proc/<pid>/fd` → `/proc/<pid>/cgroup` | Cgroup paths identify systemd units (`*.service`) and Docker container IDs. Resolved immediately on conntrack `NEW` events while the socket is still alive. |
| Docker containers | Docker Engine API + `/events` stream | Maps container IP / ID to container names, cleanly disambiguating reused IPs after ephemeral container exits. |
| External NIC totals | `/proc/net/dev` | Default-route interfaces are summed as external traffic; internal bridges/tunnels (`docker0`, `wg0`) are shown for reference only. |

**Direction & Forwarding**: Using conntrack's original and reply tuples, `netwho` distinguishes inbound services, outbound host processes, container DNAT, iptables port relays (counted in both directions as bytes traverse the NIC twice), and NAT/VPN forwarding. Loopback and host↔container internal traffic are excluded from external totals.

### Verified Accuracy (Linux 6.8, conntrack + Docker)

| Scenario | Actual Transfer | Attributed by `netwho` |
|---|---|---|
| Shell `curl` download | 50 MB | `curl` (Process) 50.59 MB |
| `systemd-run --unit=bwtest-dl curl …` | 30 MB | `bwtest-dl` (systemd) 30.38 MB |
| `curl` upload | 16.46 MB | `curl` Outbound 16.62 MB |
| 3 sequential `docker run --rm` containers reusing the same IP | 10 / 20 / 30 MB | `dl-rm1` / `dl-rm2` / `dl-rm3`: 10.13 / 20.22 / 30.32 MB |
| External client fetching from a systemd service | 40 MB | `bwtest-web` Outbound 40.06 MB (`tcp/8000` in) |
| External client fetching from Docker `-p 8081:8080` | 25 MB | `bw-httpd` (Docker) Outbound 25.05 MB (`tcp/8081` in) |
| iptables DNAT port relay | 15 MB | `Port Relay tcp/9000 → …` In 15.04 MB / Out 15.04 MB |

Attributed service totals typically match **96–100%** of external NIC counters; the remaining 2–5% represents Ethernet L2 headers, ARP, and untracked packets since conntrack counts at the IP layer.

## Storage

- **Database**: `/var/lib/netwho/netwho.db` (SQLite in WAL mode). Back up directly or via `sqlite3 netwho.db ".backup backup.db"`.
- **Schema**: `svc_min` / `svc_hour` (per-service traffic), `nic_min` / `nic_hour` (interface counters), `port_hour` (service × port × direction), and `remote_hour` (service × remote IP, compacted hourly to Top N + `(Other)`).
- **Write Pattern**: Aggregated in memory per minute, flushed incrementally every 10 seconds, and flushed cleanly before shutdown.
- **Footprint**: Typically tens of MB per year; systemd unit sets `Nice=10` and `MemoryMax=256M`.

## Known Limitations

- Requires **Linux** and **root** (`CAP_NET_ADMIN` + `/proc/<pid>/fd` visibility). Works on KVM / dedicated-kernel VPS; OpenVZ/LXC containers typically do not expose kernel conntrack.
- Traffic matched by `NOTRACK` bypasses conntrack and appears under *Unattributed*.
- Traffic occurring while `netwho` is stopped is not attributed (restarts baseline from current counters; brief restarts under 2 minutes retain NIC totals via saved state).
- Port and remote IP breakdowns are stored at hourly granularity, so sub-hour time selections include data from the start of the current hour.
- Long-lived connections established *before* `nf_conntrack_acct` was enabled lack byte counters until they reconnect (e.g. existing WireGuard handshakes or SSH sessions); their bytes appear under *Unattributed* until re-established.
- Unserved inbound probes/scans are grouped under `Unidentified (Inbound)` with exact target ports visible in the service drill-down.
- Not yet validated in production for: IPv6-only setups, legacy cgroup v1 hosts, `--network host` containers, userland `docker-proxy` forwarding, and all kernel WireGuard variants (use `-rules udp/51820=wireguard` as a fallback if needed).

## Development & Release

```bash
go test ./...     # Run unit tests
make vet          # Run go vet for host and GOOS=linux
make build        # Build local binary into dist/netwho
make linux        # Cross-compile static linux-amd64 & linux-arm64 binaries
```

Pushing a version tag (`git tag v0.3.0 && git push origin v0.3.0`) triggers the [release workflow](.github/workflows/release.yml) to run `go vet` / `go test`, cross-compile static Linux binaries, generate `SHA256SUMS`, and publish a GitHub Release automatically.

## License

This project is licensed under the [MIT License](LICENSE).  
Copyright © 2026 Tiath.
