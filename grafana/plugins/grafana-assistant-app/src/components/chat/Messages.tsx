import React, { useState } from 'react';
import { css, cx, keyframes } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { Alert, Icon, IconButton, Tooltip, useStyles2 } from '@grafana/ui';
import type { Step } from '../../assistant/agent';
import { contextIcon, contextLabel } from '../../assistant/context';
import type { Exchange } from '../../assistant/storage';
import { RichText } from './Markdown';
import { ToolActivity } from './ToolActivity';

type ToolStep = Extract<Step, { kind: 'tool' }>;
type Block =
  | { kind: 'text'; text: string }
  | { kind: 'thinking'; text: string; durationMs?: number; live: boolean }
  | { kind: 'tools'; steps: ToolStep[] };

/** Groups consecutive tool steps so they render as one activity block. */
function group(steps: Step[], streaming: boolean): Block[] {
  const out: Block[] = [];
  steps.forEach((s, i) => {
    if (s.kind === 'tool') {
      const last = out[out.length - 1];
      if (last?.kind === 'tools') {
        last.steps.push(s);
      } else {
        out.push({ kind: 'tools', steps: [s] });
      }
    } else if (s.kind === 'thinking') {
      if (s.text.trim()) {
        // Still thinking while nothing follows it in a streaming reply.
        out.push({ kind: 'thinking', text: s.text, durationMs: s.durationMs, live: streaming && i === steps.length - 1 });
      }
    } else if (s.text.trim()) {
      out.push({ kind: 'text', text: s.text });
    }
  });
  return out;
}

function answerText(steps: Step[]): string {
  return steps
    .filter((s): s is Extract<Step, { kind: 'text' }> => s.kind === 'text')
    .map((s) => s.text)
    .join('\n\n')
    .trim();
}

function Thinking({ text, durationMs, live }: { text: string; durationMs?: number; live: boolean }) {
  const styles = useStyles2(getStyles);
  const [open, setOpen] = useState(false);
  const seconds = durationMs ? Math.max(1, Math.round(durationMs / 1000)) : undefined;
  return (
    <div className={styles.thinking}>
      <button type="button" className={styles.thinkingHeader} onClick={() => setOpen(!open)} aria-expanded={open}>
        <Icon name="brain" size="sm" />
        <span className={cx(live && styles.shimmer)}>{live ? 'Thinking…' : seconds ? `Thought for ${seconds}s` : 'Thought'}</span>
        <Icon name={open ? 'angle-up' : 'angle-down'} size="sm" />
      </button>
      {open && (
        <div className={styles.thinkingBody} dir="auto">
          {text}
        </div>
      )}
    </div>
  );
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

function formatUsage(exchange: Exchange, modelLabel?: string): string | null {
  const u = exchange.usage;
  if (!u) {
    return null;
  }
  const tokens = u.promptTokens + u.completionTokens;
  const parts = [modelLabel, tokens ? `${tokens.toLocaleString()} tokens` : undefined, u.cost !== undefined ? `$${u.cost < 0.01 ? u.cost.toFixed(4) : u.cost.toFixed(2)}` : undefined];
  return parts.filter(Boolean).join(' · ');
}

interface Props {
  exchange: Exchange;
  /** Steps streaming in for this exchange, if it's the one being answered. */
  live: Step[] | null;
  isLast: boolean;
  busy: boolean;
  onRetry: () => void;
  onEdit?: () => void;
  modelLabel?: string;
  components?: Record<string, React.ComponentType<Record<string, unknown>>>;
}

export function ExchangeView({ exchange, live, isLast, busy, onRetry, onEdit, modelLabel, components }: Props) {
  const styles = useStyles2(getStyles);
  const steps = live ?? exchange.steps;
  const streaming = live !== null;
  const blocks = group(steps, streaming);
  const answer = answerText(steps);
  const last = blocks[blocks.length - 1];
  const waiting = streaming && (blocks.length === 0 || last.kind === 'tools');
  const usage = formatUsage(exchange, modelLabel);

  return (
    <div className={styles.exchange}>
      <div className={styles.userRow}>
        {isLast && !busy && onEdit && (
          <IconButton className={styles.editButton} name="pen" size="sm" tooltip="Edit and resend" onClick={onEdit} />
        )}
        <div className={styles.user}>
          {(exchange.context || exchange.attachments?.length) && (
            <div className={styles.userContext}>
              {exchange.context && (
                <span className={styles.userContextItem}>
                  <Icon name={contextIcon(exchange.context)} size="xs" /> <span dir="auto">{contextLabel(exchange.context)}</span>
                </span>
              )}
              {exchange.attachments?.map((a) => (
                <span key={a} className={styles.userContextItem}>
                  <Icon name="link" size="xs" /> <span dir="auto">{a}</span>
                </span>
              ))}
            </div>
          )}
          <div dir="auto" className={styles.userText}>
            {exchange.user}
          </div>
        </div>
      </div>

      <div className={styles.assistant}>
        {blocks.map((b, i) =>
          b.kind === 'tools' ? (
            <ToolActivity key={i} steps={b.steps} />
          ) : b.kind === 'thinking' ? (
            <Thinking key={i} text={b.text} durationMs={b.durationMs} live={b.live} />
          ) : (
            <RichText key={i} text={b.text} components={components} />
          )
        )}
        {waiting && (
          <div className={styles.waiting} aria-live="polite">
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
            {isLast && <IconButton name="sync" size="sm" tooltip="Regenerate" disabled={busy} onClick={onRetry} />}
            {usage && (
              <Tooltip content="Model, tokens and cost of this answer">
                <span className={styles.usage}>{usage}</span>
              </Tooltip>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

const shimmer = keyframes({ '0%': { backgroundPosition: '-200% 0' }, '100%': { backgroundPosition: '200% 0' } });
const bounce = keyframes({ '0%, 80%, 100%': { opacity: 0.3, transform: 'translateY(0)' }, '40%': { opacity: 1, transform: 'translateY(-3px)' } });

const getStyles = (theme: GrafanaTheme2) => ({
  exchange: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(1.5) }),
  userRow: css({ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: theme.spacing(0.5), '&:hover button': { opacity: 1 } }),
  editButton: css({ opacity: 0, transition: 'opacity 0.15s' }),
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
    flexWrap: 'wrap',
    gap: theme.spacing(0.5, 1),
    fontSize: theme.typography.bodySmall.fontSize,
    color: theme.colors.text.secondary,
    marginBottom: theme.spacing(0.5),
  }),
  userContextItem: css({ display: 'inline-flex', alignItems: 'center', gap: 4 }),
  userText: css({ whiteSpace: 'pre-wrap', overflowWrap: 'break-word' }),
  assistant: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(1), minWidth: 0 }),
  thinking: css({ fontSize: theme.typography.bodySmall.fontSize, color: theme.colors.text.secondary }),
  thinkingHeader: css({
    display: 'inline-flex',
    alignItems: 'center',
    gap: theme.spacing(0.5),
    padding: 0,
    background: 'none',
    border: 'none',
    color: 'inherit',
    cursor: 'pointer',
    '&:hover': { color: theme.colors.text.primary },
  }),
  shimmer: css({
    background: `linear-gradient(90deg, ${theme.colors.text.secondary} 25%, ${theme.colors.text.primary} 50%, ${theme.colors.text.secondary} 75%)`,
    backgroundSize: '200% 100%',
    WebkitBackgroundClip: 'text',
    backgroundClip: 'text',
    color: 'transparent',
    animation: `${shimmer} 2s linear infinite`,
  }),
  thinkingBody: css({
    marginTop: theme.spacing(0.5),
    paddingInlineStart: theme.spacing(1.5),
    borderInlineStart: `2px solid ${theme.colors.border.weak}`,
    whiteSpace: 'pre-wrap',
    maxHeight: 240,
    overflowY: 'auto',
  }),
  waiting: css({ display: 'flex', alignItems: 'center', gap: theme.spacing(1), color: theme.colors.text.secondary, fontSize: theme.typography.bodySmall.fontSize }),
  dots: css({
    display: 'inline-flex',
    gap: 3,
    '& span': { width: 6, height: 6, borderRadius: '50%', background: theme.colors.text.secondary, animation: `${bounce} 1.2s infinite ease-in-out` },
    '& span:nth-of-type(2)': { animationDelay: '0.15s' },
    '& span:nth-of-type(3)': { animationDelay: '0.3s' },
  }),
  alert: css({ marginBottom: 0 }),
  actions: css({ display: 'flex', alignItems: 'center', gap: theme.spacing(0.5), color: theme.colors.text.secondary }),
  usage: css({ marginInlineStart: theme.spacing(0.5), fontSize: theme.typography.bodySmall.fontSize, color: theme.colors.text.disabled }),
});
