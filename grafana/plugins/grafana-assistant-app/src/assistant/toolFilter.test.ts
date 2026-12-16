import { filterToolsByAvailability } from './toolFilter';

const t = (name: string) => ({ function: { name } });

describe('filterToolsByAvailability', () => {
  const tools = ['query_prometheus', 'list_loki_label_names', 'query_sql', 'search_dashboards', 'list_oncall_users', 'query_tempo_metrics'].map(t);

  it('drops tools for data sources and apps that are not installed', () => {
    const kept = filterToolsByAvailability(tools, new Set(['grafana-postgresql-datasource']), new Set()).map((x) => x.function.name);
    expect(kept).toEqual(['query_sql', 'search_dashboards']);
  });

  it('keeps them when the data source or app exists', () => {
    const kept = filterToolsByAvailability(tools, new Set(['prometheus', 'loki', 'tempo']), new Set(['grafana-irm-app'])).map((x) => x.function.name);
    expect(kept).toHaveLength(6);
  });
});
