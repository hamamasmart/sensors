// Connects the agent loop to the Grafana LLM app: model calls through
// llm.streamChatCompletions, tools through its MCP server.

import { llm, mcp } from '@grafana/llm';
import type { AgentDeps, ChatMessage, ToolResult } from './agent';
import { AssistantTurn, applyChunk, emptyTurn } from './stream';

type MCPClient = NonNullable<ReturnType<typeof mcp.useMCPClient>['client']>;
type OpenAITool = ReturnType<typeof mcp.convertToolsToOpenAI>[number];

export async function listTools(client: MCPClient): Promise<OpenAITool[]> {
  const { tools } = await client.listTools();
  return mcp.convertToolsToOpenAI(tools);
}

export function toolResultText(result: unknown): ToolResult {
  const r = result as { content?: Array<{ type?: string; text?: string }>; isError?: boolean };
  const text = (r.content ?? [])
    .map((c) => (c.type === 'text' && typeof c.text === 'string' ? c.text : JSON.stringify(c)))
    .join('\n');
  return { text: text || '(no output)', isError: Boolean(r.isError) };
}

export function createDeps(client: MCPClient, tools: OpenAITool[], model: llm.Model, systemPrompt: string): AgentDeps {
  return {
    complete: (messages: ChatMessage[], onUpdate: (turn: AssistantTurn) => void, signal: AbortSignal) =>
      new Promise<AssistantTurn>((resolve, reject) => {
        let turn = emptyTurn();
        const sub = llm
          .streamChatCompletions({
            model,
            messages: [{ role: 'system', content: systemPrompt }, ...messages] as llm.Message[],
            tools,
          })
          .subscribe({
            next: (chunk) => {
              turn = applyChunk(turn, chunk);
              onUpdate(turn);
            },
            error: (err) => reject(err instanceof Error ? err : new Error(String(err?.message ?? err))),
            complete: () => resolve(turn),
          });
        signal.addEventListener('abort', () => {
          sub.unsubscribe();
          reject(new DOMException('Stopped', 'AbortError'));
        });
      }),
    callTool: async (name, args, signal) => {
      const result = await client.callTool({ name, arguments: args }, undefined, { signal });
      return toolResultText(result);
    },
  };
}
