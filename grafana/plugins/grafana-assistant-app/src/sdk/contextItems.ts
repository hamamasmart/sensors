// Context items from the @grafana/assistant SDK (createAssistantContextItem),
// sent by Grafana and other plugins when they open the assistant.

import type { ChatContextItem } from '@grafana/assistant';

export type { ChatContextItem };

export interface ContextChip {
  id: string;
  label: string;
  icon?: string;
  img?: string;
}

export function chipOf(item: ChatContextItem): ContextChip {
  const n = item.node;
  return { id: n.id, label: n.title || n.name || 'Context', icon: n.icon, img: n.img };
}

function json(v: unknown): string {
  try {
    return JSON.stringify(v, null, 2);
  } catch {
    return String(v);
  }
}

/** Formats one context item for the model, using the SDK's own formatter when present. */
export function formatItem(item: ChatContextItem): string {
  const data = item.node.data as { formatForLLM?: () => { type?: string; data?: unknown } } | undefined;
  let formatted: { type?: string; data?: unknown } | undefined;
  if (data && typeof data.formatForLLM === 'function') {
    try {
      formatted = data.formatForLLM();
    } catch {
      formatted = undefined;
    }
  }
  const payload = formatted ?? (data as { type?: string; data?: unknown } | undefined);
  const kind = payload?.type ? ` (${payload.type})` : '';
  return `### ${chipOf(item).label}${kind}\n${json(payload?.data ?? payload ?? {})}`;
}

/** Merges context items, keeping the first of each id. */
export function mergeItems(a: ChatContextItem[], b: ChatContextItem[]): ChatContextItem[] {
  const seen = new Set(a.map((i) => i.node.id));
  return [...a, ...b.filter((i) => !seen.has(i.node.id))];
}
