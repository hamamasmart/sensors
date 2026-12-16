// Reassembles a streamed chat completion (OpenAI-style chunks, as relayed by
// the Grafana LLM app) into the assistant's text and tool calls.

export interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export interface AssistantTurn {
  content: string;
  toolCalls: ToolCall[];
}

interface ToolCallDelta {
  index?: number;
  id?: string;
  type?: string;
  function?: { name?: string; arguments?: string };
}

interface Delta {
  content?: string | null;
  tool_calls?: ToolCallDelta[];
}

export function emptyTurn(): AssistantTurn {
  return { content: '', toolCalls: [] };
}

/**
 * Applies one streamed chunk to the turn so far. Text is appended. Tool calls
 * arrive in fragments keyed by `index`: the first fragment carries the id and
 * name, later ones append to the JSON arguments.
 */
export function applyChunk(turn: AssistantTurn, chunk: unknown): AssistantTurn {
  const delta = (chunk as { choices?: Array<{ delta?: Delta }> })?.choices?.[0]?.delta;
  if (!delta) {
    return turn;
  }
  let { content, toolCalls } = turn;
  if (typeof delta.content === 'string') {
    content += delta.content;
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
  return { content, toolCalls };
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
