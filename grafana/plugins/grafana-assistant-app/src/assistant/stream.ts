// Reassembles a streamed chat completion (OpenAI-style chunks from our
// backend / OpenRouter) into the assistant's text, reasoning and tool calls.

export interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export interface Usage {
  promptTokens: number;
  completionTokens: number;
  reasoningTokens?: number;
  /** Cost in USD, when the provider reports it (OpenRouter does). */
  cost?: number;
}

export interface AssistantTurn {
  content: string;
  /** The model's reasoning ("thinking"), if the model streams it. */
  reasoning: string;
  toolCalls: ToolCall[];
  usage?: Usage;
}

interface ToolCallDelta {
  index?: number;
  id?: string;
  type?: string;
  function?: { name?: string; arguments?: string };
}

interface Delta {
  content?: string | null;
  reasoning?: string | null;
  tool_calls?: ToolCallDelta[];
}

interface Chunk {
  choices?: Array<{ delta?: Delta }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    cost?: number;
    completion_tokens_details?: { reasoning_tokens?: number };
  };
}

export function emptyTurn(): AssistantTurn {
  return { content: '', reasoning: '', toolCalls: [] };
}

/**
 * Applies one streamed chunk to the turn so far. Text and reasoning are
 * appended. Tool calls arrive in fragments keyed by `index`: the first fragment
 * carries the id and name, later ones append to the JSON arguments. The last
 * chunk usually carries the usage.
 */
export function applyChunk(turn: AssistantTurn, chunk: unknown): AssistantTurn {
  const c = chunk as Chunk | undefined;
  let next = turn;
  const u = c?.usage;
  if (u) {
    next = {
      ...next,
      usage: {
        promptTokens: u.prompt_tokens ?? 0,
        completionTokens: u.completion_tokens ?? 0,
        reasoningTokens: u.completion_tokens_details?.reasoning_tokens,
        cost: u.cost,
      },
    };
  }
  const delta = c?.choices?.[0]?.delta;
  if (!delta) {
    return next;
  }
  let { content, reasoning, toolCalls } = next;
  if (typeof delta.content === 'string') {
    content += delta.content;
  }
  if (typeof delta.reasoning === 'string') {
    reasoning += delta.reasoning;
  }
  for (const d of delta.tool_calls ?? []) {
    const index = d.index ?? toolCalls.length;
    const existing = toolCalls[index];
    const merged: ToolCall = {
      id: d.id ?? existing?.id ?? '',
      type: 'function',
      function: {
        // The name arrives whole in the first fragment of a call.
        name: existing?.function.name || d.function?.name || '',
        arguments: (existing?.function.arguments ?? '') + (d.function?.arguments ?? ''),
      },
    };
    toolCalls = [...toolCalls];
    toolCalls[index] = merged;
  }
  return { ...next, content, reasoning, toolCalls };
}

/** Parses tool call arguments, treating empty or invalid JSON as no arguments. */
export function parseArguments(raw: string): Record<string, unknown> {
  if (!raw.trim()) {
    return {};
  }
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Splits a Server-Sent Events byte stream into `data:` payloads. Feed it text
 * as it arrives; it returns the complete events and keeps the remainder.
 */
export class SSEParser {
  private buffer = '';

  push(text: string): string[] {
    this.buffer += text;
    const events: string[] = [];
    let idx: number;
    while ((idx = this.buffer.search(/\r?\n\r?\n/)) !== -1) {
      const raw = this.buffer.slice(0, idx);
      this.buffer = this.buffer.slice(idx).replace(/^\r?\n\r?\n/, '');
      const data = raw
        .split(/\r?\n/)
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trimStart())
        .join('\n');
      if (data) {
        events.push(data);
      }
    }
    return events;
  }
}
