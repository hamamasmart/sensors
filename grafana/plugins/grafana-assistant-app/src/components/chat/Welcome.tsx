import React from 'react';
import { css } from '@emotion/css';
import type { Question } from '@grafana/assistant';
import { GrafanaTheme2 } from '@grafana/data';
import { Icon, useStyles2 } from '@grafana/ui';
import { PageContext, suggestions } from '../../assistant/context';
import type { Starter } from '../../sdk/extensions';
import type { ChatContextItem } from '../../sdk/contextItems';

interface Props {
  userName: string;
  context: PageContext | null;
  /** Questions registered by the current page (SDK provideQuestions). */
  questions: Question[];
  /** Starters from plugin extension manifests. */
  starters: Starter[];
  onPick: (text: string, context?: ChatContextItem[]) => void;
  compact: boolean;
}

export function Welcome({ userName, context, questions, starters, onPick, compact }: Props) {
  const styles = useStyles2(getStyles);
  const first = userName.split(/\s+/)[0];
  const items: Array<{ label: string; prompt: string; context?: ChatContextItem[]; icon: 'bolt' | 'comment-alt' }> = [
    ...questions.map((q) => ({ label: q.title ?? q.prompt, prompt: q.prompt, context: q.context, icon: 'bolt' as const })),
    ...suggestions(context).map((s) => ({ label: s, prompt: s, icon: 'comment-alt' as const })),
    ...starters.map((s) => ({ label: s.label ?? s.message, prompt: s.message, icon: 'comment-alt' as const })),
  ];
  const seen = new Set<string>();
  const unique = items.filter((i) => (seen.has(i.prompt) ? false : (seen.add(i.prompt), true))).slice(0, compact ? 5 : 8);
  return (
    <div className={styles.welcome}>
      <div className={styles.logo}>
        <Icon name="ai-sparkle" size={compact ? 'xl' : 'xxl'} />
      </div>
      <h2 className={styles.title}>{first ? `Hi ${first}, how can I help?` : 'How can I help?'}</h2>
      <p className={styles.subtitle}>
        Ask about your data, build or fix dashboards, investigate alerts. I work with your Grafana permissions.
      </p>
      <div className={compact ? styles.listCompact : styles.list}>
        {unique.map((s) => (
          <button key={s.prompt} type="button" className={styles.suggestion} onClick={() => onPick(s.prompt, s.context)} dir="auto">
            <Icon name={s.icon} size="sm" className={styles.suggestionIcon} />
            <span>{s.label}</span>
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
    background: `radial-gradient(circle at 30% 30%, ${theme.colors.primary.transparent}, transparent 70%), ${theme.colors.background.secondary}`,
    border: `1px solid ${theme.colors.border.weak}`,
  }),
  title: css({ fontSize: theme.typography.h3.fontSize, margin: theme.spacing(0, 0, 0.5) }),
  subtitle: css({ color: theme.colors.text.secondary, margin: theme.spacing(0, 0, 2.5), maxWidth: 460 }),
  list: css({ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: theme.spacing(1), width: '100%' }),
  listCompact: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(0.75), width: '100%' }),
  suggestion: css({
    display: 'flex',
    alignItems: 'flex-start',
    gap: theme.spacing(1),
    padding: theme.spacing(1, 1.25),
    textAlign: 'start',
    borderRadius: theme.shape.radius.default,
    border: `1px solid ${theme.colors.border.weak}`,
    background: 'transparent',
    color: theme.colors.text.primary,
    cursor: 'pointer',
    transition: 'border-color 0.15s, background 0.15s',
    '&:hover': { borderColor: theme.colors.border.medium, background: theme.colors.action.hover },
  }),
  suggestionIcon: css({ color: theme.colors.text.secondary, marginTop: 2, flexShrink: 0 }),
});
