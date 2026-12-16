import React, { useState } from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { Alert, Icon, IconButton, useStyles2 } from '@grafana/ui';
import type { Step } from '../../assistant/agent';
import { contextIcon, contextLabel } from '../../assistant/context';
import type { Exchange } from '../../assistant/storage';
import { Markdown } from './Markdown';
import { ToolActivity } from './ToolActivity';

type ToolStep = Extract<Step, { kind: 'tool' }>;

/** Groups consecutive tool steps so they render as one activity block. */
function group(steps: Step[]): Array<{ kind: 'text'; text: string } | { kind: 'tools'; steps: ToolStep[] }> {
  const out: Array<{ kind: 'text'; text: string } | { kind: 'tools'; steps: ToolStep[] }> = [];
  for (const s of steps) {
    if (s.kind === 'tool') {
      const last = out[out.length - 1];
      if (last?.kind === 'tools') {
        last.steps.push(s);
      } else {
        out.push({ kind: 'tools', steps: [s] });
      }
    } else if (s.text.trim()) {
      out.push({ kind: 'text', text: s.text });
    }
  }
  return out;
}

function answerText(steps: Step[]): string {
  return steps
    .filter((s): s is Extract<Step, { kind: 'text' }> => s.kind === 'text')
    .map((s) => s.text)
    .join('\n\n')
    .trim();
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <IconButton
      name={copied ? 'check' : 'copy'}
      size="sm"
      tooltip={copied ? 'Copied' : 'Copy answer'}
      onClick={() => {
        navigator.clipboard?.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    />
  );
}

interface Props {
  exchange: Exchange;
  /** Steps streaming in for this exchange, if it's the one being answered. */
  live: Step[] | null;
  isLast: boolean;
  busy: boolean;
  onRetry: () => void;
}

export function ExchangeView({ exchange, live, isLast, busy, onRetry }: Props) {
  const styles = useStyles2(getStyles);
  const steps = live ?? exchange.steps;
  const blocks = group(steps);
  const streaming = live !== null;
  const answer = answerText(steps);
  const thinking = streaming && (blocks.length === 0 || blocks[blocks.length - 1].kind === 'tools');

  return (
    <div className={styles.exchange}>
      <div className={styles.userRow}>
        <div className={styles.user}>
          {exchange.context && (
            <div className={styles.userContext}>
              <Icon name={contextIcon(exchange.context)} size="xs" /> <span dir="auto">{contextLabel(exchange.context)}</span>
            </div>
          )}
          <div dir="auto" className={styles.userText}>
            {exchange.user}
          </div>
        </div>
      </div>

      <div className={styles.assistant}>
        {blocks.map((b, i) =>
          b.kind === 'tools' ? <ToolActivity key={i} steps={b.steps} /> : <Markdown key={i} text={b.text} />
        )}
        {thinking && (
          <div className={styles.thinking} aria-live="polite">
            <span className={styles.dots}>
              <span />
              <span />
              <span />
            </span>
            {blocks.length === 0 ? 'Thinking…' : 'Working…'}
          </div>
        )}
        {exchange.error && (
          <Alert title="" severity={exchange.error === 'Stopped.' ? 'info' : 'error'} className={styles.alert}>
            {exchange.error === 'Stopped.' ? 'You stopped this reply.' : exchange.error}
          </Alert>
        )}
        {!streaming && (
          <div className={styles.actions}>
            {answer && <CopyButton text={answer} />}
            {isLast && <IconButton name="sync" size="sm" tooltip="Retry" disabled={busy} onClick={onRetry} />}
          </div>
        )}
      </div>
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  exchange: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(1.5) }),
  userRow: css({ display: 'flex', justifyContent: 'flex-end' }),
  user: css({
    maxWidth: '85%',
    padding: theme.spacing(1, 1.5),
    borderRadius: theme.spacing(1.5),
    borderEndEndRadius: theme.spacing(0.5),
    background: theme.colors.background.secondary,
    border: `1px solid ${theme.colors.border.weak}`,
  }),
  userContext: css({
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(0.5),
    fontSize: theme.typography.bodySmall.fontSize,
    color: theme.colors.text.secondary,
    marginBottom: theme.spacing(0.5),
  }),
  userText: css({ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }),
  assistant: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(1), minWidth: 0 }),
  thinking: css({
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(1),
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
  }),
  dots: css({
    display: 'inline-flex',
    gap: 3,
    '& span': {
      width: 6,
      height: 6,
      borderRadius: '50%',
      background: theme.colors.text.secondary,
      animation: 'hamama-assistant-bounce 1.2s infinite ease-in-out',
    },
    '& span:nth-of-type(2)': { animationDelay: '0.15s' },
    '& span:nth-of-type(3)': { animationDelay: '0.3s' },
    '@keyframes hamama-assistant-bounce': {
      '0%, 80%, 100%': { opacity: 0.3, transform: 'translateY(0)' },
      '40%': { opacity: 1, transform: 'translateY(-3px)' },
    },
  }),
  alert: css({ marginBottom: 0 }),
  actions: css({ display: 'flex', gap: theme.spacing(0.5), color: theme.colors.text.secondary }),
});
