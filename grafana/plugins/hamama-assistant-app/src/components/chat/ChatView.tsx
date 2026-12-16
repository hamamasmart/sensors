import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { css, cx } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { getAppEvents, locationService } from '@grafana/runtime';
import { Alert, Button, Icon, IconButton, useStyles2 } from '@grafana/ui';
import { PLUGIN_BASE_URL } from '../../constants';
import { testIds } from '../testIds';
import { Composer } from './Composer';
import { HistoryList } from './HistoryList';
import { ExchangeView } from './Messages';
import { useAssistant } from './useAssistant';
import { Welcome } from './Welcome';

interface Props {
  variant: 'sidebar' | 'page';
}

export function ChatView({ variant }: Props) {
  const styles = useStyles2(getStyles);
  const sidebar = variant === 'sidebar';
  const { store, state, health, ready, mcpEnabled, mcpError, send, userName } = useAssistant({ trackPage: sidebar });
  const [input, setInput] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);

  const busy = state.live !== null;
  const exchanges = state.current.exchanges;

  // Follow new content only while the user is at the bottom.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && stickToBottom.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [state.live, exchanges.length, state.current.id]);

  useEffect(() => {
    stickToBottom.current = true;
  }, [state.current.id]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (el) {
      stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    }
  };

  const submit = (text = input) => {
    if (!text.trim()) {
      return;
    }
    stickToBottom.current = true;
    send(text);
    setInput('');
    setShowHistory(false);
  };

  const retry = () => {
    const last = exchanges[exchanges.length - 1];
    if (last) {
      stickToBottom.current = true;
      send(last.user, true);
    }
  };

  const newChat = () => {
    store.newChat();
    setShowHistory(false);
  };

  const history = (
    <HistoryList
      conversations={state.conversations}
      currentId={state.current.id}
      disabled={busy}
      onSelect={(id) => {
        store.select(id);
        setShowHistory(false);
      }}
      onDelete={(id) => store.remove(id)}
    />
  );

  const warnings = (
    <>
      {health.state === 'error' && (
        <Alert title="The assistant is not available" severity="warning" className={styles.alert}>
          {health.message}
        </Alert>
      )}
      {health.state === 'ok' && !mcpEnabled && (
        <Alert title="Grafana tools are unavailable" severity="warning" className={styles.alert}>
          {mcpError?.message ?? 'The Grafana LLM plugin’s MCP server is disabled, so I can’t read dashboards or data.'}
        </Alert>
      )}
    </>
  );

  const conversation = (
    <div className={styles.thread}>
      {exchanges.length === 0 ? (
        <Welcome userName={userName} context={state.context} onPick={(s) => submit(s)} compact={sidebar} />
      ) : (
        exchanges.map((ex, i) => (
          <ExchangeView
            key={`${state.current.id}-${i}`}
            exchange={ex}
            live={i === exchanges.length - 1 ? state.live : null}
            isLast={i === exchanges.length - 1}
            busy={busy}
            onRetry={retry}
          />
        ))
      )}
    </div>
  );

  const composer = (
    <Composer
      value={input}
      onChange={setInput}
      onSend={() => submit()}
      onStop={() => store.stop()}
      busy={busy}
      disabled={!ready}
      deep={state.deep}
      deepAvailable={health.state === 'ok' && health.large}
      onDeepChange={(d) => store.setDeep(d)}
      context={sidebar ? state.context : null}
      onDismissContext={() => store.dismissContext()}
      autoFocus={sidebar}
    />
  );

  if (sidebar) {
    return (
      <div className={styles.sidebar} data-testid={testIds.chat.container}>
        <div className={styles.header}>
          <Icon name="ai-sparkle" className={styles.headerIcon} />
          <div className={styles.headerTitle}>
            <span>Hamama Assistant</span>
            {state.current.title && (
              <span className={styles.headerSub} dir="auto">
                {state.current.title}
              </span>
            )}
          </div>
          <IconButton
            name="history"
            tooltip="Conversations"
            onClick={() => setShowHistory(!showHistory)}
            className={cx(showHistory && styles.activeButton)}
          />
          <IconButton name="plus" tooltip="New chat" onClick={newChat} disabled={busy} data-testid={testIds.chat.newChat} />
          <IconButton
            name="expand-arrows"
            tooltip="Open full page"
            onClick={() => {
              locationService.push(`${PLUGIN_BASE_URL}/chat`);
              getAppEvents().publish({ type: 'close-extension-sidebar', payload: undefined });
            }}
          />
          <IconButton
            name="times"
            tooltip="Close"
            onClick={() => getAppEvents().publish({ type: 'close-extension-sidebar', payload: undefined })}
          />
        </div>
        {showHistory ? (
          <div className={styles.historyPane}>{history}</div>
        ) : (
          <div ref={scrollRef} className={styles.scroll} onScroll={onScroll}>
            {warnings}
            {conversation}
          </div>
        )}
        <div className={styles.composerSidebar}>{composer}</div>
      </div>
    );
  }

  return (
    <div className={styles.page} data-testid={testIds.chat.container}>
      <aside className={styles.pageHistory}>
        {/* Wrapped so the full-width button doesn't grow vertically in the column. */}
        <div>
          <Button icon="plus" variant="secondary" fullWidth onClick={newChat} disabled={busy} data-testid={testIds.chat.newChat}>
            New chat
          </Button>
        </div>
        <div className={styles.pageHistoryList}>{history}</div>
      </aside>
      <section className={styles.pageMain}>
        <div ref={scrollRef} className={styles.scroll} onScroll={onScroll}>
          <div className={styles.column}>
            {warnings}
            {conversation}
          </div>
        </div>
        <div className={cx(styles.column, styles.composerPage)}>{composer}</div>
      </section>
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  // Side chat
  sidebar: css({ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, background: theme.colors.background.primary }),
  header: css({
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(0.5),
    padding: theme.spacing(1, 1, 1, 1.5),
    borderBottom: `1px solid ${theme.colors.border.weak}`,
    flexShrink: 0,
  }),
  headerIcon: css({ color: theme.colors.primary.text, flexShrink: 0, marginInlineEnd: theme.spacing(0.5) }),
  headerTitle: css({
    flex: 1,
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    fontWeight: theme.typography.fontWeightMedium,
    lineHeight: 1.3,
  }),
  headerSub: css({
    fontSize: theme.typography.bodySmall.fontSize,
    fontWeight: theme.typography.fontWeightRegular,
    color: theme.colors.text.secondary,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  }),
  activeButton: css({ color: theme.colors.primary.text }),
  historyPane: css({ flex: 1, minHeight: 0, overflowY: 'auto', padding: theme.spacing(1) }),
  scroll: css({ flex: 1, minHeight: 0, overflowY: 'auto', padding: theme.spacing(2) }),
  composerSidebar: css({ padding: theme.spacing(1, 1.5, 1.5), flexShrink: 0 }),
  thread: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(3), minHeight: '100%' }),
  alert: css({ marginBottom: theme.spacing(2) }),
  // Full page
  page: css({ display: 'flex', gap: theme.spacing(2), height: 'calc(100vh - 170px)', minHeight: 480 }),
  pageHistory: css({
    width: 260,
    flexShrink: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(1),
    paddingInlineEnd: theme.spacing(2),
    borderInlineEnd: `1px solid ${theme.colors.border.weak}`,
  }),
  pageHistoryList: css({ flex: 1, minHeight: 0, overflowY: 'auto' }),
  pageMain: css({ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }),
  column: css({ width: '100%', maxWidth: 820, margin: '0 auto', display: 'flex', flexDirection: 'column', minHeight: '100%' }),
  composerPage: css({ minHeight: 0, paddingTop: theme.spacing(1) }),
});
