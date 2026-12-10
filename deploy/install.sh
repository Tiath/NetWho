#!/bin/sh
# Install netwho on a Linux VPS: ./install.sh [path-to-binary]
set -e
[ "$(id -u)" = 0 ] || { echo "run as root"; exit 1; }
BIN=${1:-}
if [ -z "$BIN" ]; then
  case "$(uname -m)" in
    x86_64) BIN=./netwho-linux-amd64 ;;
    aarch64|arm64) BIN=./netwho-linux-arm64 ;;
    *) echo "unsupported arch $(uname -m)"; exit 1 ;;
  esac
fi
install -m 0755 "$BIN" /usr/local/bin/netwho
install -m 0644 "$(dirname "$0")/netwho.service" /etc/systemd/system/netwho.service
if [ ! -f /etc/default/netwho ]; then
  cat > /etc/default/netwho <<'CFG'
# Extra flags for netwho (see: netwho -h)
# Default: listen on localhost only, open via SSH tunnel:  ssh -L 8090:127.0.0.1:8090 your-vps
# To expose publicly, set e.g. -listen 0.0.0.0:8090 (HTTPS reverse proxy recommended)
# Login: user admin; password generated into /var/lib/netwho/password unless you pass -password
NETWHO_ARGS="-listen 127.0.0.1:8090"
# Optional examples:
#   -user me -password 'long-secret'                 fixed login (or env NETWHO_USER / NETWHO_PASSWORD)
#   -no-auth                                         turn login off (only behind an authenticating proxy)
#   -quota-gb 1000 -quota-mode sum -reset-day 1     monthly allowance from your provider
#   -rules udp/51820=wireguard,tcp/8443=my-api      name traffic on ports with no owning process
#   -iface eth0                                      override the external interface
CFG
fi
command -v nft >/dev/null 2>&1 || echo "note: nft not found; install nftables if this host has no firewall/Docker (conntrack must be active)"
systemctl daemon-reload
systemctl enable --now netwho
sleep 2
systemctl --no-pager status netwho | head -5
echo "done. edit /etc/default/netwho then: systemctl restart netwho"
echo "login: user admin (unless -user is set); password: cat /var/lib/netwho/password (unless -password / -no-auth is set)"
