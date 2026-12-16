# Grafana Assistant plugin contract (what our replacement implements)

Our assistant (`grafana/plugins/grafana-assistant-app`) uses the official plugin ID `grafana-assistant-app` so
that everything in Grafana and in other plugins that talks to "the Assistant" talks to ours instead: a drop-in
replacement that uses our own model provider (OpenRouter).

The contract below comes only from public sources: Grafana's open-source code (v13.4.0, AGPL) and the public
`@grafana/assistant` SDK (v0.1.36, Apache-2.0). No code, prompts or assets come from Grafana's proprietary plugin.
The plugin's display name stays "Hamama Assistant".

Status: ✅ implemented · 🟡 partial · ⛔ Grafana Cloud backend feature, not available.

## Identity and entry points

| Contract | Source | Implementation |
|---|---|---|
| Plugin ID `grafana-assistant-app`, preloaded app | SDK `plugin.ts`, core `appPluginIds.ts` | ✅ `plugin.json` |
| Sidebar **link and component titled `Grafana Assistant`** on `grafana/extension-sidebar/v0-alpha`. `isAssistantAvailable()` checks this exact title, which turns every Assistant button in Grafana on. | SDK `isAssistantAvailable` | ✅ (component title is an ID; our UI shows "Hamama Assistant") |
| Core permits this ID in the sidebar, compact toolbar and floating mode | core `ExtensionSidebarProvider`, `ExtensionToolbarItem`, `extensionSidebarLayout` | ✅ automatic, so the old allow-list patch is removed |
| Restricted APIs granted by default: `dashboardMutationAPI`, `composer`, `extensionSidebar` | core `conf/defaults.ini` | ✅ `useRestrictedGrafanaApis()` |
| Workspace and pages routes (`/a/grafana-assistant-app/workspace`, `/pages`, `/pages/new`, `/pages/templates`) | SDK, core `assistantWorkspaceRoute` | ✅ workspace = full-page chat; 🟡 pages open the same chat (no Pages hosting) |

## Opening the Assistant (`openAssistant` / `toggleAssistant` / `closeAssistant`)

Events `open-extension-sidebar` / `toggle-extension-sidebar` / `close-extension-sidebar` with
`{ pluginId, componentTitle: 'Grafana Assistant', props }`. Props:

| Prop | Meaning | Implementation |
|---|---|---|
| `initialRequestId` | dedupes repeated opens | ✅ |
| `initialPrompt` | prompt text | ✅ |
| `initialContext: ChatContextItem[]` | context items (below) | ✅ |
| `initialAutoSend` (default true) | send right away, or only fill the input | ✅ |
| `origin` | caller ID (analytics) | ✅ recorded on the message |
| `initialMode` | `assistant`, `investigation`, `dashboarding`, or an agent ID | ✅ modes change prompt, tools and effort |
| `chatId` | follow-up into an existing conversation | ✅ |
| `appendContext` | add context to the current conversation | ✅ |
| `initialAgentSkillInvocationName` | attach a skill by `/name`; never auto-sends | ✅ skills come from extension manifests |
| `extensionSidebarPresentation` (from core) | `docked` / `floating` | ✅ layout adapts; float/dock control via `extensionSidebar` API |

## Context

| Contract | Implementation |
|---|---|
| `ChatContextItem { node: TreeNode, occurrences }` built with `createAssistantContextItem(type, params)`. Types: `datasource`, `label_name`, `label_value`, `dashboard`, `dashboard_folder`, `structured`, `component`, `entity` (+ skills) | ✅ chips with title/icon; formatted for the model with the SDK's own context classes (we depend on `@grafana/assistant`) |
| Page context registry `window.__grafanaAssistantPageContextRegistry__` + `grafana-assistant:page-context-registry-changed` (and legacy update/remove/sync events), filled by `useProvidePageContext` | ✅ read for the current URL, shown as page context |
| Panel/table/notebook context builders in core (`buildAssistantPanelContext`, table cell/field, notebook panel) | ✅ arrive as context items |

## Things other plugins and core contribute

| Contract | Implementation |
|---|---|
| `grafana-assistant-app/callback/v0-alpha` (addFunction): namespaces of functions the Assistant can call | ✅ offered to the model as tools |
| `grafana-assistant-app/extension/v1` (addFunction → manifest `{ schemaVersion: 1, starters, chits, skills, artifactKinds, promptContributions }`) | ✅ starters → welcome suggestions; promptContributions → extra modes; skills → attachable skills. 🟡 chits and artifactKinds are ignored |
| `createTool(...)` tools passed by core/plugins (e.g. inline assistant `tools`) | ✅ run in the browser |

## Things the Assistant exposes

| Contract | Implementation |
|---|---|
| Inline generation: `window.__grafanaAssistantInlineFactory__(origin, config)` → `{ sendPrompt({ prompt, systemPrompt, tools, agentName, agentId, onStart, onDelta, onComplete, onError }), cancel() }`, plus `__grafanaAssistantInlineInitializer__`. Used by `useInlineAssistant`, `AITextArea`, `AITextInput` | ✅ registered at preload |
| Exposed component `grafana-assistant-app/standalone-prompt/v1` (dashboard landing prompt: `onSubmit(prompt, contextItems)`, `placeholder`, `mode`, `hideModeSelector`, `hostContextItems`, `onHostContextItemRemove`, `renderHostActions`, `focusRequest`) | ✅ |
| Exposed component `grafana-assistant-app/grot-topic/v1` | 🟡 says grots aren't available (Grafana Cloud only) |
| Assistant preview dashboards: user storage `grafana-assistant-app`, base64 key, loaded by core `loadAssistantPreviewDashboard` | ✅ preview before saving |
| Dashboard Mutation API calls from `callerPluginId === 'grafana-assistant-app'` (core records them as assistant edits, `withAssistantWrite`) | ✅ live editing of the open dashboard; commands become tools from `getAvailableCommands()` + `getPayloadSchema()` |

## Settings our replacement adds

| Setting | Where | Who |
|---|---|---|
| Provider URL + API key (any OpenAI-compatible API; key stored encrypted, never sent to browsers) | plugin Configuration page | admins |
| Models users can pick (ID, label, supports reasoning), default model, default reasoning effort | plugin Configuration page | admins |
| Organization rules (added to every conversation) | Configuration page, or the chat's settings view | admins |
| Personal rules | chat's settings view (Grafana user storage) | each user |
| Model, mode and reasoning effort (off / low / medium / high) per conversation | composer | each user |

## Backend resource API (`/api/plugins/grafana-assistant-app/resources/...`)

| Endpoint | Used by | Implementation |
|---|---|---|
| `api/v1/usage/limits/prompt` | SDK `checkLimits` (core) | ✅ no limits (BYOK) |
| `api/v1/settings/terms` | SDK terms | ✅ accepted |
| `api/events/chats/{chatId}` | SDK chat events | 🟡 accepted, not stored |
| `api/v2/investigations`, `api/v1/durable-agents`, grots, lens | investigations, durable agents | ⛔ Cloud backend; answer `501` so callers degrade |
| *(ours)* `chat/completions` (stream), `config` | our UI, inline assistant | ✅ OpenRouter proxy with admin-allowed models, reasoning effort, org rules |

## Not replaceable (Grafana Cloud backend features)

Investigations backend, Watchers, Automations, Managed Sandboxes, Assistant Search, Knowledge Graph memory, Pages
hosting, durable agents. Their UI entry points answer clearly that they aren't available in this deployment.
