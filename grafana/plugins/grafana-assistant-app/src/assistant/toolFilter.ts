// Grafana's MCP server offers tools for many data source types. Sending tools
// for data sources this Grafana doesn't have wastes tokens and distracts the
// model, so drop them.

const NEEDS: Array<{ match: RegExp; types: string[] }> = [
  { match: /prometheus/, types: ['prometheus'] },
  { match: /loki/, types: ['loki'] },
  { match: /tempo/, types: ['tempo'] },
  { match: /pyroscope/, types: ['grafana-pyroscope-datasource'] },
  { match: /cloudwatch/, types: ['cloudwatch'] },
  { match: /elasticsearch/, types: ['elasticsearch', 'grafana-opensearch-datasource'] },
  { match: /clickhouse/, types: ['grafana-clickhouse-datasource'] },
];

/** App plugins some tools depend on (IRM: on-call, alert groups, incidents). */
const NEEDS_APP: Array<{ match: RegExp; app: string }> = [{ match: /oncall|alert_group|incident/, app: 'grafana-irm-app' }];

export function filterToolsByAvailability<T extends { function: { name: string } }>(
  tools: T[],
  datasourceTypes: Set<string>,
  apps: Set<string>
): T[] {
  return tools.filter((t) => {
    const name = t.function.name;
    for (const n of NEEDS) {
      if (n.match.test(name) && !n.types.some((ty) => datasourceTypes.has(ty))) {
        return false;
      }
    }
    for (const n of NEEDS_APP) {
      if (n.match.test(name) && !apps.has(n.app)) {
        return false;
      }
    }
    return true;
  });
}
