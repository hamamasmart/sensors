import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { css, cx } from '@emotion/css';
import { GrafanaTheme2, renderMarkdown, textUtil } from '@grafana/data';
import { llm, mcp } from '@grafana/llm';
import { PluginPage, config } from '@grafana/runtime';
import {
  Alert,
  Button,
  ControlledCollapse,
  IconButton,
  InlineSwitch,
  Spinner,
  Stack,
  Text,
  TextArea,
  useStyles2,
} from '@grafana/ui';
import { ChatMessage, Step, runAgent } from '../assistant/agent';
import { systemPrompt } from '../assistant/prompt';
import {
  Conversation,
  deleteConversation,
  loadConversations,
  newConversation,
  saveConversation,
  titleFrom,
} from '../assistant/storage';
import { createDeps, listTools } from '../assistant/transport';
import { testIds } from '../components/testIds';

type Health = { state: 'loading' } | { state: 'ok'; large: boolean } | { state: 'error'; message: string };

function Markdown({ text }: { text: string }) {
  const html = useMemo(() => textUtil.sanitize(renderMarkdown(text)), [text]);
  return <div dir="auto" className="markdown-html" dangerouslySetInnerHTML={{ __html: html }} />;
}

function ToolStep({ step }: { step: Extract<Step, { kind: 'tool' }> }) {
  const styles = useStyles2(getStyles);
  const icon = step.status === 'running' ? <Spinner inline /> : step.status === 'error' ? '⚠' : '✓';
  return (
    <ControlledCollapse
      className={styles.tool}
      label={
        <span>
          {icon} <code>{step.name}</code>
        </span>
      }
    >
      <pre className={styles.pre}>{step.args || '{}'}</pre>
      {step.result !== undefined && <pre className={styles.pre}>{step.result}</pre>}
    </ControlledCollapse>
  );
}

function Reply({ steps }: { steps: Step[] }) {
  return (
    <>
      {steps.map((s, i) =>
        s.kind === 'text' ? <Markdown key={i} text={s.text} /> : <ToolStep key={s.id || i} step={s} />
      )}
    </>
  );
}

export default function ChatPage() {
  const styles = useStyles2(getStyles);
  const user = config.bootData.user;
  const login = user.login;
  const { client, enabled: mcpEnabled, error: mcpError } = mcp.useMCPClient();

  const [health, setHealth] = useState<Health>({ state: 'loading' });
  const [conversations, setConversations] = useState<Conversation[]>(() => loadConversations(login));
  const [current, setCurrent] = useState<Conversation>(newConversation);
  const [input, setInput] = useState('');
  const [deep, setDeep] = useState(false);
  const [live, setLive] = useState<Step[] | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    llm
      .health()
      .then((h) =>
        h.configured && h.ok
          ? setHealth({ state: 'ok', large: h.models?.large?.ok ?? false })
          : setHealth({ state: 'error', message: h.error || 'The Grafana LLM plugin is not configured.' })
      )
      .catch((e) => setHealth({ state: 'error', message: e?.message ?? 'Could not reach the Grafana LLM plugin.' }));
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView?.({ block: 'end' });
  }, [current.exchanges.length, live]);

  const busy = live !== null;

  const send = useCallback(async () => {
    const text = input.trim();
    if (!text || busy || !client) {
      return;
    }
    setInput('');
    const controller = new AbortController();
    abortRef.current = controller;
    const userMessage: ChatMessage = { role: 'user', content: text };
    const base: Conversation = {
      ...current,
      title: current.title || titleFrom(text),
      updatedAt: Date.now(),
      exchanges: [...current.exchanges, { user: text, steps: [] }],
    };
    setCurrent(base);
    setLive([]);
    let steps: Step[] = [];
    let added: ChatMessage[] = [];
    let error: string | undefined;
    try {
      const tools = await listTools(client);
      const prompt = systemPrompt({
        userName: user.name || user.login,
        userRole: user.orgRole,
        now: new Date(),
        timezone: 'Asia/Jerusalem',
      });
      const deps = createDeps(client, tools, deep ? llm.Model.LARGE : llm.Model.BASE, prompt);
      added = await runAgent(
        [...current.messages, userMessage],
        deps,
        (s) => {
          steps = s;
          setLive(s);
        },
        controller.signal
      );
    } catch (e) {
      error = controller.signal.aborted ? 'Stopped.' : e instanceof Error ? e.message : String(e);
    }
    const finished: Conversation = {
      ...base,
      updatedAt: Date.now(),
      // Keep the user's message in the model history only if the reply finished.
      messages: error ? current.messages : [...current.messages, userMessage, ...added],
      exchanges: [...current.exchanges, { user: text, steps, error }],
    };
    setCurrent(finished);
    setConversations(saveConversation(login, finished));
    setLive(null);
    abortRef.current = null;
  }, [input, busy, client, current, deep, login, user]);

  const stop = () => abortRef.current?.abort();

  const startNew = () => {
    if (!busy) {
      setCurrent(newConversation());
    }
  };

  const remove = (id: string) => {
    setConversations(deleteConversation(login, id));
    if (current.id === id) {
      setCurrent(newConversation());
    }
  };

  const exchanges = current.exchanges;
  const lastIndex = exchanges.length - 1;

  return (
    <PluginPage>
      <div className={styles.layout} data-testid={testIds.chat.container}>
        <aside className={styles.sidebar}>
          {/* Wrapped so the full-width button doesn't grow vertically in the column. */}
          <div>
            <Button icon="plus" fullWidth onClick={startNew} disabled={busy} data-testid={testIds.chat.newChat}>
              New chat
            </Button>
          </div>
          <div className={styles.history}>
            {conversations.map((c) => (
              <div key={c.id} className={cx(styles.historyItem, c.id === current.id && styles.historyActive)}>
                <button className={styles.historyTitle} dir="auto" disabled={busy} onClick={() => setCurrent(c)}>
                  {c.title || 'Untitled'}
                </button>
                <IconButton name="trash-alt" tooltip="Delete" size="sm" disabled={busy} onClick={() => remove(c.id)} />
              </div>
            ))}
          </div>
        </aside>

        <section className={styles.chat}>
          {health.state === 'error' && (
            <Alert title="AI is not available" severity="warning">
              {health.message}
            </Alert>
          )}
          {!mcpEnabled && health.state === 'ok' && (
            <Alert title="Grafana tools are unavailable" severity="warning">
              {mcpError?.message ?? 'The Grafana LLM plugin’s MCP server is disabled, so the assistant can’t read dashboards or data.'}
            </Alert>
          )}

          <div className={styles.messages}>
            {exchanges.length === 0 && (
              <div className={styles.empty}>
                <Text element="h2">Ask about your sensors and dashboards</Text>
                <Text color="secondary">
                  For example: “מה הלחות הממוצעת בקרקע בחממת העגבניות בשבוע האחרון?” or “Which dashboards use the kit4 water
                  sensors?”
                </Text>
              </div>
            )}
            {exchanges.map((ex, i) => (
              <div key={i} className={styles.exchange}>
                <div className={styles.user} dir="auto">
                  {ex.user}
                </div>
                <div className={styles.assistant}>
                  <Reply steps={i === lastIndex && live ? live : ex.steps} />
                  {i === lastIndex && live && <Spinner />}
                  {ex.error && (
                    <Alert title="" severity={ex.error === 'Stopped.' ? 'info' : 'error'}>
                      {ex.error}
                    </Alert>
                  )}
                </div>
              </div>
            ))}
            <div ref={bottomRef} />
          </div>

          <div className={styles.composer}>
            <TextArea
              dir="auto"
              rows={3}
              value={input}
              placeholder="Ask a question… (Enter to send, Shift+Enter for a new line)"
              onChange={(e) => setInput(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
              disabled={health.state !== 'ok' || !client}
              data-testid={testIds.chat.input}
            />
            <Stack justifyContent="space-between" alignItems="center">
              <InlineSwitch
                label="Deep research"
                showLabel
                value={deep}
                disabled={busy || (health.state === 'ok' && !health.large)}
                onChange={(e) => setDeep(e.currentTarget.checked)}
              />
              {busy ? (
                <Button variant="secondary" icon="square-shape" onClick={stop}>
                  Stop
                </Button>
              ) : (
                <Button
                  icon="message"
                  onClick={send}
                  disabled={!input.trim() || health.state !== 'ok' || !client}
                  data-testid={testIds.chat.send}
                >
                  Send
                </Button>
              )}
            </Stack>
          </div>
        </section>
      </div>
    </PluginPage>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  layout: css({ display: 'flex', gap: theme.spacing(2), height: 'calc(100vh - 160px)', minHeight: 420 }),
  sidebar: css({ width: 240, flexShrink: 0, display: 'flex', flexDirection: 'column', gap: theme.spacing(1) }),
  history: css({ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: theme.spacing(0.5) }),
  historyItem: css({
    display: 'flex',
    alignItems: 'center',
    borderRadius: theme.shape.radius.default,
    '&:hover': { background: theme.colors.action.hover },
  }),
  historyActive: css({ background: theme.colors.action.selected }),
  historyTitle: css({
    flex: 1,
    minWidth: 0,
    textAlign: 'start',
    background: 'none',
    border: 'none',
    color: theme.colors.text.primary,
    padding: theme.spacing(0.75, 1),
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    cursor: 'pointer',
  }),
  chat: css({ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: theme.spacing(1) }),
  messages: css({ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: theme.spacing(2), paddingRight: theme.spacing(1) }),
  empty: css({ margin: 'auto', textAlign: 'center', maxWidth: 560 }),
  exchange: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(1) }),
  user: css({
    alignSelf: 'flex-end',
    maxWidth: '80%',
    whiteSpace: 'pre-wrap',
    background: theme.colors.background.secondary,
    border: `1px solid ${theme.colors.border.weak}`,
    borderRadius: theme.shape.radius.default,
    padding: theme.spacing(1, 1.5),
  }),
  assistant: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(1), maxWidth: '100%' }),
  tool: css({ margin: 0 }),
  pre: css({ maxHeight: 260, overflow: 'auto', fontSize: theme.typography.bodySmall.fontSize, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }),
  composer: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(1) }),
});
