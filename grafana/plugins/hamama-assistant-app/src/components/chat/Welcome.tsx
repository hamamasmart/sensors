import React from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { Icon, useStyles2 } from '@grafana/ui';
import { PageContext, suggestions } from '../../assistant/context';

interface Props {
  userName: string;
  context: PageContext | null;
  onPick: (text: string) => void;
  compact: boolean;
}

export function Welcome({ userName, context, onPick, compact }: Props) {
  const styles = useStyles2(getStyles);
  const first = userName.split(/\s+/)[0];
  return (
    <div className={styles.welcome}>
      <div className={styles.logo}>
        <Icon name="ai-sparkle" size={compact ? 'xl' : 'xxl'} />
      </div>
      <h2 className={styles.title}>{first ? `Hi ${first}, how can I help?` : 'How can I help?'}</h2>
      <p className={styles.subtitle}>
        Ask about sensor readings, experiments and dashboards. I can query the sensor database, explain panels and build or
        fix dashboards.
      </p>
      <div className={compact ? styles.listCompact : styles.list}>
        {suggestions(context).map((s) => (
          <button key={s} type="button" className={styles.suggestion} onClick={() => onPick(s)} dir="auto">
            <Icon name="comment-alt" size="sm" className={styles.suggestionIcon} />
            <span>{s}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  welcome: css({
    margin: 'auto',
    width: '100%',
    maxWidth: 640,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    textAlign: 'center',
    padding: theme.spacing(2, 1),
  }),
  logo: css({
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: 56,
    height: 56,
    borderRadius: '50%',
    marginBottom: theme.spacing(1.5),
    color: theme.colors.primary.text,
    background: theme.colors.primary.transparent,
  }),
  title: css({ fontSize: theme.typography.h3.fontSize, margin: theme.spacing(0, 0, 0.5) }),
  subtitle: css({ color: theme.colors.text.secondary, margin: theme.spacing(0, 0, 2.5), maxWidth: 480 }),
  list: css({ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: theme.spacing(1), width: '100%' }),
  listCompact: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(1), width: '100%' }),
  suggestion: css({
    display: 'flex',
    alignItems: 'flex-start',
    gap: theme.spacing(1),
    padding: theme.spacing(1.25, 1.5),
    textAlign: 'start',
    borderRadius: theme.shape.radius.default,
    border: `1px solid ${theme.colors.border.weak}`,
    background: theme.colors.background.secondary,
    color: theme.colors.text.primary,
    cursor: 'pointer',
    transition: 'border-color 0.15s, background 0.15s',
    '&:hover': { borderColor: theme.colors.border.medium, background: theme.colors.action.hover },
  }),
  suggestionIcon: css({ color: theme.colors.text.secondary, marginTop: 2, flexShrink: 0 }),
});
