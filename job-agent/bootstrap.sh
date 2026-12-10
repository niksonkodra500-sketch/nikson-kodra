#!/usr/bin/env bash
# One-shot bootstrap for a fresh Ubuntu VM (Oracle Always Free, etc.)
# Usage: sudo bash bootstrap.sh <duckdns-subdomain> <duckdns-token>
# Example: sudo bash bootstrap.sh myjobagent 12345678-aaaa-bbbb-cccc-1234567890ab
set -euo pipefail

SUBDOMAIN="${1:?usage: bootstrap.sh <duckdns-subdomain> <duckdns-token>}"
TOKEN="${2:?usage: bootstrap.sh <duckdns-subdomain> <duckdns-token>}"
DOMAIN="${SUBDOMAIN}.duckdns.org"
APP_DIR="/opt/job-agent"
REPO="${REPO:-https://github.com/niksonkodra500-sketch/NikG6.git}"

echo "==> Updating system"
apt-get update -y
apt-get install -y curl wget git nodejs npm caddy ufw

echo "==> Firewall"
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

echo "==> Cloning app"
rm -rf "$APP_DIR"
git clone "$REPO" "$APP_DIR" 2>/dev/null || { echo "Repo clone failed; copy files manually to $APP_DIR"; exit 1; }
cd "$APP_DIR"
npm install --omit=dev 2>/dev/null || true

echo "==> Installing agent as systemd service"
cp job-agent.service /etc/systemd/system/job-agent.service
sed -i "s|/opt/job-agent|$APP_DIR|g" /etc/systemd/system/job-agent.service
systemctl daemon-reload
systemctl enable --now job-agent

echo "==> DuckDNS update (cron every 5 min)"
mkdir -p /opt/duckdns
cat > /opt/duckdns/duck.sh <<EOF
#!/bin/bash
echo url="https://www.duckdns.org/update?domains=${SUBDOMAIN}&token=${TOKEN}&ip=" | curl -k -o /opt/duckdns/duck.log -K -
EOF
chmod +x /opt/duckdns/duck.sh
/opt/duckdns/duck.sh
(crontab -l 2>/dev/null; echo "*/5 * * * * /opt/duckdns/duck.sh >/dev/null 2>&1") | crontab -

echo "==> Caddy reverse proxy + auto-HTTPS"
cat > /etc/caddy/Caddyfile <<EOF
${DOMAIN} {
    reverse_proxy localhost:8787
}
EOF
systemctl restart caddy
systemctl enable caddy

echo
echo "============================================================"
echo " DONE. Your forever public URL:"
echo "   https://${DOMAIN}"
echo "============================================================"
echo "Check status: systemctl status job-agent caddy"
echo "Logs:        journalctl -u job-agent -f"