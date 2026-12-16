import React from 'react';
import { css, cx } from '@emotion/css';
import { GrafanaTheme2, dateTimeFormatTimeAgo } from '@grafana/data';
import { IconButton, useStyles2 } from '@grafana/ui';
import type { Conversation } from '../../assistant/storage';

interface Props {
  conversations: Conversation[];
  currentId: string;
  disabled: boolean;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
}

function groupLabel(ts: number): string {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  if (ts >= start.getTime()) {
    return 'Today';
  }
  if (ts >= start.getTime() - 6 * 24 * 3600 * 1000) {
    return 'Previous 7 days';
  }
  return 'Older';
}

export function HistoryList({ conversations, currentId, disabled, onSelect, onDelete }: Props) {
  const styles = useStyles2(getStyles);
  if (conversations.length === 0) {
    return <div className={styles.empty}>No conversations yet.</div>;
  }
  // Show a group header before the first conversation of each group.
  const rows = conversations.map((c, i) => {
    const g = groupLabel(c.updatedAt);
    return { c, header: i === 0 || g !== groupLabel(conversations[i - 1].updatedAt) ? g : null };
  });
  return (
    <div className={styles.list}>
      {rows.map(({ c, header }) => (
        <React.Fragment key={c.id}>
          {header && <div className={styles.group}>{header}</div>}
          <div className={cx(styles.item, c.id === currentId && styles.active)}>
            <button type="button" className={styles.title} disabled={disabled} onClick={() => onSelect(c.id)} title={c.title}>
              <span dir="auto" className={styles.titleText}>
                {c.title || 'Untitled'}
              </span>
              <span className={styles.time}>{dateTimeFormatTimeAgo(c.updatedAt)}</span>
            </button>
            <IconButton
              className={styles.delete}
              name="trash-alt"
              size="sm"
              tooltip="Delete conversation"
              disabled={disabled}
              onClick={() => onDelete(c.id)}
            />
          </div>
        </React.Fragment>
      ))}
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  list: css({ display: 'flex', flexDirection: 'column', gap: 2 }),
  empty: css({ color: theme.colors.text.secondary, fontSize: theme.typography.bodySmall.fontSize, padding: theme.spacing(1) }),
  group: css({
    fontSize: theme.typography.bodySmall.fontSize,
    color: theme.colors.text.secondary,
    padding: theme.spacing(1, 1, 0.5),
  }),
  item: css({
    display: 'flex',
    alignItems: 'center',
    borderRadius: theme.shape.radius.default,
    '&:hover': { background: theme.colors.action.hover },
    '&:hover button[aria-label="Delete conversation"]': { opacity: 1 },
  }),
  active: css({ background: theme.colors.action.selected, '&:hover': { background: theme.colors.action.selected } }),
  title: css({
    flex: 1,
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: 2,
    padding: theme.spacing(0.75, 1),
    background: 'none',
    border: 'none',
    color: theme.colors.text.primary,
    textAlign: 'start',
    cursor: 'pointer',
  }),
  titleText: css({ width: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }),
  time: css({ fontSize: theme.typography.bodySmall.fontSize, color: theme.colors.text.secondary }),
  delete: css({ opacity: 0, marginInlineEnd: theme.spacing(0.5) }),
});
