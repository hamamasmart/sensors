// The assistant's tool loop: ask the model, run the tools it calls, feed the
// results back, until it answers in text or the round limit is reached.
// Transport (model streaming, tool calls) is injected so it can be tested.

import { AssistantTurn, ToolCall, Usage, parseArguments } from './stream';

export type ChatMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string; tool_calls?: ToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string };

export interface ToolResult {
  text: string;
  isError: boolean;
}

export interface AgentDeps {
  /** Streams one completion; calls onUpdate with the turn so far and resolves with the final turn. */
  complete: (messages: ChatMessage[], onUpdate: (turn: AssistantTurn) => void, signal: AbortSignal) => Promise<AssistantTurn>;
  callTool: (name: string, args: Record<string, unknown>, signal: AbortSignal) => Promise<ToolResult>;
  /** Called after each tool call (e.g. to open a dashboard the tool created). */
  afterTool?: (name: string, result: ToolResult) => void;
}

/** What the UI shows: thinking, assistant text and the tool steps in between. */
export type Step =
  | { kind: 'thinking'; text: string; durationMs?: number }
  | { kind: 'text'; text: string }
  | { kind: 'tool'; id: string; name: string; args: string; status: 'running' | 'done' | 'error'; result?: string };

export interface AgentResult {
  added: ChatMessage[];
  usage: Usage;
}

export const MAX_TOOL_ROUNDS = 25;
// Tool results can be large (dashboards, query rows); cap what goes back to the model.
export const MAX_TOOL_RESULT_CHARS = 20000;

export function truncate(text: string, max = MAX_TOOL_RESULT_CHARS): string {
  return text.length <= max ? text : `${text.slice(0, max)}\n…[truncated ${text.length - max} characters]`;
}

function addUsage(a: Usage, b?: Usage): Usage {
  if (!b) {
    return a;
  }
  return {
    promptTokens: a.promptTokens + b.promptTokens,
    completionTokens: a.completionTokens + b.completionTokens,
    reasoningTokens: (a.reasoningTokens ?? 0) + (b.reasoningTokens ?? 0),
    cost: a.cost === undefined && b.cost === undefined ? undefined : (a.cost ?? 0) + (b.cost ?? 0),
  };
}

/**
 * Runs the loop for the conversation in `messages` (ending with the user's
 * message). Returns the messages to append and the total usage. `onSteps`
 * receives the steps of this reply as they change.
 */
export async function runAgent(
  messages: ChatMessage[],
  deps: AgentDeps,
  onSteps: (steps: Step[]) => void,
  signal: AbortSignal,
  now: () => number = Date.now
): Promise<AgentResult> {
  const added: ChatMessage[] = [];
  const steps: Step[] = [];
  let usage: Usage = { promptTokens: 0, completionTokens: 0 };
  const emit = () => onSteps(steps.map((s) => ({ ...s })));

  for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
    const start = now();
    let thinkingIndex = -1;
    let thinkingEnd: number | undefined;
    const textIndex = steps.push({ kind: 'text', text: '' }) - 1;
    const sync = (turn: AssistantTurn) => {
      if (turn.reasoning && thinkingIndex === -1) {
        // Thinking goes before this round's text.
        steps.splice(textIndex, 0, { kind: 'thinking', text: '' });
        thinkingIndex = textIndex;
      }
      const tIdx = thinkingIndex === -1 ? textIndex : textIndex + 1;
      if (thinkingIndex !== -1) {
        if (turn.content && thinkingEnd === undefined) {
          thinkingEnd = now();
        }
        steps[thinkingIndex] = { kind: 'thinking', text: turn.reasoning, durationMs: (thinkingEnd ?? now()) - start };
      }
      steps[tIdx] = { kind: 'text', text: turn.content };
    };
    const turn = await deps.complete(
      [...messages, ...added],
      (partial) => {
        sync(partial);
        emit();
      },
      signal
    );
    sync(turn);
    usage = addUsage(usage, turn.usage);
    const tIdx = thinkingIndex === -1 ? textIndex : textIndex + 1;
    const calls = turn.toolCalls.filter((c) => c.function.name);
    added.push({ role: 'assistant', content: turn.content, ...(calls.length ? { tool_calls: calls } : {}) });
    if (!turn.content) {
      steps.splice(tIdx, 1);
    }
    emit();
    if (calls.length === 0) {
      return { added, usage };
    }
    if (round === MAX_TOOL_ROUNDS) {
      break;
    }
    for (const call of calls) {
      const step: Step = { kind: 'tool', id: call.id, name: call.function.name, args: call.function.arguments, status: 'running' };
      const stepIndex = steps.push(step) - 1;
      emit();
      let result: ToolResult;
      try {
        result = await deps.callTool(call.function.name, parseArguments(call.function.arguments), signal);
      } catch (e) {
        if (signal.aborted) {
          throw e;
        }
        result = { text: `Tool call failed: ${e instanceof Error ? e.message : String(e)}`, isError: true };
      }
      steps[stepIndex] = { ...step, status: result.isError ? 'error' : 'done', result: result.text };
      emit();
      deps.afterTool?.(call.function.name, result);
      added.push({ role: 'tool', tool_call_id: call.id, content: truncate(result.isError ? `ERROR: ${result.text}` : result.text) });
    }
  }
  const note = `I stopped after ${MAX_TOOL_ROUNDS} rounds of tool calls without a final answer. Try a narrower question.`;
  steps.push({ kind: 'text', text: note });
  emit();
  added.push({ role: 'assistant', content: note });
  return { added, usage };
}
