import React, { useEffect, useRef } from 'react';
import { css, cx } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { Icon, IconButton, Tooltip, useStyles2 } from '@grafana/ui';
import { PageContext, contextIcon, contextLabel } from '../../assistant/context';
import { testIds } from '../testIds';

interface Props {
  value: string;
  onChange: (v: string) => void;
  onSend: () => void;
  onStop: () => void;
  busy: boolean;
  disabled: boolean;
  deep: boolean;
  deepAvailable: boolean;
  onDeepChange: (v: boolean) => void;
  context: PageContext | null;
  onDismissContext: () => void;
  autoFocus?: boolean;
}

const MAX_HEIGHT = 200;

export function Composer(props: Props) {
  const styles = useStyles2(getStyles);
  const ref = useRef<HTMLTextAreaElement>(null);
  const { value, busy, disabled } = props;

  // Grow with the text, up to MAX_HEIGHT.
  useEffect(() => {
    const el = ref.current;
    if (el) {
      el.style.height = 'auto';
      el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT)}px`;
    }
  }, [value]);

  useEffect(() => {
    if (props.autoFocus && !disabled) {
      ref.current?.focus();
    }
  }, [props.autoFocus, disabled]);

  const canSend = !busy && !disabled && value.trim().length > 0;

  return (
    <div className={styles.wrap}>
      <div className={cx(styles.box, disabled && styles.boxDisabled)} onClick={() => ref.current?.focus()}>
        {props.context && (
          <div className={styles.chips}>
            <span className={styles.chip} title="Context attached to your message">
              <Icon name={contextIcon(props.context)} size="sm" />
              <span className={styles.chipText} dir="auto">
                {contextLabel(props.context)}
              </span>
              <IconButton name="times" size="sm" aria-label="Remove context" onClick={props.onDismissContext} />
            </span>
          </div>
        )}
        <textarea
          ref={ref}
          dir="auto"
          rows={1}
          className={styles.textarea}
          value={value}
          placeholder={disabled ? 'The assistant is not available' : 'Ask anything about your sensors and dashboards…'}
          disabled={disabled}
          onChange={(e) => props.onChange(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (canSend) {
                props.onSend();
              }
            }
          }}
          data-testid={testIds.chat.input}
        />
        <div className={styles.toolbar}>
          <Tooltip content={props.deepAvailable ? 'Use the larger model for harder questions' : 'The large model is not available'}>
            <button
              type="button"
              className={cx(styles.pill, props.deep && styles.pillActive)}
              disabled={busy || !props.deepAvailable}
              onClick={(e) => {
                e.stopPropagation();
                props.onDeepChange(!props.deep);
              }}
              aria-pressed={props.deep}
            >
              <Icon name="ai-sparkle" size="sm" /> Deep research
            </button>
          </Tooltip>
          {busy ? (
            <button type="button" className={cx(styles.send, styles.stop)} onClick={props.onStop} aria-label="Stop" title="Stop">
              <Icon name="square-shape" size="sm" />
            </button>
          ) : (
            <button
              type="button"
              className={styles.send}
              onClick={props.onSend}
              disabled={!canSend}
              aria-label="Send"
              title="Send (Enter)"
              data-testid={testIds.chat.send}
            >
              <Icon name="arrow-up" />
            </button>
          )}
        </div>
      </div>
      <div className={styles.footnote}>AI can make mistakes. Check important numbers in the dashboards.</div>
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  wrap: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(0.5) }),
  box: css({
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(0.5),
    padding: theme.spacing(1, 1, 0.75, 1.5),
    borderRadius: theme.spacing(1.5),
    border: `1px solid ${theme.colors.border.medium}`,
    background: theme.components.input.background,
    cursor: 'text',
    transition: 'border-color 0.15s, box-shadow 0.15s',
    '&:focus-within': {
      borderColor: theme.colors.primary.border,
      boxShadow: `0 0 0 1px ${theme.colors.primary.border}`,
    },
  }),
  boxDisabled: css({ opacity: 0.6, cursor: 'not-allowed' }),
  chips: css({ display: 'flex', flexWrap: 'wrap', gap: theme.spacing(0.5) }),
  chip: css({
    display: 'inline-flex',
    alignItems: 'center',
    gap: theme.spacing(0.5),
    maxWidth: '100%',
    padding: theme.spacing(0, 0.25, 0, 0.75),
    borderRadius: theme.shape.radius.pill,
    background: theme.colors.background.secondary,
    border: `1px solid ${theme.colors.border.weak}`,
    fontSize: theme.typography.bodySmall.fontSize,
    color: theme.colors.text.secondary,
  }),
  chipText: css({ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 260 }),
  textarea: css({
    resize: 'none',
    border: 'none',
    outline: 'none',
    background: 'transparent',
    color: theme.colors.text.primary,
    fontSize: theme.typography.body.fontSize,
    lineHeight: 1.5,
    padding: theme.spacing(0.5, 0),
    maxHeight: MAX_HEIGHT,
    '&::placeholder': { color: theme.colors.text.disabled },
  }),
  toolbar: css({ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }),
  pill: css({
    display: 'inline-flex',
    alignItems: 'center',
    gap: theme.spacing(0.5),
    padding: theme.spacing(0.25, 1),
    borderRadius: theme.shape.radius.pill,
    border: `1px solid ${theme.colors.border.weak}`,
    background: 'transparent',
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
    cursor: 'pointer',
    '&:hover:not(:disabled)': { color: theme.colors.text.primary, borderColor: theme.colors.border.medium },
    '&:disabled': { opacity: 0.5, cursor: 'not-allowed' },
  }),
  pillActive: css({
    color: theme.colors.primary.text,
    borderColor: theme.colors.primary.border,
    background: theme.colors.primary.transparent,
  }),
  send: css({
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: 32,
    height: 32,
    borderRadius: '50%',
    border: 'none',
    background: theme.colors.primary.main,
    color: theme.colors.primary.contrastText,
    cursor: 'pointer',
    '&:disabled': { background: theme.colors.action.disabledBackground, color: theme.colors.action.disabledText, cursor: 'not-allowed' },
  }),
  stop: css({ background: theme.colors.text.primary, color: theme.colors.background.primary }),
  footnote: css({ fontSize: theme.typography.bodySmall.fontSize, color: theme.colors.text.disabled, textAlign: 'center' }),
});
