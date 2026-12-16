import React, { useEffect, useRef } from 'react';
import { css, cx } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { Dropdown, Icon, IconButton, IconName, Menu, useStyles2 } from '@grafana/ui';
import { testIds } from '../testIds';

export interface Chip {
  id: string;
  label: string;
  icon?: string;
  img?: string;
  onRemove?: () => void;
  title?: string;
}

export interface Option {
  value: string;
  label: string;
  description?: string;
}

interface Props {
  value: string;
  onChange: (v: string) => void;
  onSend: () => void;
  onStop?: () => void;
  busy: boolean;
  disabled: boolean;
  chips: Chip[];
  modes?: Option[];
  mode?: string;
  onModeChange?: (v: string) => void;
  models?: Option[];
  model?: string;
  onModelChange?: (v: string) => void;
  efforts?: Option[];
  effort?: string;
  onEffortChange?: (v: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  focusRequest?: number;
  /** Extra controls next to the pickers (e.g. host actions of the standalone prompt). */
  extraActions?: React.ReactNode;
  footnote?: boolean;
}

const MAX_HEIGHT = 220;

function Picker({ icon, options, value, onChange, label, disabled }: { icon: IconName; options: Option[]; value?: string; onChange: (v: string) => void; label: string; disabled?: boolean }) {
  const styles = useStyles2(getStyles);
  const current = options.find((o) => o.value === value) ?? options[0];
  if (!current) {
    return null;
  }
  const menu = (
    <Menu>
      {options.map((o) => (
        <Menu.Item
          key={o.value}
          label={o.label}
          description={o.description}
          icon={o.value === current.value ? 'check' : undefined}
          onClick={() => onChange(o.value)}
        />
      ))}
    </Menu>
  );
  return (
    <Dropdown overlay={menu} placement="top-start">
      <button type="button" className={styles.picker} aria-label={label} title={label} disabled={disabled} onClick={(e) => e.stopPropagation()}>
        <Icon name={icon} size="sm" />
        <span className={styles.pickerText}>{current.label}</span>
        <Icon name="angle-down" size="sm" />
      </button>
    </Dropdown>
  );
}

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
    if ((props.autoFocus || props.focusRequest) && !disabled) {
      ref.current?.focus();
    }
  }, [props.autoFocus, props.focusRequest, disabled]);

  const canSend = !busy && !disabled && value.trim().length > 0;

  return (
    <div className={styles.wrap}>
      <div className={cx(styles.box, disabled && styles.boxDisabled)} onClick={() => ref.current?.focus()}>
        {props.chips.length > 0 && (
          <div className={styles.chips}>
            {props.chips.map((c) => (
              <span key={c.id} className={styles.chip} title={c.title ?? c.label}>
                {c.img ? <img src={c.img} alt="" className={styles.chipImg} /> : <Icon name={(c.icon as IconName) ?? 'link'} size="sm" />}
                <span className={styles.chipText} dir="auto">
                  {c.label}
                </span>
                {c.onRemove && <IconButton name="times" size="sm" aria-label={`Remove ${c.label}`} onClick={c.onRemove} />}
              </span>
            ))}
          </div>
        )}
        <textarea
          ref={ref}
          dir="auto"
          rows={1}
          className={styles.textarea}
          value={value}
          placeholder={disabled ? 'The assistant is not available' : (props.placeholder ?? 'Ask anything about your dashboards and data…')}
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
          <div className={styles.pickers}>
            {props.modes && props.modes.length > 1 && props.onModeChange && (
              <Picker icon="layer-group" label="Mode" options={props.modes} value={props.mode} onChange={props.onModeChange} disabled={busy} />
            )}
            {props.models && props.models.length > 0 && props.onModelChange && (
              <Picker icon="ai" label="Model" options={props.models} value={props.model} onChange={props.onModelChange} disabled={busy} />
            )}
            {props.efforts && props.efforts.length > 0 && props.onEffortChange && (
              <Picker icon="brain" label="Reasoning effort" options={props.efforts} value={props.effort} onChange={props.onEffortChange} disabled={busy} />
            )}
            {props.extraActions}
          </div>
          {busy && props.onStop ? (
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
      {props.footnote !== false && <div className={styles.footnote}>AI can make mistakes. Check important numbers in the dashboards.</div>}
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  wrap: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(0.5) }),
  box: css({
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(0.75),
    padding: theme.spacing(1, 1, 0.75, 1.25),
    borderRadius: theme.spacing(1.5),
    border: `1px solid ${theme.colors.border.medium}`,
    background: theme.components.input.background,
    cursor: 'text',
    transition: 'border-color 0.15s, box-shadow 0.15s',
    boxShadow: theme.shadows.z1,
    '&:focus-within': {
      borderColor: theme.colors.primary.border,
      boxShadow: `0 0 0 1px ${theme.colors.primary.border}, ${theme.shadows.z1}`,
    },
  }),
  boxDisabled: css({ opacity: 0.6, cursor: 'not-allowed' }),
  chips: css({ display: 'flex', flexWrap: 'wrap', gap: theme.spacing(0.5) }),
  chip: css({
    display: 'inline-flex',
    alignItems: 'center',
    gap: theme.spacing(0.5),
    maxWidth: '100%',
    height: 24,
    padding: theme.spacing(0, 0.25, 0, 0.75),
    borderRadius: theme.shape.radius.pill,
    background: theme.colors.background.secondary,
    border: `1px solid ${theme.colors.border.weak}`,
    fontSize: theme.typography.bodySmall.fontSize,
    color: theme.colors.text.secondary,
  }),
  chipImg: css({ width: 14, height: 14 }),
  chipText: css({ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 240 }),
  textarea: css({
    resize: 'none',
    border: 'none',
    outline: 'none',
    background: 'transparent',
    color: theme.colors.text.primary,
    fontSize: theme.typography.body.fontSize,
    lineHeight: 1.5,
    padding: theme.spacing(0.25, 0.25),
    maxHeight: MAX_HEIGHT,
    '&::placeholder': { color: theme.colors.text.disabled },
  }),
  toolbar: css({ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: theme.spacing(1) }),
  pickers: css({ display: 'flex', alignItems: 'center', gap: theme.spacing(0.25), minWidth: 0, flexWrap: 'nowrap', overflow: 'hidden' }),
  picker: css({
    display: 'inline-flex',
    alignItems: 'center',
    gap: theme.spacing(0.5),
    height: 26,
    maxWidth: 150,
    flexShrink: 1,
    minWidth: 0,
    padding: theme.spacing(0, 0.5),
    borderRadius: theme.shape.radius.default,
    border: '1px solid transparent',
    background: 'transparent',
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
    cursor: 'pointer',
    '&:hover:not(:disabled)': { background: theme.colors.action.hover, color: theme.colors.text.primary },
    '&:disabled': { opacity: 0.5, cursor: 'not-allowed' },
  }),
  pickerText: css({ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }),
  send: css({
    flexShrink: 0,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: 30,
    height: 30,
    borderRadius: '50%',
    border: 'none',
    background: theme.colors.primary.main,
    color: theme.colors.primary.contrastText,
    cursor: 'pointer',
    transition: 'transform 0.1s',
    '&:hover:not(:disabled)': { transform: 'scale(1.05)' },
    '&:disabled': { background: theme.colors.action.disabledBackground, color: theme.colors.action.disabledText, cursor: 'not-allowed' },
  }),
  stop: css({ background: theme.colors.text.primary, color: theme.colors.background.primary }),
  footnote: css({ fontSize: theme.typography.bodySmall.fontSize, color: theme.colors.text.disabled, textAlign: 'center' }),
});
