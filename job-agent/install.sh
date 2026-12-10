#!/usr/bin/env bash
# One-shot installer: picks the best available supervisor.
set -e
cd "$(dirname "$0")"
DEST="${DEST:-/opt/job-agent}"
echo "Installing to $DEST"
sudo mkdir -p "$DEST"
sudo cp -r . "$DEST/"
sudo chown -R "$USER:$USER" "$DEST"
cd "$DEST"

if command -v systemctl >/dev/null 2>&1 && [ "$(ps -p 1 -o comm=)" = "systemd" ]; then
  echo "Using systemd"
  sudo cp job-agent.service /etc/systemd/system/job-agent.service
  sudo sed -i "s|/opt/job-agent|$DEST|g" /etc/systemd/system/job-agent.service
  sudo systemctl daemon-reload
  sudo systemctl enable --now job-agent
  sudo systemctl status job-agent --no-pager
elif command -v pm2 >/dev/null 2>&1; then
  echo "Using PM2"
  pm2 start ecosystem.config.js
  pm2 save
  pm2 startup | tail -1 | bash || true
else
  echo "No systemd/PM2. Falling back to run-forever.sh in background (screen/tmux recommended)."
  nohup ./run-forever.sh > agent.log 2>&1 &
  echo "Started PID $!  — use 'pkill -f live-agent.mjs' to stop"
fi
echo "Dashboard: http://localhost:8787"