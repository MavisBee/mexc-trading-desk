#!/data/data/com.termux/files/usr/bin/bash
# Template: requires a tested checkout and util-linux in Termux.
set -eu
cd "$HOME/mexc-trading-desk"
umask 077
mkdir -p data logs
exec 9>data/phone-supervisor.lock
flock -n 9 || exit 0
node -e 'if(Number(process.versions.node.split(".")[0])<24)process.exit(1); const {DatabaseSync}=require("node:sqlite"); new DatabaseSync(":memory:").close();'
test -f dist/dashboard.js
termux-wake-lock
trap 'termux-wake-unlock' EXIT
export DESK_AUTOSTART=true
export BOT_DRY_RUN=true
while true; do
  # Bounded startup output. Durable market history lives in SQLite.
  if [ -f logs/phone-service.log ] && [ "$(wc -c < logs/phone-service.log)" -gt 1048576 ]; then
    mv logs/phone-service.log logs/phone-service.previous.log
  fi
  node dist/dashboard.js >>logs/phone-service.log 2>&1 || true
  sleep 30
done
