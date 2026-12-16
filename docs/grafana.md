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
| Container config (image tag, env) | `GrafanaContainer` in `template.yaml` |
| Secrets | GitHub secrets `GRAFANA_DB_PASSWORD`, `GRAFANA_ADMIN_PASSWORD` |

The container keeps nothing on disk, so it can be redeployed or replaced at any time. Backups of
Grafana are the RDS automated backups/snapshots of `hamama-smart`.

Dashboards are edited in the Grafana UI as before; they are **not** provisioned from this repo.

## Common changes

- **Upgrade Grafana:** bump `Image: grafana/grafana:<version>` in `template.yaml` and deploy.
  Grafana migrates its database schema on startup.
- **More CPU/RAM:** change `Power` (`micro` = 1 GB / 0.25 vCPU, $10/mo; `small` = 1 GB / 0.5 vCPU,
  $15/mo; `medium` = 2 GB / 1 vCPU, $40/mo).
- **Add a plugin:** append it to `GF_PLUGINS_PREINSTALL_SYNC` (comma-separated).
- **Admin password:** `GRAFANA_ADMIN_PASSWORD` is only applied when Grafana starts on an empty
  database. To change it afterwards use the Grafana UI (or `grafana cli admin reset-admin-password`).

## AI assistant (Graft + OpenRouter)

[Graft](https://github.com/vikshana/vikshana-graft-app) (AGPL-3.0) gives Grafana an AI chat that
can search dashboards, run queries and read alerts. It runs on the
[Grafana LLM plugin](https://grafana.com/grafana/plugins/grafana-llm-app/), which is pointed at
OpenRouter's OpenAI-compatible API. Grafana Assistant itself can't be used here because it only
works through Grafana Cloud and has no bring-your-own-model option.

- Both plugins are pinned in `GF_PLUGINS_PREINSTALL_SYNC`. Graft isn't in the Grafana catalog, so
  it's installed from its GitHub release zip. It is unsigned, and
  `GF_PLUGINS_ALLOW_LOADING_UNSIGNED_PLUGINS` allows exactly `vikshana-graft-app`.
- The deploy workflow configures both plugins after `sam deploy`
  ([`configure-grafana-llm.sh`](../.github/scripts/configure-grafana-llm.sh)): the LLM plugin
  uses OpenRouter with the **same `OPENROUTER_API_KEY` as the server**, and has the Grafana MCP
  tools enabled. Both models (base for everyday chat, large for deep research) default to
  `deepseek/deepseek-v4.1-flash-1214` (tool calling, $0.15/M in, $0.60/M out). Its `:batch`
  variant has no tool calling, so don't use it. Override them with the GitHub
  repo variables `GRAFANA_LLM_BASE_MODEL` / `GRAFANA_LLM_LARGE_MODEL`. Changes made to these two
  plugins' settings in the UI are overwritten on the next deploy. The step also fails the deploy if
  OpenRouter rejects the key or a model.
- Graft acts with the logged-in user's permissions (Editors can change dashboards through it).
  Prompts and any query results it reads are sent to OpenRouter and the chosen model.
- To upgrade Graft, bump both the version and the release URL in `GF_PLUGINS_PREINSTALL_SYNC`.
  Review the release first, since it's unsigned.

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
