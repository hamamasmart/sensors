# Grafana

Dashboards and alerting over the sensor data. Grafana runs as a Lightsail container service
(`hamama-grafana`) declared in [`template.yaml`](../template.yaml) and deployed by the normal
[deploy workflow](../.github/workflows/deploy.yml) together with the server and the scraper.

URL: <https://hamama-grafana.vkavacmq6sv94.eu-north-1.cs.amazonlightsail.com/> (also the stack
output `GrafanaUrl`).

```
browser ──HTTPS──> Lightsail LB ──HTTP:3000──> grafana/grafana container
                                                 │  GF_DATABASE_*      → RDS `grafana` DB   (Grafana's own state)
                                                 └─ "Hamama Sensors"  → RDS `postgres` DB  (sensor data, read via `grafana` role)
```

## Where things live

| What | Where |
|---|---|
| Dashboards, folders, users, alert rules, contact points, playlists, public dashboards | `grafana` database on the RDS instance `hamama-smart`, owned by the `grafana_app` role |
| Sensor data the dashboards query | `postgres` database on the same RDS instance, read with the `grafana` role |
| Container config (env) | `GrafanaContainer` in `template.yaml` |
| Grafana version and plugins (pinned release URLs) | `GrafanaContainer` in `template.yaml` (`Image`, `GF_PLUGINS_PREINSTALL_SYNC`) |
| Assistant plugin source | <https://github.com/hamamasmart/grafana-assistant-byok> |
| LLM app fork (tools limited to the user's permissions) | <https://github.com/hamamasmart/grafana-llm-app> (branch `hamama/v1.3.0`) |
| Secrets | GitHub secrets `GRAFANA_DB_PASSWORD`, `GRAFANA_ADMIN_PASSWORD` |

The container keeps nothing on disk, so it can be redeployed or replaced at any time. Backups of
Grafana are the RDS automated backups/snapshots of `hamama-smart`.

Dashboards are edited in the Grafana UI as before; they are **not** provisioned from this repo.

## Common changes

- **Upgrade Grafana:** bump `Image` of `GrafanaContainer` in `template.yaml`, try it locally with the
  assistant repo's `dev/up.sh` first, then deploy. Grafana migrates its database schema on startup.
  Check the assistant's [`docs/contract.md`](https://github.com/hamamasmart/grafana-assistant-byok/blob/main/docs/contract.md)
  against the new version's `@grafana/assistant` SDK.
- **More CPU/RAM:** change `Power` (`micro` = 1 GB / 0.25 vCPU, $10/mo; `small` = 1 GB / 0.5 vCPU,
  $15/mo; `medium` = 2 GB / 1 vCPU, $40/mo).
- **Add a plugin:** append `id@version` (grafana.com) or `id@version@zip-url` to
  `GF_PLUGINS_PREINSTALL_SYNC` in `template.yaml`. Plugins are downloaded on every container start
  (Lightsail containers keep no disk), so pin exact versions.
- **Admin password:** `GRAFANA_ADMIN_PASSWORD` is only applied when Grafana starts on an empty
  database. To change it afterwards use the Grafana UI (or `grafana cli admin reset-admin-password`).

## AI assistant (our Grafana Assistant replacement + OpenRouter)

**[hamamasmart/grafana-assistant-byok](https://github.com/hamamasmart/grafana-assistant-byok)** is our own open-source plugin.
- **Drop-in replacement:** it uses the **official Grafana Assistant plugin ID** (`grafana-assistant-app`) and implements the contract Grafana and other plugins use to talk to the Assistant.
- **Our model provider:** it runs on OpenRouter. Grafana's own Assistant only works through Grafana Cloud and can't bring its own model.
- **So everything Grafana offers "the Assistant" works with ours:** the docked side chat, "Search with Grafana Assistant" in the search box, the dashboard landing prompt, inline AI text generation, and live dashboard editing.
- **Where things are documented:** features, the contract and the dev setup are in that repo. Its display name is **Hamama Assistant**.
- **Graft was tried first:** its tooling is built for Prometheus/Loki and couldn't use the Postgres SQL tools.

- **Where it appears:**
  - **Side chat on every page:** the ✦ button in the top bar.
  - **Full page:** sidebar → More apps → Hamama Assistant (`/a/grafana-assistant-app/chat`).
  - **Panel menu:** Extensions → **Ask Assistant**.
  - **Search box (Ctrl/Cmd+K):** "Search with Grafana Assistant" when nothing matches.
- **Settings:**
  - **Admins:** plugin page → Configuration, for the provider key, the **models users can pick**, the default model and **reasoning effort**, and **organization rules**.
  - **Organization rules:** a list; each rule can be turned off. The deploy seeds the Hamama-specific guidance (what the sensor data is, which data source, units), only when no rules are set. Edit it there afterwards.
  - **Everyone:** the chat's ⚙ view for **personal rules**, and the composer for model, mode, effort and **context size**. The context meter next to the send button shows what fills the context.
  - **Context sizes:** each model's context window is read from OpenRouter unless an admin sets it; admins also set the default context size per model.
- **Saving is left to you:** the assistant never saves dashboards. It edits them live (unsaved) and builds new ones on an unsaved new dashboard, and you save with Grafana's Save button, as when editing by hand. New alert rules open filled in, in Grafana's alert rule form, for you to review and save; it saves rules directly only when explicitly asked.
- **Long conversations** are summarized automatically near the context size (or with "Compact now" in the context meter); the chat keeps the full history.
- **Looking at dashboards:** with a model marked **Images** (the deploy marks DeepSeek V4.1 Flash), the assistant can screenshot the open dashboard, a panel, or the page in the user's browser, and look at it (`look_at_dashboard`). This doesn't need Grafana's image renderer. Screenshots aren't kept in chat history.
- **Grafana tools** come from the Grafana LLM app's MCP server. We run the **[hamamasmart/grafana-llm-app](https://github.com/hamamasmart/grafana-llm-app)** fork.
  - **Why the fork:** outside Grafana Cloud the official plugin runs every tool as its own service account, so any signed-in user (even a Viewer) would get that account's permissions.
  - **What it changes:** its `hamama/v1.3.0` branch is upstream `v1.3.0` plus a fix that limits tools to the **signed-in user's own Grafana permissions**, enabled with `mcp.enforceUserPermissions`.
  - **Upstream PR:** <https://github.com/grafana/grafana-llm-app/pull/1103>. Once that's released, switch `GF_PLUGINS_PREINSTALL_SYNC` to the official `grafana-llm-app@<version>`.
  - **Who edits show up as:** edits made through tools are recorded as the plugin's service account (`extsvc-grafana-llm-app`). Live dashboard edits are made in the user's browser as that user.
- **Plugin install:** stock `grafana/grafana:13.4.0` image. `GF_PLUGINS_PREINSTALL_SYNC` downloads Infinity (grafana.com) and the two plugins above, from their GitHub releases, on every start, before Grafana serves.
  - The GitHub releases are immutable (a published release's files can't be replaced).
  - Grafana doesn't verify checksums for URL installs, but each release has a `.sha256` file.
  - Only `GrafanaContainer`'s settings change on a plugin bump; the deploy no longer builds a Grafana image.
- **Unsigned plugins:** the two GitHub-release plugins aren't signed by Grafana Labs, so `GF_PLUGINS_ALLOW_LOADING_UNSIGNED_PLUGINS` allows exactly those two IDs.
- **No plugin installs from the UI:** `GF_PLUGINS_PLUGIN_ADMIN_ENABLED=false` and `GF_ANALYTICS_CHECK_FOR_PLUGIN_UPDATES=false`.
  - Without these, since ours shares the official ID, the catalog would offer to "update" it to Grafana's proprietary plugin.
  - The plugin page may still show grafana.com's description of the official plugin; that's cosmetic.
- **Managed service account:** `GF_AUTH_MANAGED_SERVICE_ACCOUNTS_ENABLED` plus the `externalServiceAccounts` feature toggle give the LLM app the account its tools use. Grafana keeps that account disabled until the plugin is enabled through its settings, which the deploy step does.
- **Deploy step** ([`configure-grafana-llm.sh`](../.github/scripts/configure-grafana-llm.sh)), after `sam deploy`:
  - points the LLM app at OpenRouter with the **same `OPENROUTER_API_KEY` as the server**, with the MCP tools on, and fails the deploy if OpenRouter rejects the key or a model;
  - sets our assistant's API key from the same secret;
  - fills in only what's missing: models (`deepseek/deepseek-v4.1-flash-1214`, which supports tool calling; its `:batch` variant doesn't), effort `low`, and the Hamama organization rules. **Admin edits are kept.**
  - `GRAFANA_LLM_BASE_MODEL` / `GRAFANA_LLM_LARGE_MODEL` (GitHub repo variables) override the LLM app's models and the assistant's first seeded model.
- **Data sent out:** prompts, and any query results the chat reads, go to OpenRouter and the chosen model. The sensor data source uses the read-only `grafana` Postgres role, so even SQL tools can't change readings.
- **Releasing a plugin change:**
  1. In the plugin repo, bump the version and push a tag. Its workflow publishes the zip.
  2. Update the URL and version in `GF_PLUGINS_PREINSTALL_SYNC`.
  3. Deploy.
- **Developing the assistant:** use the plugin repo's `dev/up.sh`, a local Grafana with the plugin mounted. No AWS deploys are needed.

## One-time database setup

Already done for the live stack (2026-12-16). Needed only when recreating the RDS instance. Run as
the RDS master user (`postgres`); PG16+ requires the master to be a member of the owner role:

```sql
CREATE ROLE grafana_app LOGIN PASSWORD '<GRAFANA_DB_PASSWORD>';
GRANT grafana_app TO postgres;
CREATE DATABASE grafana OWNER grafana_app;
REVOKE ALL ON DATABASE grafana FROM PUBLIC;
```

The "Hamama Sensors" data source uses the separate, read-only `grafana` role on the `postgres`
database; its password is stored in Grafana's database, not in this repo.

## History

Migrated on 2026-12-16 from Grafana Cloud (`hamama.grafana.net`). Cloud-only dashboards (Alert
Groups Insights, Incident Insights) and the Cloud "Metrics Usage" alert were not carried over.
