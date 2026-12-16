// Inline generation for the @grafana/assistant SDK (useInlineAssistant,
// AITextArea, AITextInput in Grafana and other plugins). The SDK looks up a
// factory on window; we register it when the plugin is preloaded.

import { runAgent, ToolResult } from '../assistant/agent';
import { streamCompletion } from '../assistant/backendClient';
import type { ClientTool } from '../assistant/clientTools';

const FACTORY_KEY = '__grafanaAssistantInlineFactory__';
const INITIALIZER_KEY = '__grafanaAssistantInlineInitializer__';

/** A tool created with the SDK's createTool(). */
interface SdkTool {
  name: string;
  description: string;
  inputSchema?: Record<string, unknown>;
  invoke: (input: unknown, opts: { signal?: AbortSignal }) => Promise<unknown>;
}

export interface SendPromptOptions {
  prompt: string;
  systemPrompt?: string;
  tools?: SdkTool[];
  agentName?: string;
  agentId?: string;
  onStart?: () => void;
  onDelta?: (delta: string) => void;
  onComplete?: (text: string) => void;
  onError?: (err: Error) => void;
}

export interface InlineAssistant {
  sendPrompt(options: SendPromptOptions): Promise<void>;
  cancel(): void;
}

const DEFAULT_SYSTEM =
  'You are the Grafana Assistant generating text inline in a Grafana form. Return only the requested content: no preamble, no quotes, no Markdown fences unless asked. Match the language of the request.';

function toClientTool(t: SdkTool): ClientTool {
  return {
    definition: {
      type: 'function',
      function: { name: t.name, description: t.description, parameters: t.inputSchema ?? { type: 'object', properties: {} } },
    },
    run: async (args, signal): Promise<ToolResult> => {
      try {
        const out = await t.invoke(args, { signal });
        return { text: typeof out === 'string' ? out : JSON.stringify(out), isError: false };
      } catch (e) {
        return { text: e instanceof Error ? e.message : String(e), isError: true };
      }
    },
  };
}

/** Creates an inline assistant for one caller (origin). */
export function createInlineAssistant(_origin: string): InlineAssistant {
  let controller: AbortController | null = null;
  return {
    async sendPrompt(options) {
      controller?.abort();
      const current = new AbortController();
      controller = current;
      const tools = (options.tools ?? []).map(toClientTool);
      let emitted = '';
      try {
        options.onStart?.();
        const result = await runAgent(
          [{ role: 'user', content: options.prompt }],
          {
            complete: (messages, onUpdate, signal) =>
              streamCompletion(
                {
                  effort: 'none',
                  messages: [{ role: 'system', content: options.systemPrompt ?? DEFAULT_SYSTEM }, ...messages],
                  tools: tools.map((t) => t.definition),
                },
                (turn) => {
                  // Stream only the final text (tool rounds have no content).
                  if (turn.content.startsWith(emitted) && turn.content.length > emitted.length) {
                    options.onDelta?.(turn.content.slice(emitted.length));
                    emitted = turn.content;
                  }
                  onUpdate(turn);
                },
                signal
              ),
            callTool: async (name, args, signal) =>
              tools.find((t) => t.definition.function.name === name)?.run(args, signal) ?? { text: `Unknown tool ${name}`, isError: true },
          },
          () => {},
          current.signal
        );
        const last = [...result.added].reverse().find((m) => m.role === 'assistant' && m.content);
        options.onComplete?.(last && 'content' in last ? last.content : emitted);
      } catch (e) {
        if (!current.signal.aborted) {
          options.onError?.(e instanceof Error ? e : new Error(String(e)));
        }
      }
    },
    cancel() {
      controller?.abort();
    },
  };
}

/** Registers the factory/initializer globals the SDK uses. Safe to call more than once. */
export function registerInlineAssistant() {
  const w = window as unknown as Record<string, unknown>;
  const factory = async (origin: string) => createInlineAssistant(origin);
  if (!w[FACTORY_KEY]) {
    w[FACTORY_KEY] = factory;
  }
  if (!w[INITIALIZER_KEY]) {
    w[INITIALIZER_KEY] = async () => {
      if (!w[FACTORY_KEY]) {
        w[FACTORY_KEY] = factory;
      }
    };
  }
}
