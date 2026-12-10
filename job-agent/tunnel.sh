#!/usr/bin/env bash
# Starts the agent + a public tunnel, prints the public URL.
# Usage: ./tunnel.sh [cloudflared|localtunnel]
set -u
cd "$(dirname "$0")"
MODE="${1:-localtunnel}"

# ensure agent running
if ! curl -s http://localhost:8787/api/status >/dev/null 2>&1; then
  echo "Starting agent…"
  nohup node live-agent.mjs >/tmp/agent.log 2>&1 &
  sleep 2
fi

case "$MODE" in
  cloudflared)
    echo "Starting Cloudflare quick tunnel (no account)…"
    cloudflared tunnel --url http://localhost:8787 2>&1 | tee /tmp/cf.log | grep -oE "https://[a-z0-9-]+\.trycloudflare.com" | head -1
    ;;
  localtunnel)
    echo "Starting localtunnel (no account)…"
    lt --port 8787 2>&1 | tee /tmp/lt.log | grep -oE "https://[a-z0-9-]+\.loca.lt" | head -1
    ;;
  *)
    echo "Unknown mode: $MODE (use cloudflared or localtunnel)"; exit 1 ;;
esac