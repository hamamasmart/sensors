// Conversations are kept in the browser's localStorage, per Grafana user.

import type { ChatMessage, Step } from './agent';
import type { PageContext } from './context';
import type { Usage } from './stream';

export interface Exchange {
  user: string;
  steps: Step[];
  error?: string;
  /** Page context that was attached to this message. */
  context?: PageContext;
  /** Number of model messages before this exchange (used to retry it). */
  messagesBefore?: number;
  /** Labels of context items attached by Grafana/plugins. */
  attachments?: string[];
  /** Who opened the assistant with this message (SDK origin). */
  origin?: string;
  model?: string;
  mode?: string;
  usage?: Usage;
}

export interface Conversation {
  id: string;
  title: string;
  updatedAt: number;
  /** Messages sent to the model (without the system prompt). */
  messages: ChatMessage[];
  /** What the UI shows, one entry per user message. */
  exchanges: Exchange[];
}

export const MAX_CONVERSATIONS = 30;

const key = (login: string) => `grafana-assistant-app:conversations:${login}`;
// History saved before the plugin used the official ID.
const legacyKey = (login: string) => `hamama-assistant-app:conversations:${login}`;

export function newConversation(): Conversation {
  return { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, title: '', updatedAt: Date.now(), messages: [], exchanges: [] };
}

export function titleFrom(text: string): string {
  const oneLine = text.replace(/\s+/g, ' ').trim();
  return oneLine.length > 60 ? `${oneLine.slice(0, 57)}…` : oneLine;
}

export function loadConversations(login: string, storage: Storage = window.localStorage): Conversation[] {
  try {
    const legacy = storage.getItem(legacyKey(login));
    if (legacy !== null && storage.getItem(key(login)) === null) {
      storage.setItem(key(login), legacy);
      storage.removeItem(legacyKey(login));
    }
    const parsed = JSON.parse(storage.getItem(key(login)) ?? '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Saves the conversation (newest first, empty ones skipped) and returns the updated list. */
export function saveConversation(login: string, conversation: Conversation, storage: Storage = window.localStorage): Conversation[] {
  const others = loadConversations(login, storage).filter((c) => c.id !== conversation.id);
  const list = conversation.exchanges.length ? [conversation, ...others] : others;
  const trimmed = list.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_CONVERSATIONS);
  try {
    storage.setItem(key(login), JSON.stringify(trimmed));
  } catch {
    // Storage full: keep only this conversation.
    storage.setItem(key(login), JSON.stringify(conversation.exchanges.length ? [conversation] : []));
  }
  return trimmed;
}

export function deleteConversation(login: string, id: string, storage: Storage = window.localStorage): Conversation[] {
  const list = loadConversations(login, storage).filter((c) => c.id !== id);
  storage.setItem(key(login), JSON.stringify(list));
  return list;
}
