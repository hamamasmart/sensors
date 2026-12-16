import React, { useState } from 'react';
import { css, cx } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { Icon, Spinner, useStyles2 } from '@grafana/ui';
import type { Step } from '../../assistant/agent';
import { parseArguments } from '../../assistant/stream';

type ToolStep = Extract<Step, { kind: 'tool' }>;

const LABELS: Record<string, string> = {
  search_dashboards: 'Searched dashboards',
  search_folders: 'Searched folders',
  get_dashboard_by_uid: 'Read dashboard',
  get_dashboard_summary: 'Read dashboard summary',
  get_dashboard_property: 'Read dashboard details',
  get_dashboard_panel_queries: 'Read panel queries',
  update_dashboard: 'Updated dashboard',
  create_folder: 'Created folder',
  list_datasources: 'Listed data sources',
  get_datasource: 'Read data source',
  list_sql_databases: 'Listed databases',
  list_sql_tables: 'Listed tables',
  describe_sql_table: 'Described table',
  query_sql: 'Ran SQL query',
  alerting_rules_read: 'Read alert rules',
  alerting_rules_write: 'Changed alert rules',
  list_alert_groups: 'Read alert groups',
  get_annotations: 'Read annotations',
  create_annotation: 'Added annotation',
  generate_deeplink: 'Created link',
  search_docs: 'Searched Grafana docs',
  get_doc: 'Read Grafana docs',
};

function humanize(name: string) {
  const s = name.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** A short hint of what the call was about (query, table, search term). */
function detail(step: ToolStep): string {
  const args = parseArguments(step.args);
  const v = args.query ?? args.table ?? args.title ?? args.uid ?? args.name;
  if (typeof v !== 'string' || !v) {
    return '';
  }
  return v.replace(/\s+/g, ' ').trim();
}

function pretty(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

function ToolRow({ step }: { step: ToolStep }) {
  const styles = useStyles2(getStyles);
  const [open, setOpen] = useState(false);
  const hint = detail(step);
  return (
    <div className={styles.row}>
      <button type="button" className={styles.header} onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className={styles.status}>
          {step.status === 'running' ? (
            <Spinner inline size="sm" />
          ) : step.status === 'error' ? (
            <Icon name="exclamation-triangle" className={styles.error} size="sm" />
          ) : (
            <Icon name="check" className={styles.done} size="sm" />
          )}
        </span>
        <span className={styles.label}>{LABELS[step.name] ?? humanize(step.name)}</span>
        {hint && (
          <span className={styles.hint} dir="auto">
            {hint}
          </span>
        )}
        <Icon name={open ? 'angle-up' : 'angle-down'} size="sm" className={styles.chevron} />
      </button>
      {open && (
        <div className={styles.details}>
          <div className={styles.caption}>{step.name}</div>
          <pre className={styles.pre}>{pretty(step.args || '{}')}</pre>
          {step.result !== undefined && (
            <>
              <div className={styles.caption}>Result</div>
              <pre className={cx(styles.pre, step.status === 'error' && styles.preError)}>{pretty(step.result)}</pre>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** Consecutive tool calls, shown as one compact block. */
export function ToolActivity({ steps }: { steps: ToolStep[] }) {
  const styles = useStyles2(getStyles);
  return (
    <div className={styles.block}>
      {steps.map((s, i) => (
        <ToolRow key={s.id || i} step={s} />
      ))}
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  block: css({
    border: `1px solid ${theme.colors.border.weak}`,
    borderRadius: theme.shape.radius.default,
    background: theme.colors.background.secondary,
    overflow: 'hidden',
  }),
  row: css({ '& + &': { borderTop: `1px solid ${theme.colors.border.weak}` } }),
  header: css({
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(1),
    width: '100%',
    padding: theme.spacing(0.5, 1),
    background: 'none',
    border: 'none',
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
    textAlign: 'start',
    cursor: 'pointer',
    '&:hover': { background: theme.colors.action.hover, color: theme.colors.text.primary },
  }),
  status: css({ display: 'flex', width: 16, justifyContent: 'center', flexShrink: 0 }),
  done: css({ color: theme.colors.success.text }),
  error: css({ color: theme.colors.warning.text }),
  label: css({ color: theme.colors.text.primary, flexShrink: 0 }),
  hint: css({
    flex: 1,
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontFamily: theme.typography.fontFamilyMonospace,
    opacity: 0.85,
  }),
  chevron: css({ marginInlineStart: 'auto', flexShrink: 0 }),
  details: css({ padding: theme.spacing(0.5, 1, 1, 4) }),
  caption: css({ fontSize: theme.typography.bodySmall.fontSize, color: theme.colors.text.secondary, margin: theme.spacing(0.5, 0, 0.25) }),
  pre: css({
    margin: 0,
    maxHeight: 220,
    overflow: 'auto',
    fontSize: theme.typography.bodySmall.fontSize,
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
    background: theme.colors.background.canvas,
    direction: 'ltr',
  }),
  preError: css({ color: theme.colors.warning.text }),
});
