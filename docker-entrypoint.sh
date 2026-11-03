#!/bin/sh
set -eu
# Railway mounts the persistent volume as root. Drop privileges before the app starts.
mkdir -p /app/data /app/logs
chown -R node:node /app/data /app/logs
chmod 700 /app/data /app/logs
if [ "${DESK_MAINTENANCE:-false}" = "true" ]; then
  echo 'Maintenance mode: dashboard and scanners are stopped.'
  exec su -s /bin/sh node -c 'exec sleep infinity'
fi
exec su -s /bin/sh node -c 'exec node dist/dashboard.js'
