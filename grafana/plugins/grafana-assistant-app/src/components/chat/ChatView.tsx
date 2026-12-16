import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { css, cx } from '@emotion/css';
import { GrafanaTheme2, useRestrictedGrafanaApis } from '@grafana/data';
import { getAppEvents, locationService } from '@grafana/runtime';
import { Alert, Button, Icon, IconButton, useStyles2 } from '@grafana/ui';
import { contextIcon, contextLabel } from '../../assistant/context';
import { DISPLAY_NAME, PLUGIN_BASE_URL } from '../../constants';
import { chipOf } from '../../sdk/contextItems';
import type { OpenRequest } from '../../state/chatStore';
import { testIds } from '../testIds';
import { Chip, Composer, Option } from './Composer';
import { HistoryList } from './HistoryList';
import { ExchangeView } from './Messages';
import { SettingsPanel } from './SettingsPanel';
import { resetAssistantCaches, useAssistant } from './useAssistant';
import { Welcome } from './Welcome';

interface ExtensionSidebarApi {
  canFloat(): boolean;
  setPresentation(p: 'docked' | 'floating'): void;
}

interface Props {
  variant: 'sidebar' | 'page';
  /** A request to open the assistant (sidebar props from openAssistant). */
  request?: OpenRequest;
  /** Sidebar layout from core. */
  presentation?: 'docked' | 'floating';
}

const BUILT_IN_MODES: Option[] = [
  { value: 'assistant', label: 'Assistant', description: 'Questions, data and navigation' },
  { value: 'dashboarding', label: 'Dashboarding', description: 'Build and change dashboards' },
  { value: 'investigation', label: 'Investigation', description: 'Dig into a problem step by step' },
];

const EFFORT_LABELS: Record<string, { label: string; description: string }> = {
  none: { label: 'Off', description: 'No reasoning: fastest' },
  low: { label: 'Low', description: 'A little reasoning' },
  medium: { label: 'Medium', description: 'More reasoning for harder questions' },
  high: { label: 'High', description: 'Most reasoning: slowest, best for investigations' },
};

export function ChatView({ variant, request, presentation }: Props) {
  const styles = useStyles2(getStyles);
  const sidebar = variant === 'sidebar';
  const a = useAssistant({ trackPage: sidebar });
  const { store, state, health, ready } = a;
  const restricted = useRestrictedGrafanaApis() as { extensionSidebar?: ExtensionSidebarApi };
  const [editing, setEditing] = useState(false);
  const [view, setView] = useState<'chat' | 'history' | 'settings'>('chat');
  const [atBottom, setAtBottom] = useState(true);
  const input = state.input;
  const setInput = (v: string) => store.setInput(v);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);

  const busy = state.live !== null;
  const exchanges = state.current.exchanges;

  // Requests from openAssistant()/toggleAssistant() anywhere in Grafana. The
  // sidebar remounts this view per request (key), so it starts on the chat.
  const requestId = request?.requestId;
  useEffect(() => {
    if (request && ready) {
      a.open(request);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- handle each request once, when ready
  }, [requestId, ready]);

  // Follow new content only while the user is at the bottom.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && stickToBottom.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [state.live, exchanges.length, state.current.id, view]);

  useEffect(() => {
    stickToBottom.current = true;
  }, [state.current.id]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (el) {
      const bottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
      stickToBottom.current = bottom;
      setAtBottom(bottom);
    }
  };

  const scrollToBottom = () => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
      stickToBottom.current = true;
    }
  };

  const submit = (text = input) => {
    if (!text.trim()) {
      return;
    }
    stickToBottom.current = true;
    a.send(text, editing);
    setEditing(false);
    setInput('');
    setView('chat');
  };

  const edit = () => {
    const last = exchanges[exchanges.length - 1];
    if (last) {
      setInput(last.user);
      setEditing(true);
      store.focus();
    }
  };

  const modes: Option[] = useMemo(
    () => [...BUILT_IN_MODES, ...a.extensions.modes.map((m) => ({ value: m.modeId, label: m.label, description: m.description }))],
    [a.extensions.modes]
  );
  const models: Option[] = (a.config?.models ?? []).map((m) => ({ value: m.id, label: m.label || m.id }));
  const modelInfo = a.config?.models.find((m) => m.id === state.model);
  const efforts: Option[] = modelInfo?.reasoning ? (a.config?.efforts ?? []).map((e) => ({ value: e, label: EFFORT_LABELS[e]?.label ?? e, description: EFFORT_LABELS[e]?.description })) : [];

  const chips: Chip[] = [
    ...(sidebar && state.context
      ? [{ id: 'page', label: contextLabel(state.context), icon: contextIcon(state.context), title: 'This page is attached as context', onRemove: () => store.dismissContext() }]
      : []),
    ...state.attached.map((item) => {
      const c = chipOf(item);
      return { ...c, onRemove: () => store.detach(c.id) };
    }),
    ...(state.skill ? [{ id: 'skill', label: `/${state.skill}`, icon: 'book-open', title: 'Skill', onRemove: () => store.setSkill(undefined) }] : []),
  ];

  const warnings = (
    <>
      {health.state === 'error' && (
        <Alert title="The assistant is not available" severity="warning" className={styles.alert}>
          {health.message}
        </Alert>
      )}
      {health.state === 'ok' && !a.mcpEnabled && (
        <Alert title="Grafana tools are unavailable" severity="info" className={styles.alert}>
          {a.mcpError?.message ?? 'The Grafana LLM plugin’s MCP server is off, so I can only answer from what you tell me.'}
        </Alert>
      )}
    </>
  );

  const conversation = (
    <div className={styles.thread}>
      {exchanges.length === 0 ? (
        <Welcome
          userName={a.userName}
          context={state.context}
          questions={a.questions}
          starters={a.extensions.starters}
          onPick={(text, context) => {
            if (context?.length) {
              store.attach(context);
            }
            submit(text);
          }}
          compact={sidebar}
        />
      ) : (
        exchanges.map((ex, i) => (
          <ExchangeView
            key={`${state.current.id}-${i}`}
            exchange={ex}
            live={i === exchanges.length - 1 ? state.live : null}
            isLast={i === exchanges.length - 1}
            busy={busy}
            onRetry={() => a.send(ex.user, true)}
            onEdit={edit}
            modelLabel={a.config?.models.find((m) => m.id === ex.model)?.label}
            components={a.components as Record<string, React.ComponentType<Record<string, unknown>>>}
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
      chips={chips}
      modes={modes}
      mode={state.mode}
      onModeChange={(m) => store.setMode(m)}
      models={models}
      model={state.model}
      onModelChange={a.setModel}
      efforts={efforts}
      effort={state.effort}
      onEffortChange={a.setEffort}
      placeholder={editing ? 'Edit your message…' : undefined}
      autoFocus={sidebar}
      focusRequest={state.focusTick}
    />
  );

  const history = (
    <HistoryList
      conversations={state.conversations}
      currentId={state.current.id}
      disabled={busy}
      onSelect={(id) => {
        store.select(id);
        setView('chat');
      }}
      onDelete={(id) => store.remove(id)}
    />
  );

  const settings = (
    <SettingsPanel
      key={`${a.userRules}\u0000${a.config?.orgRules ?? ''}`}
      userRules={a.userRules}
      onSaveUserRules={a.saveUserRules}
      orgRules={a.config?.orgRules ?? ''}
      isAdmin={Boolean(a.config?.isAdmin)}
      onOrgRulesSaved={() => resetAssistantCaches()}
    />
  );

  const scrollButton = !atBottom && view === 'chat' && exchanges.length > 0 && (
    <button type="button" className={styles.scrollButton} onClick={scrollToBottom} aria-label="Scroll to the latest message">
      <Icon name="arrow-down" />
    </button>
  );

  if (sidebar) {
    const floating = presentation === 'floating';
    const canFloat = restricted.extensionSidebar?.canFloat?.() ?? false;
    return (
      <div className={cx(styles.sidebar, floating && styles.floating)} data-testid={testIds.chat.container}>
        <div className={styles.header} data-extension-floating-drag-handle="">
          <Icon name="ai-sparkle" className={styles.headerIcon} />
          <div className={styles.headerTitle}>
            <span>{DISPLAY_NAME}</span>
            {view === 'chat' && state.current.title && (
              <span className={styles.headerSub} dir="auto">
                {state.current.title}
              </span>
            )}
          </div>
          <IconButton
            name="history"
            tooltip="Conversations"
            onClick={() => setView(view === 'history' ? 'chat' : 'history')}
            className={cx(view === 'history' && styles.activeButton)}
          />
          <IconButton
            name="plus"
            tooltip="New conversation"
            onClick={() => {
              store.newChat();
              setView('chat');
              setEditing(false);
            }}
            disabled={busy}
            data-testid={testIds.chat.newChat}
          />
          <IconButton
            name="cog"
            tooltip="Rules and settings"
            onClick={() => setView(view === 'settings' ? 'chat' : 'settings')}
            className={cx(view === 'settings' && styles.activeButton)}
          />
          {canFloat && (
            <IconButton
              name={floating ? 'gf-layout-simple' : 'external-link-alt'}
              tooltip={floating ? 'Dock' : 'Pop out'}
              onClick={() => restricted.extensionSidebar?.setPresentation(floating ? 'docked' : 'floating')}
            />
          )}
          <IconButton
            name="expand-arrows"
            tooltip="Open full page"
            onClick={() => {
              locationService.push(`${PLUGIN_BASE_URL}/chat`);
              getAppEvents().publish({ type: 'close-extension-sidebar', payload: undefined });
            }}
          />
          <IconButton name="times" tooltip="Close" onClick={() => getAppEvents().publish({ type: 'close-extension-sidebar', payload: undefined })} />
        </div>
        {view === 'history' ? (
          <div className={styles.pane}>{history}</div>
        ) : view === 'settings' ? (
          <div className={styles.pane}>{settings}</div>
        ) : (
          <div className={styles.scrollWrap}>
            <div ref={scrollRef} className={styles.scroll} onScroll={onScroll}>
              {warnings}
              {conversation}
            </div>
            {scrollButton}
          </div>
        )}
        <div className={styles.composerSidebar}>{composer}</div>
      </div>
    );
  }

  return (
    <div className={styles.page} data-testid={testIds.chat.container}>
      <aside className={styles.pageHistory}>
        <div>
          <Button
            icon="plus"
            variant="secondary"
            fullWidth
            onClick={() => {
              store.newChat();
              setView('chat');
            }}
            disabled={busy}
            data-testid={testIds.chat.newChat}
          >
            New conversation
          </Button>
        </div>
        <div className={styles.pageHistoryList}>{history}</div>
        <Button icon="cog" variant="secondary" fill="text" onClick={() => setView(view === 'settings' ? 'chat' : 'settings')}>
          Rules and settings
        </Button>
      </aside>
      <section className={styles.pageMain}>
        <div className={styles.scrollWrap}>
          <div ref={scrollRef} className={styles.scroll} onScroll={onScroll}>
            <div className={styles.column}>
              {warnings}
              {view === 'settings' ? settings : conversation}
            </div>
          </div>
          {scrollButton}
        </div>
        <div className={cx(styles.column, styles.composerPage)}>{composer}</div>
      </section>
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  sidebar: css({ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, background: theme.colors.background.primary }),
  floating: css({ borderRadius: theme.shape.radius.default, overflow: 'hidden' }),
  header: css({
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(0.25),
    padding: theme.spacing(1, 1, 1, 1.5),
    borderBottom: `1px solid ${theme.colors.border.weak}`,
    flexShrink: 0,
  }),
  headerIcon: css({ color: theme.colors.primary.text, flexShrink: 0, marginInlineEnd: theme.spacing(0.75) }),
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
  pane: css({ flex: 1, minHeight: 0, overflowY: 'auto', padding: theme.spacing(1.5) }),
  scrollWrap: css({ position: 'relative', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }),
  scroll: css({ flex: 1, minHeight: 0, overflowY: 'auto', padding: theme.spacing(2) }),
  scrollButton: css({
    position: 'absolute',
    left: '50%',
    bottom: theme.spacing(1.5),
    transform: 'translateX(-50%)',
    width: 32,
    height: 32,
    borderRadius: '50%',
    border: `1px solid ${theme.colors.border.medium}`,
    background: theme.colors.background.elevated,
    color: theme.colors.text.primary,
    boxShadow: theme.shadows.z2,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
  }),
  composerSidebar: css({ padding: theme.spacing(1, 1.5, 1.5), flexShrink: 0 }),
  thread: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(3), minHeight: '100%' }),
  alert: css({ marginBottom: theme.spacing(2) }),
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
