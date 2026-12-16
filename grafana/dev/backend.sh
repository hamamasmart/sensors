#!/usr/bin/env bash
# Rebuild the assistant's Go backend and restart the dev Grafana to load it.
set -euo pipefail
root=$(git rev-parse --show-toplevel)
(cd "$root/grafana/plugins/grafana-assistant-app" && CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -o dist/gpx_assistant_linux_amd64 ./pkg)
docker restart grafana-assistant-dev >/dev/null
for _ in $(seq 1 60); do curl -sf http://127.0.0.1:3000/api/health >/dev/null && break; sleep 1; done
echo "backend reloaded"
