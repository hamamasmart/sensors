import React, { useMemo } from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2, renderMarkdown, textUtil } from '@grafana/data';
import { locationService } from '@grafana/runtime';
import { useStyles2 } from '@grafana/ui';

/**
 * Renders the assistant's Markdown (sanitized). Code blocks get a copy button,
 * tables scroll horizontally, and links into Grafana navigate in place so the
 * side chat stays open.
 */
/** Adds a scroll wrapper to tables and a copy button to code blocks (after sanitizing). */
function decorate(html: string, tableWrapClass: string, copyClass: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.body.querySelectorAll('table').forEach((table) => {
    const wrap = doc.createElement('div');
    wrap.className = tableWrapClass;
    table.replaceWith(wrap);
    wrap.appendChild(table);
  });
  doc.body.querySelectorAll('pre').forEach((pre) => {
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = copyClass;
    button.setAttribute('data-copy-code', '');
    button.textContent = 'Copy';
    pre.appendChild(button);
  });
  return doc.body.innerHTML;
}

/**
 * Renders the assistant's Markdown (sanitized). Code blocks get a copy button,
 * tables scroll horizontally, and links into Grafana navigate in place so the
 * side chat stays open.
 */
export function Markdown({ text }: { text: string }) {
  const styles = useStyles2(getStyles);
  const html = useMemo(
    () => decorate(textUtil.sanitize(renderMarkdown(text)), styles.tableWrap, styles.copy),
    [text, styles]
  );

  const onClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    const copy = target.closest<HTMLButtonElement>('button[data-copy-code]');
    if (copy) {
      const code = copy.closest('pre')?.querySelector('code')?.textContent ?? '';
      navigator.clipboard?.writeText(code);
      copy.textContent = 'Copied';
      setTimeout(() => (copy.textContent = 'Copy'), 1500);
      return;
    }
    const anchor = target.closest('a');
    if (!anchor || e.metaKey || e.ctrlKey || e.shiftKey || anchor.target === '_blank') {
      return;
    }
    const url = new URL(anchor.href, window.location.href);
    if (url.origin === window.location.origin) {
      e.preventDefault();
      locationService.push(url.pathname + url.search + url.hash);
    }
  };

  return <div dir="auto" className={styles.markdown} onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />;
}

const getStyles = (theme: GrafanaTheme2) => ({
  markdown: css({
    lineHeight: 1.6,
    // break-word (not anywhere) so tables don't shrink columns to one letter.
    overflowWrap: 'break-word',
    '& p': { margin: theme.spacing(0, 0, 1) },
    '& p:last-child': { marginBottom: 0 },
    '& ul, & ol': { paddingInlineStart: theme.spacing(2.5), margin: theme.spacing(0, 0, 1) },
    '& li': { marginBottom: theme.spacing(0.25) },
    '& h1, & h2, & h3, & h4': { fontSize: theme.typography.h5.fontSize, margin: theme.spacing(1.5, 0, 0.75) },
    '& code': {
      fontSize: '0.9em',
      padding: '1px 4px',
      borderRadius: theme.shape.radius.default,
      background: theme.colors.background.secondary,
    },
    '& pre': {
      position: 'relative',
      margin: theme.spacing(1, 0),
      padding: theme.spacing(1.5),
      paddingTop: theme.spacing(3),
      borderRadius: theme.shape.radius.default,
      background: theme.colors.background.canvas,
      border: `1px solid ${theme.colors.border.weak}`,
      overflowX: 'auto',
      direction: 'ltr',
      textAlign: 'left',
    },
    '& pre code': { padding: 0, background: 'none', fontSize: theme.typography.bodySmall.fontSize },
    '& a': { color: theme.colors.text.link },
    '& table': { borderCollapse: 'collapse', minWidth: '100%', fontSize: theme.typography.bodySmall.fontSize },
    // Cells stay on one line; wide tables scroll sideways in their wrapper.
    '& th, & td': {
      border: `1px solid ${theme.colors.border.weak}`,
      padding: theme.spacing(0.5, 1),
      textAlign: 'start',
      whiteSpace: 'nowrap',
    },
    '& th': { background: theme.colors.background.secondary, fontWeight: theme.typography.fontWeightMedium },
    '& blockquote': {
      margin: theme.spacing(1, 0),
      paddingInlineStart: theme.spacing(1.5),
      borderInlineStart: `3px solid ${theme.colors.border.medium}`,
      color: theme.colors.text.secondary,
    },
  }),
  tableWrap: css({ overflowX: 'auto', margin: theme.spacing(1, 0) }),
  copy: css({
    position: 'absolute',
    top: theme.spacing(0.5),
    right: theme.spacing(0.5),
    fontSize: theme.typography.bodySmall.fontSize,
    color: theme.colors.text.secondary,
    background: theme.colors.background.secondary,
    border: `1px solid ${theme.colors.border.weak}`,
    borderRadius: theme.shape.radius.default,
    padding: '0 6px',
    cursor: 'pointer',
    '&:hover': { color: theme.colors.text.primary },
  }),
});
