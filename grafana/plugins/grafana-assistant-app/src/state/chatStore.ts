// One chat state for the whole plugin, shared by the side chat, the full page
// and the inline assistant, so a conversation continues when you switch views
// or navigate.

import { useSyncExternalStore } from 'react';
import { ACTIVE_CHAT_ID_KEY } from '../constants';
import { ChatMessage, Step, runAgent, AgentDeps } from '../assistant/agent';
import { PageContext, contextForPrompt } from '../assistant/context';
import { Conversation, deleteConversation, loadConversations, newConversation, saveConversation, titleFrom } from '../assistant/storage';
import { ChatContextItem, chipOf, formatItem, mergeItems } from '../sdk/contextItems';

/** What callers pass when opening the assistant (SDK openAssistant / sidebar props). */
export interface OpenRequest {
  requestId?: string;
  prompt?: string;
  context?: ChatContextItem[];
  autoSend?: boolean;
  origin?: string;
  mode?: string;
  chatId?: string;
  appendContext?: boolean;
  skill?: string;
}

export interface ChatState {
  conversations: Conversation[];
  current: Conversation;
  /** Steps of the reply being generated, if any. */
  live: Step[] | null;
  /** Context derived from the page the user is on (dashboard/panel). */
  context: PageContext | null;
  /** True when the user removed the page context chip. */
  contextDismissed: boolean;
  /** Context set explicitly (e.g. "Ask about this panel"); kept until the user leaves that dashboard. */
  contextPinned: boolean;
  /** Context items attached by Grafana/plugins (SDK), sent with the next message. */
  attached: ChatContextItem[];
  /** The composer text (shared by the side chat and the full page). */
  input: string;
  /** Bumped when something asks the composer to take focus. */
  focusTick: number;
  model?: string;
  effort?: string;
  mode: string;
  skill?: string;
}

export interface SendEnv {
  /** Builds the model/tool transport for this message. */
  makeDeps: (opts: { model?: string; effort?: string; mode: string; skill?: string; context: string[] }) => Promise<AgentDeps>;
}

type Listener = () => void;

export class ChatStore {
  private state: ChatState;
  private listeners = new Set<Listener>();
  private abort: AbortController | null = null;
  private handledRequests = new Set<string>();

  constructor(
    private login: string,
    private storage: Storage = window.localStorage
  ) {
    const conversations = loadConversations(login, storage);
    this.state = {
      conversations,
      current: newConversation(),
      live: null,
      context: null,
      contextDismissed: false,
      contextPinned: false,
      attached: [],
      input: '',
      focusTick: 0,
      mode: 'assistant',
    };
  }

  getState = (): ChatState => this.state;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(patch: Partial<ChatState>) {
    this.state = { ...this.state, ...patch };
    if (patch.current) {
      this.writeActiveChat();
    }
    this.listeners.forEach((l) => l());
  }

  /** Core reads this to add "Ask Assistant" requests to the conversation on screen. */
  private writeActiveChat() {
    try {
      if (this.state.current.exchanges.length) {
        this.storage.setItem(ACTIVE_CHAT_ID_KEY, this.state.current.id);
      } else {
        this.storage.removeItem(ACTIVE_CHAT_ID_KEY);
      }
    } catch {
      // storage unavailable
    }
  }

  get busy() {
    return this.state.live !== null;
  }

  setModel(model: string) {
    this.set({ model });
  }

  setEffort(effort: string) {
    this.set({ effort });
  }

  setMode(mode: string) {
    this.set({ mode });
  }

  setSkill(skill: string | undefined) {
    this.set({ skill });
  }

  setInput(input: string) {
    this.set({ input });
  }

  focus() {
    this.set({ focusTick: this.state.focusTick + 1 });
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
    if (
      this.state.contextPinned &&
      current &&
      'dashboardUid' in current &&
      context &&
      'dashboardUid' in context &&
      context.dashboardUid === current.dashboardUid
    ) {
      return;
    }
    if (JSON.stringify(context) !== JSON.stringify(current)) {
      this.set({ context, contextDismissed: false, contextPinned: false });
    }
  }

  dismissContext() {
    this.set({ context: null, contextDismissed: true, contextPinned: false });
  }

  attach(items: ChatContextItem[]) {
    this.set({ attached: mergeItems(this.state.attached, items) });
  }

  detach(id: string) {
    this.set({ attached: this.state.attached.filter((i) => i.node.id !== id) });
  }

  newChat() {
    if (!this.busy) {
      this.set({ current: newConversation(), attached: [], skill: undefined });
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

  /**
   * Handles a request to open the assistant (from openAssistant/toggleAssistant
   * in Grafana or another plugin). Each requestId is handled once.
   */
  open(req: OpenRequest, env: SendEnv) {
    if (req.requestId) {
      if (this.handledRequests.has(req.requestId)) {
        return;
      }
      this.handledRequests.add(req.requestId);
    }
    if (req.chatId && req.chatId !== this.state.current.id) {
      const target = this.state.conversations.find((c) => c.id === req.chatId);
      if (target && !this.busy) {
        this.set({ current: target });
      }
    } else if (!req.chatId && !req.appendContext && (req.prompt || req.context?.length) && !this.busy) {
      // A new request starts a new conversation unless it continues one.
      this.set({ current: newConversation(), attached: [] });
    }
    if (req.mode) {
      this.setMode(req.mode);
    }
    if (req.skill) {
      this.setSkill(req.skill.replace(/^\//, ''));
    }
    if (req.context?.length) {
      this.attach(req.context);
    }
    const prompt = req.prompt?.trim();
    if (!prompt) {
      return;
    }
    // Naming a skill never auto-sends (SDK contract).
    const autoSend = req.skill ? false : (req.autoSend ?? true);
    if (autoSend && !this.busy) {
      void this.send(prompt, env, { origin: req.origin });
    } else {
      this.set({ input: prompt, focusTick: this.state.focusTick + 1 });
    }
  }

  /** Sends a message. With `retry`, the last exchange is replaced instead of added. */
  async send(text: string, env: SendEnv, opts: { retry?: boolean; origin?: string } = {}) {
    const content = text.trim();
    if (!content || this.busy) {
      return;
    }
    let base = this.state.current;
    let attached = this.state.attached;
    if (opts.retry && base.exchanges.length) {
      const last = base.exchanges[base.exchanges.length - 1];
      base = {
        ...base,
        messages: base.messages.slice(0, last.messagesBefore ?? base.messages.length),
        exchanges: base.exchanges.slice(0, -1),
      };
      attached = [];
    }
    const pageContext = this.state.context;
    const contextBlocks = [...(pageContext ? [contextForPrompt(pageContext)] : []), ...attached.map(formatItem)];
    const history = base.messages;
    const userMessage: ChatMessage = {
      role: 'user',
      content: contextBlocks.length ? `${content}\n\n[Context]\n${contextBlocks.join('\n\n')}` : content,
    };
    const pending: Conversation = {
      ...base,
      title: base.title || titleFrom(content),
      updatedAt: Date.now(),
      exchanges: [
        ...base.exchanges,
        {
          user: content,
          steps: [],
          context: pageContext ?? undefined,
          attachments: attached.map((i) => chipOf(i).label),
          origin: opts.origin,
          messagesBefore: history.length,
          model: this.state.model,
          mode: this.state.mode,
        },
      ],
    };
    const controller = new AbortController();
    this.abort = controller;
    this.set({ current: pending, live: [], attached: [], input: '' });

    let steps: Step[] = [];
    let added: ChatMessage[] = [];
    let usage: Conversation['exchanges'][number]['usage'];
    let error: string | undefined;
    try {
      const deps = await env.makeDeps({
        model: this.state.model,
        effort: this.state.effort,
        mode: this.state.mode,
        skill: this.state.skill,
        context: contextBlocks,
      });
      const result = await runAgent(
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
      added = result.added;
      usage = result.usage;
    } catch (e) {
      error = controller.signal.aborted ? 'Stopped.' : e instanceof Error ? e.message : String(e);
    }
    const exchanges = [...pending.exchanges];
    exchanges[exchanges.length - 1] = { ...exchanges[exchanges.length - 1], steps, error, usage };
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
