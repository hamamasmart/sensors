#!/usr/bin/env bash
# Configure Grafana's AI plugins after `sam deploy`:
#   - grafana-llm-app → OpenRouter (OpenAI-compatible API), using the same
#     OPENROUTER_API_KEY the server uses, with the Grafana MCP tools enabled
#     and limited to each user's own permissions (patched plugin, see
#     build-grafana-image.sh). Enabling the plugin through its settings is also
#     what activates its managed service account.
#   - hamama-assistant-app (our AI assistant, grafana/plugins/) → enabled.
# Plugin settings live in Grafana's database, so they can't be set from
# template.yaml; this script sets them through Grafana's HTTP API on every
# deploy, so the repo is the source of truth (UI edits to these two plugins'
# settings are overwritten on the next deploy).
#
# Env: AWS_REGION, GRAFANA_ADMIN_PASSWORD, OPENROUTER_API_KEY
#      GRAFANA_LLM_BASE_MODEL / GRAFANA_LLM_LARGE_MODEL (optional, OpenRouter model IDs;
#      set as GitHub repo variables to override the defaults below).
set -euo pipefail

base_model="${GRAFANA_LLM_BASE_MODEL:-deepseek/deepseek-v4.1-flash-1214}"
large_model="${GRAFANA_LLM_LARGE_MODEL:-deepseek/deepseek-v4.1-flash-1214}"

grafana_url=$(aws cloudformation describe-stacks --stack-name hamama --region "${AWS_REGION}" \
  --query "Stacks[0].Outputs[?OutputKey=='GrafanaUrl'].OutputValue" --output text)
grafana_url="${grafana_url%/}"
echo "Grafana: ${grafana_url}"

api() {
  # $1 method, $2 path, body (if any) on stdin. Fails on HTTP errors.
  curl -fsS --retry 3 -u "admin:${GRAFANA_ADMIN_PASSWORD}" -X "$1" \
    -H 'Content-Type: application/json' "${grafana_url}$2" ${3:+--data-binary @-}
}

# A fresh Lightsail deployment can take a few minutes to become reachable, and
# Grafana installs plugins before it starts serving.
for i in $(seq 1 40); do
  curl -fsS "${grafana_url}/api/health" >/dev/null 2>&1 && break
  [ "$i" = 40 ] && { echo "::error::Grafana not healthy after 10 minutes" >&2; exit 1; }
  sleep 15
done
for p in grafana-llm-app hamama-assistant-app; do
  api GET "/api/plugins/${p}/settings" >/dev/null \
    || { echo "::error::Plugin ${p} is not installed (check GF_PLUGINS_PREINSTALL_SYNC)" >&2; exit 1; }
done

jq -n --arg key "${OPENROUTER_API_KEY}" --arg base "${base_model}" --arg large "${large_model}" '{
  enabled: true, pinned: true,
  jsonData: {
    provider: "custom",
    openAI: { url: "https://openrouter.ai/api" },
    models: { default: "base", mapping: { base: $base, large: $large } },
    mcp: { disabled: false, enforceUserPermissions: true }
  },
  secureJsonData: { openAIKey: $key }
}' | api POST /api/plugins/grafana-llm-app/settings body >/dev/null
echo "LLM plugin → OpenRouter (base=${base_model}, large=${large_model})"

# Enable our assistant app so it shows up in the navigation.
echo '{"enabled": true, "pinned": true}' | api POST /api/plugins/hamama-assistant-app/settings body >/dev/null
echo "Hamama Assistant enabled"

# The LLM plugin's health check calls the provider with the configured key and
# each mapped model. Its top-level status is always OK; the real result is in
# details.llmProvider (ok + per-model ok/error).
health=$(api GET /api/plugins/grafana-llm-app/health)
provider=$(echo "${health}" | jq -c '(.details // .jsonDetails) | (if type == "string" then fromjson else . end) | .llmProvider
  | {configured, ok, error, models: (.models // {} | map_values({ok, error}))}')
echo "LLM provider health: ${provider}"
echo "${provider}" | jq -e '.configured and .ok and ([.models[].ok] | all)' >/dev/null \
  || { echo "::error::LLM plugin can't reach OpenRouter with the configured key/models" >&2; exit 1; }
