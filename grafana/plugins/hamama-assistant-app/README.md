# Hamama Assistant (Grafana app plugin)

An AI chat inside Hamama's Grafana. It answers questions about dashboards and sensor data by calling
Grafana tools, and can edit dashboards after asking for confirmation.

- **Model and tools:** it has no backend of its own. Model calls go through the
  [Grafana LLM app](https://grafana.com/grafana/plugins/grafana-llm-app/) (configured for OpenRouter),
  and Grafana tools come from that plugin's MCP server over Grafana Live (`@grafana/llm`). The LLM app
  in our image is patched so tools only do what the signed-in user's Grafana permissions allow (see
  `../../patches/`).
- **Code:**
  - `src/assistant/agent.ts`: the tool loop (at most 15 rounds, tool results capped at 20k characters)
  - `stream.ts`: rebuilds streamed text and tool calls
  - `prompt.ts`: the instructions for Hamama's data (discover the SQL schema first, never guess names,
    ask before any change)
  - `storage.ts`: conversations kept per user in the browser's localStorage
  - `src/pages/ChatPage.tsx`: the UI
- **Develop:** `npm ci`, then `npm run dev` (watch build), `npm run test:ci`, `npm run typecheck`,
  `npm run lint`. Use Node from `.nvmrc`.
- **Ship:** `.github/scripts/build-grafana-image.sh` builds it into the Grafana image. It's unsigned, so
  it's listed in `GF_PLUGINS_ALLOW_LOADING_UNSIGNED_PLUGINS`.

Scaffolded with `@grafana/create-plugin` 10.2.2. Don't edit `.config/`; it's managed by Grafana's
plugin tooling.
