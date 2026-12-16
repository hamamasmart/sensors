# Assistant dev environment

Fast local loop for `grafana/plugins/grafana-assistant-app`, with no AWS deploys:

```sh
OPENROUTER_API_KEY=sk-or-... grafana/dev/up.sh       # Grafana 13.4 on http://127.0.0.1:3000 (admin / admin-dev)
cd grafana/plugins/grafana-assistant-app && npm run dev  # frontend rebuilds on save, reload the browser
grafana/dev/backend.sh                                  # after Go changes
node grafana/dev/shot.mjs /d/<uid> /tmp/s.png --ask "Summarize this dashboard"   # screenshot check
```

`up.sh` mounts the plugin's `dist/` into a stock Grafana 13.4 in development mode with the same plugin
settings as production. It also stages the patched LLM app and Infinity once into `.plugins/`.
