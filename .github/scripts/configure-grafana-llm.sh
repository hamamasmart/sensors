#!/usr/bin/env bash
# Configure Grafana's AI plugins after `sam deploy`:
#   - grafana-llm-app → OpenRouter (OpenAI-compatible API), using the same
#     OPENROUTER_API_KEY the server uses, with the Grafana MCP tools enabled
#     and limited to each user's own permissions (hamamasmart/grafana-llm-app
#     release, see template.yaml). Enabling the plugin through its settings is
#     also what activates its managed service account.
#   - grafana-assistant-app (our Grafana Assistant replacement,
#     https://github.com/hamamasmart/grafana-assistant-byok) → enabled, with the
#     same OpenRouter key. Its model list, default model/effort and organization
#     rules (what Hamama's data is; see hamama_rules below) are only seeded when
#     missing; after that admins manage them on the plugin's Configuration page
#     and deploys keep their edits.
# Plugin settings live in Grafana's database, so they can't be set from
# template.yaml; this script sets them through Grafana's HTTP API on every
# deploy. The LLM plugin's settings and both API keys are owned by the repo
# (UI edits to them are overwritten on the next deploy).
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
for p in grafana-llm-app grafana-assistant-app; do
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

# Our assistant: keep whatever admins set (models, defaults, org rules) and
# only fill in what's missing; the key always comes from the repo secret.
hamama_rules=$(cat <<'RULES'
Hamama runs agricultural and greenhouse research (soil, climate, irrigation, water quality, light and plant sensors, plus student experiments). Many dashboards and folders have Hebrew names.
Sensor data lives in PostgreSQL behind the Grafana data source "Hamama Sensors" (get its UID with list_datasources); its database user is read-only. Look up sensor IDs and categories in the database instead of guessing them.
Some dashboards read CSV from Google Sheets through the Infinity data source; inspect them with get_dashboard_panel_queries.
Users are in Israel (Asia/Jerusalem); use Celsius and metric units.
RULES
)
current=$(api GET /api/plugins/grafana-assistant-app/settings | jq -c '.jsonData // {}')
# Rules are a list (one rule per line of hamama_rules); a model that's missing
# the "accepts images" flag gets it when it's the seeded model (DeepSeek V4.1
# Flash takes images), which turns on the assistant's screenshot tool.
jq -n --argjson cur "${current}" --arg key "${OPENROUTER_API_KEY}" --arg model "${base_model}" --arg rules "${hamama_rules}" '{
  enabled: true, pinned: true,
  jsonData: (({
    providerUrl: "https://openrouter.ai/api/v1",
    models: [{ id: $model, label: "DeepSeek V4.1 Flash", reasoning: true, vision: true }],
    defaultModel: $model,
    defaultEffort: "low",
    orgRules: [$rules | split("\n") | to_entries[] | select(.value != "") | { id: "hamama-\(.key)", text: .value, enabled: true }]
  } + $cur)
  | .models |= map(if .id == $model and (has("vision") | not) then . + { vision: true } else . end)),
  secureJsonData: { apiKey: $key }
}' | api POST /api/plugins/grafana-assistant-app/settings body >/dev/null
echo "Assistant enabled: $(api GET /api/plugins/grafana-assistant-app/settings | jq -c '.jsonData | {models: [.models[] | {id, vision}], defaultModel, defaultEffort, orgRules: (.orgRules | if type == "array" then length else type end)}')"
assistant_health=$(api GET /api/plugins/grafana-assistant-app/health)
echo "Assistant health: $(echo "${assistant_health}" | jq -c '{status, message}')"
echo "${assistant_health}" | jq -e '.status == "OK"' >/dev/null \
  || { echo "::error::Assistant plugin is not configured" >&2; exit 1; }

# The LLM plugin's health check calls the provider with the configured key and
# each mapped model. Its top-level status is always OK; the real result is in
# details.llmProvider (ok + per-model ok/error). The plugin caches the first
# result in which any model works, including a model whose check timed out
# ("context canceled"), until its settings change; so on a failed model,
# re-save the settings (clears the cache) and check again.
check_llm() {
  api GET /api/plugins/grafana-llm-app/health | jq -c '(.details // .jsonDetails) | (if type == "string" then fromjson else . end) | .llmProvider
    | {configured, ok, error, models: (.models // {} | map_values({ok, error}))}'
}
for attempt in 1 2 3; do
  provider=$(check_llm)
  echo "LLM provider health (attempt ${attempt}): ${provider}"
  echo "${provider}" | jq -e '.configured and .ok and ([.models[].ok] | all)' >/dev/null && break
  [ "${attempt}" = 3 ] && { echo "::error::LLM plugin can't reach OpenRouter with the configured key/models" >&2; exit 1; }
  api GET /api/plugins/grafana-llm-app/settings | jq -c '{enabled, pinned, jsonData}' \
    | api POST /api/plugins/grafana-llm-app/settings body >/dev/null
  sleep 10
done
