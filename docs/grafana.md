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
| Image (Grafana version, plugins, LLM plugin patch) | `grafana/`, `.github/scripts/build-grafana-image.sh` |
| Secrets | GitHub secrets `GRAFANA_DB_PASSWORD`, `GRAFANA_ADMIN_PASSWORD` |

The container keeps nothing on disk, so it can be redeployed or replaced at any time. Backups of
Grafana are the RDS automated backups/snapshots of `hamama-smart`.

Dashboards are edited in the Grafana UI as before; they are **not** provisioned from this repo.

## Common changes

- **Upgrade Grafana:** bump `GRAFANA_IMAGE` in `.github/scripts/build-grafana-image.sh` (and in
  `grafana/dev/up.sh`), try it locally (below), then deploy. Grafana migrates its database schema on
  startup. Check [`assistant-contract.md`](assistant-contract.md) against the new version's
  `@grafana/assistant` SDK.
- **More CPU/RAM:** change `Power` (`micro` = 1 GB / 0.25 vCPU, $10/mo; `small` = 1 GB / 0.5 vCPU,
  $15/mo; `medium` = 2 GB / 1 vCPU, $40/mo).
- **Add a plugin:** add it to `build-grafana-image.sh`, pinned by version and SHA-256.
- **Admin password:** `GRAFANA_ADMIN_PASSWORD` is only applied when Grafana starts on an empty
  database. To change it afterwards use the Grafana UI (or `grafana cli admin reset-admin-password`).

## AI assistant (our Grafana Assistant replacement + OpenRouter)

[`grafana/plugins/grafana-assistant-app`](../grafana/plugins/grafana-assistant-app/README.md) is our own
plugin that **uses the official Grafana Assistant plugin ID** (`grafana-assistant-app`) and implements
the contract Grafana and other plugins use to talk to the Assistant, with our own model provider
(OpenRouter). Grafana's own Assistant can't be used here: it only works through Grafana Cloud and has
no bring-your-own-model option. Everything Grafana offers "the Assistant" therefore works with ours: the
docked side chat, "Search with Grafana Assistant" in the search box, the dashboard landing prompt,
inline AI text generation, and live dashboard editing. The full list, with what's implemented and
what's Cloud-only, is in [`assistant-contract.md`](assistant-contract.md). It's built only from public
sources (Grafana's AGPL code and the Apache-2.0 `@grafana/assistant` SDK); no code, prompts or assets
come from Grafana's proprietary plugin. Its display name is **Hamama Assistant**. (We tried Graft
first, but its tooling is built for Prometheus/Loki and couldn't use the Postgres SQL tools.)

- **Where it appears:**
  - **Side chat on every page:** the ✦ button in the top bar docks it next to the current page (resize,
    float, or move it to the left). It knows the dashboard or panel you're on.
  - **Full page:** sidebar → More apps → Hamama Assistant (`/a/grafana-assistant-app/chat`).
  - **Panel menu:** Extensions → **Ask Assistant**.
  - **Search box (Ctrl/Cmd+K):** "Search with Grafana Assistant" when nothing matches.
- **What it can do:** search dashboards, explore and query the Postgres sensor data with SQL, read
  alerts, build dashboards (and open them when done), and edit the open dashboard live through
  Grafana's Dashboard Mutation API without saving. It asks first only before changes that are hard to
  undo. It replies in the language of your last message.
- **Settings:**
  - **Admins:** plugin page → Configuration: provider URL and API key (stored encrypted, never sent to
    browsers), the **models users can pick**, the default model and **reasoning effort**, and
    **organization rules** added to every conversation.
  - **Everyone:** the chat's ⚙ view for **personal rules** (stored in Grafana per user); the composer
    for model, mode and reasoning effort (off / low / medium / high) per conversation.
- **Backend:** a small Go backend proxies model calls to the provider, so the key stays on the server
  and only admin-allowed models and efforts can be used. It also answers the Assistant SDK's endpoints
  (usage limits, terms); Grafana Cloud-only endpoints (investigations, durable agents) answer `501`.
- **Grafana tools** come from the [Grafana LLM plugin](https://grafana.com/grafana/plugins/grafana-llm-app/)'s
  MCP server, filtered to the data sources and apps this Grafana actually has.
- **The LLM plugin is patched.** Outside Grafana Cloud, its MCP tools call Grafana with the plugin's
  own managed service account, so without the patch every signed-in user (even a Viewer) would get
  that account's permissions: creating data sources, writing alert rules, and so on.
  [`grafana/patches/grafana-llm-app-user-permissions.patch`](../grafana/patches/grafana-llm-app-user-permissions.patch)
  limits the tools to the **signed-in user's own Grafana permissions**: Viewers only get read tools,
  and Editors can't touch data sources. The build applies it to upstream `v1.3.0` and rebuilds the
  backend. Upstream PR: <https://github.com/grafana/grafana-llm-app/pull/1103>. Once that's
  released, drop the patch and use the official build. Edits made through tools are recorded as the
  plugin's service account (`extsvc-grafana-llm-app`); live dashboard edits are made in the user's
  browser as that user.
- **Image:** the container runs a custom image ([`grafana/Dockerfile`](../grafana/Dockerfile)) with
  Infinity, the patched LLM plugin and our assistant baked in, built by
  [`build-grafana-image.sh`](../.github/scripts/build-grafana-image.sh) (downloads pinned and checked by
  SHA-256) and pushed to the `hamama-grafana` registry. Nothing is downloaded when the container starts.
  Grafana itself is not patched.
- **Unsigned plugins:** rebuilding the LLM plugin's backend breaks its signature, and our plugin isn't
  signed, so `GF_PLUGINS_ALLOW_LOADING_UNSIGNED_PLUGINS` allows exactly those two IDs.
- **No plugin installs from the UI:** `GF_PLUGINS_PLUGIN_ADMIN_ENABLED=false` and
  `GF_ANALYTICS_CHECK_FOR_PLUGIN_UPDATES=false`. Since ours shares the official ID, the plugin catalog
  would otherwise offer to "update" it to Grafana's proprietary plugin. The catalog page may still
  show grafana.com's description of the official plugin; that's cosmetic.
- **Managed service account:** `GF_AUTH_MANAGED_SERVICE_ACCOUNTS_ENABLED` plus the
  `externalServiceAccounts` feature toggle give the LLM plugin the account its tools use. Grafana
  keeps that account disabled until the plugin is enabled through its settings, which the deploy
  step does.
- **Deploy step** ([`configure-grafana-llm.sh`](../.github/scripts/configure-grafana-llm.sh)), after
  `sam deploy`:
  - points the LLM plugin at OpenRouter with the **same `OPENROUTER_API_KEY` as the server**, with the
    MCP tools on, and fails the deploy if OpenRouter rejects the key or a model;
  - sets our assistant's API key from the same secret, and on the first deploy seeds its model list
    with `deepseek/deepseek-v4.1-flash-1214` (tool calling; its `:batch` variant has no tool calling)
    and effort `low`. After that, **admin edits to models, defaults and org rules are kept**.
  - `GRAFANA_LLM_BASE_MODEL` / `GRAFANA_LLM_LARGE_MODEL` (GitHub repo variables) override the LLM
    plugin's models and the assistant's first seeded model.
- **Data sent out:** prompts, and any query results the chat reads, go to OpenRouter and the chosen
  model. The sensor data source uses the read-only `grafana` Postgres role, so even SQL tools can't
  change readings.
- **Upgrading a plugin:** bump its version and SHA-256 in `build-grafana-image.sh`. For the LLM
  plugin, check that the patch still applies, or drop it once upstream has the fix.

### Developing the assistant locally

Deploying to AWS takes ~15 minutes, so work against a local Grafana that runs the same image setup
([`grafana/dev/`](../grafana/dev/README.md)):

```bash
OPENROUTER_API_KEY=... grafana/dev/up.sh   # Grafana 13.4 on http://127.0.0.1:3000 with all plugins
cd grafana/plugins/grafana-assistant-app && npm run dev   # frontend watch build; reload the browser
grafana/dev/backend.sh                     # after Go changes: rebuild backend, restart Grafana
node grafana/dev/shot.mjs /d/<uid> out.png --open --ask "question"   # scripted screenshot
```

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
