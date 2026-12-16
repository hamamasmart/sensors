// One chat state for the whole plugin, shared by the side chat and the full
// page, so a conversation continues when you switch between them or navigate.

import { useSyncExternalStore } from 'react';
import { ChatMessage, Step, runAgent, AgentDeps } from '../assistant/agent';
import { PageContext, contextForPrompt } from '../assistant/context';
import { Conversation, deleteConversation, loadConversations, newConversation, saveConversation, titleFrom } from '../assistant/storage';

export interface ChatState {
  conversations: Conversation[];
  current: Conversation;
  /** Steps of the reply being generated, if any. */
  live: Step[] | null;
  deep: boolean;
  /** Context attached to the next message (dashboard/panel the user is on). */
  context: PageContext | null;
  /** True when the user removed the page context chip. */
  contextDismissed: boolean;
  /** Context set explicitly (e.g. "Ask about this panel"); kept until the user leaves that dashboard. */
  contextPinned: boolean;
}

export interface SendEnv {
  /** Builds the model/tool transport for this message. */
  makeDeps: (deep: boolean, context: PageContext | null) => Promise<AgentDeps>;
}

type Listener = () => void;

export class ChatStore {
  private state: ChatState;
  private listeners = new Set<Listener>();
  private abort: AbortController | null = null;

  constructor(
    private login: string,
    private storage: Storage = window.localStorage
  ) {
    const conversations = loadConversations(login, storage);
    this.state = { conversations, current: newConversation(), live: null, deep: false, context: null, contextDismissed: false, contextPinned: false };
  }

  getState = (): ChatState => this.state;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(patch: Partial<ChatState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }

  get busy() {
    return this.state.live !== null;
  }

  setDeep(deep: boolean) {
    this.set({ deep });
  }

  /**
   * Context from the current page. A pinned context (set with `pin`, e.g. from a
   * panel menu) wins over page tracking until the user leaves its dashboard.
   */
  setPageContext(context: PageContext | null, opts: { pin?: boolean } = {}) {
    if (opts.pin) {
      this.set({ context, contextDismissed: false, contextPinned: true });
      return;
    }
    const current = this.state.context;
    if (this.state.contextPinned && current && 'dashboardUid' in current && context && 'dashboardUid' in context && context.dashboardUid === current.dashboardUid) {
      return;
    }
    if (JSON.stringify(context) !== JSON.stringify(current)) {
      this.set({ context, contextDismissed: false, contextPinned: false });
    }
  }

  dismissContext() {
    this.set({ context: null, contextDismissed: true, contextPinned: false });
  }

  newChat() {
    if (!this.busy) {
      this.set({ current: newConversation() });
    }
  }

  select(id: string) {
    const c = this.state.conversations.find((x) => x.id === id);
    if (c && !this.busy) {
      this.set({ current: c });
    }
  }

  remove(id: string) {
    const conversations = deleteConversation(this.login, id, this.storage);
    this.set({ conversations, current: this.state.current.id === id ? newConversation() : this.state.current });
  }

  stop() {
    this.abort?.abort();
  }

  /** Sends a message. With `retry`, the last exchange is replaced instead of added. */
  async send(text: string, env: SendEnv, opts: { retry?: boolean } = {}) {
    const content = text.trim();
    if (!content || this.busy) {
      return;
    }
    let base = this.state.current;
    if (opts.retry && base.exchanges.length) {
      const last = base.exchanges[base.exchanges.length - 1];
      base = { ...base, messages: base.messages.slice(0, last.messagesBefore ?? base.messages.length), exchanges: base.exchanges.slice(0, -1) };
    }
    const context = this.state.context;
    const history = base.messages;
    const userMessage: ChatMessage = {
      role: 'user',
      content: context ? `${content}\n\n[Context: ${contextForPrompt(context)}]` : content,
    };
    const pending: Conversation = {
      ...base,
      title: base.title || titleFrom(content),
      updatedAt: Date.now(),
      exchanges: [...base.exchanges, { user: content, steps: [], context: context ?? undefined, messagesBefore: history.length }],
    };
    const controller = new AbortController();
    this.abort = controller;
    this.set({ current: pending, live: [] });

    let steps: Step[] = [];
    let added: ChatMessage[] = [];
    let error: string | undefined;
    try {
      const deps = await env.makeDeps(this.state.deep, context);
      added = await runAgent(
        [...history, userMessage],
        deps,
        (s) => {
          steps = s;
          if (this.state.current.id === pending.id) {
            this.set({ live: s });
          }
        },
        controller.signal
      );
    } catch (e) {
      error = controller.signal.aborted ? 'Stopped.' : e instanceof Error ? e.message : String(e);
    }
    const exchanges = [...pending.exchanges];
    exchanges[exchanges.length - 1] = { ...exchanges[exchanges.length - 1], steps, error };
    const finished: Conversation = {
      ...pending,
      updatedAt: Date.now(),
      messages: error ? history : [...history, userMessage, ...added],
      exchanges,
    };
    const conversations = saveConversation(this.login, finished, this.storage);
    this.abort = null;
    this.set({ conversations, current: finished, live: null });
  }
}

let store: ChatStore | null = null;

/** The plugin-wide store for this browser tab. */
export function getChatStore(login: string): ChatStore {
  if (!store) {
    store = new ChatStore(login);
  }
  return store;
}

/** For tests. */
export function resetChatStore() {
  store = null;
}

export function useChatState(s: ChatStore): ChatState {
  return useSyncExternalStore(s.subscribe, s.getState);
}
