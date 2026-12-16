# Grafana Assistant replacement (Hamama Assistant)

A Grafana app plugin with the **official Grafana Assistant plugin ID** (`grafana-assistant-app`) that
implements the Assistant contract (side chat, `openAssistant()` props, context items, page context,
extension manifests, inline generation, exposed components, Dashboard Mutation API) with our own
model provider (any OpenAI-compatible API; we use OpenRouter). What's implemented, and what's Grafana
Cloud-only, is in [`docs/assistant-contract.md`](../../../docs/assistant-contract.md). Built only from
Grafana's AGPL code and the Apache-2.0 `@grafana/assistant` SDK.

- **Backend (`pkg/`, Go):** `chat/completions` streams from the provider with the server-side key,
  allowing only admin-configured models and efforts and adding organization rules; `config` tells the
  UI what's allowed; plus the SDK endpoints (usage limits, terms; Cloud-only ones answer 501).
  Tests: `go test ./pkg/...`.
- **Frontend (`src/`):**
  - `assistant/agent.ts`: the tool loop (thinking, tool calls, usage); `stream.ts`: SSE and chunk
    parsing; `backendClient.ts`: calls the backend
  - `assistant/clientTools.ts`: browser tools (navigation, opening dashboards, live dashboard edits,
    preview dashboards, functions from other plugins); `toolFilter.ts`: drops MCP tools for data
    sources this Grafana doesn't have
  - `assistant/prompt.ts`: system prompt (modes, rules, language, Hamama data); `context.ts`: page context
  - `sdk/`: the Assistant contract (context items, extension manifests, inline assistant, exposed
    components)
  - `state/chatStore.ts`: one chat state shared by the side chat and the full page; `storage.ts`:
    per-user history in localStorage
  - `components/chat/`: the UI; `components/AppConfig/`: admin settings; `sidebar/`: the docked side chat
- **Grafana tools** come from the patched Grafana LLM app's MCP server (`@grafana/llm`), limited to the
  signed-in user's permissions (see `../../patches/`).
- **Develop:** see [`grafana/dev/`](../../dev/README.md) for a local Grafana with real data. `npm run dev`
  (watch build), `npm run test:ci`, `npm run typecheck`, `npm run lint`. Use Node from `.nvmrc`.
- **Ship:** `.github/scripts/build-grafana-image.sh` builds it (frontend + `gpx_assistant_linux_amd64`)
  into the Grafana image. It's unsigned, so it's listed in `GF_PLUGINS_ALLOW_LOADING_UNSIGNED_PLUGINS`.

Scaffolded with `@grafana/create-plugin` 10.2.2. Don't edit `.config/`; it's managed by Grafana's
plugin tooling.
