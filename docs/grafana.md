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
