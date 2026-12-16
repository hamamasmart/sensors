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

- **Upgrade Grafana:** bump `GRAFANA_IMAGE` in `.github/scripts/build-grafana-image.sh` and deploy.
  If the build fails at the extension sidebar step, the new Grafana changed its allow-list; adapt
  `grafana/patches/extension-sidebar-allowlist.py`.
  Grafana migrates its database schema on startup.
- **More CPU/RAM:** change `Power` (`micro` = 1 GB / 0.25 vCPU, $10/mo; `small` = 1 GB / 0.5 vCPU,
  $15/mo; `medium` = 2 GB / 1 vCPU, $40/mo).
- **Add a plugin:** add it to `build-grafana-image.sh`, pinned by version and SHA-256.
- **Admin password:** `GRAFANA_ADMIN_PASSWORD` is only applied when Grafana starts on an empty
  database. To change it afterwards use the Grafana UI (or `grafana cli admin reset-admin-password`).

## AI assistant (Hamama Assistant + OpenRouter)

Our own Grafana app plugin, **Hamama Assistant**
([`grafana/plugins/hamama-assistant-app`](../grafana/plugins/hamama-assistant-app/README.md)), gives
Grafana an AI chat (sidebar → **Assistant**). It can search dashboards, explore and query the Postgres
sensor data with SQL, read alerts, and edit dashboards after asking for confirmation. It runs on the
[Grafana LLM plugin](https://grafana.com/grafana/plugins/grafana-llm-app/), which is pointed at
OpenRouter's OpenAI-compatible API. Grafana Assistant itself can't be used here, because it only works
through Grafana Cloud and has no bring-your-own-model option. We tried Graft first, but its tooling is
built for Prometheus/Loki and couldn't use the Postgres SQL tools, so we replaced it.

- **Where it appears:**
  - **Side chat on every page:** the ✦ button in the top bar docks it next to the current page (it
    can be resized, floated or moved to the left).
  - **Full page:** sidebar → More apps → Hamama Assistant.
  - **Panel menu:** Extensions → **Ask Hamama Assistant** opens the side chat about that panel.
  - **Command palette:** Ctrl/Cmd+K → Ask Hamama Assistant.

  The side chat knows which dashboard or panel you're on and attaches it as a removable context chip.
  Both views share one conversation, and history is kept per user in the browser.
- **Grafana frontend patch:** Grafana only lets its own plugins (e.g. Grafana Assistant) dock in the
  extension sidebar; the list is hard-coded in the frontend bundle. The image build adds our plugin
  ID to that list and updates the bundle's integrity hash
  ([`grafana/patches/extension-sidebar-allowlist.py`](../grafana/patches/extension-sidebar-allowlist.py)).
  It requires an exact single match, so a Grafana upgrade that changes the list fails the build instead
  of silently dropping the side chat.
- **Image:** the container runs a custom image ([`grafana/Dockerfile`](../grafana/Dockerfile)) with
  Infinity, the LLM plugin and Hamama Assistant baked in. Hamama Assistant is built from source in the same script. The deploy workflow builds it with
  [`build-grafana-image.sh`](../.github/scripts/build-grafana-image.sh), where every plugin is pinned
  and checked by SHA-256, and pushes it to the `hamama-grafana` registry. Nothing is downloaded when
  the container starts.
- **The LLM plugin is patched.** Outside Grafana Cloud, its MCP tools call Grafana with the plugin's
  own managed service account, so without the patch every signed-in user (even a Viewer) would get
  that account's permissions: creating data sources, writing alert rules, and so on.
  [`grafana/patches/grafana-llm-app-user-permissions.patch`](../grafana/patches/grafana-llm-app-user-permissions.patch)
  limits the tools to the **signed-in user's own Grafana permissions**: Viewers only get read tools,
  and Editors can't touch data sources. The build applies it to upstream `v1.3.0` and rebuilds the
  backend. Upstream PR: <https://github.com/grafana/grafana-llm-app/pull/1103>. Once that's
  released, drop the patch and use the official build.
- **Unsigned plugins:** rebuilding the backend breaks the LLM plugin's signature, and our plugin
  isn't signed, so `GF_PLUGINS_ALLOW_LOADING_UNSIGNED_PLUGINS` allows exactly those two IDs.
- **Managed service account:** `GF_AUTH_MANAGED_SERVICE_ACCOUNTS_ENABLED` plus the
  `externalServiceAccounts` feature toggle give the LLM plugin the account its tools use. Grafana
  keeps that account disabled until the plugin is enabled through its settings, which the deploy
  step does.
- The deploy workflow configures both plugins after `sam deploy`
  ([`configure-grafana-llm.sh`](../.github/scripts/configure-grafana-llm.sh)): the LLM plugin
  uses OpenRouter with the **same `OPENROUTER_API_KEY` as the server**, and has the Grafana MCP
  tools enabled. Both models (base for everyday chat, large for deep research) default to
  `deepseek/deepseek-v4.1-flash-1214` (tool calling, $0.15/M in, $0.60/M out). Its `:batch`
  variant has no tool calling, so don't use it. Override them with the GitHub
  repo variables `GRAFANA_LLM_BASE_MODEL` / `GRAFANA_LLM_LARGE_MODEL`. Changes made to these two
  plugins' settings in the UI are overwritten on the next deploy. The step also fails the deploy if
  OpenRouter rejects the key or a model.
- **Data sent out:** prompts, and any query results the chat reads, go to OpenRouter and the chosen
  model. The sensor data source uses the read-only `grafana` Postgres role, so even SQL tools can't
  change readings.
- **Upgrading a plugin:** bump its version and SHA-256 in `build-grafana-image.sh`. For the LLM
  plugin, check that the patch still applies, or drop it once upstream has the fix.
- **Assistant settings:** behaviour (prompt, round limit, models) lives in the plugin source. Models
  come from the LLM plugin: base for normal chat, large for the **Deep research** switch.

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
