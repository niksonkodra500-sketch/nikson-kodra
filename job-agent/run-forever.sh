#!/usr/bin/env bash
# Auto-restart wrapper: keeps live-agent.mjs running forever.
# Usage: ./run-forever.sh [--port 8787] [--interval 10]
set -u
cd "$(dirname "$0")"
ARGS=("$@")
BACKOFF=2
MAX_BACKOFF=60
while true; do
  echo "[$(date -Is)] Starting live-agent.mjs ${ARGS[*]}"
  node live-agent.mjs "${ARGS[@]}"
  CODE=$?
  echo "[$(date -Is)] Process exited with code $CODE. Restarting in ${BACKOFF}s…"
  sleep "$BACKOFF"
  BACKOFF=$(( BACKOFF * 2 ))
  if [ "$BACKOFF" -gt "$MAX_BACKOFF" ]; then BACKOFF=$MAX_BACKOFF; fi
done