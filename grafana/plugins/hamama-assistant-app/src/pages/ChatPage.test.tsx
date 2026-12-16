import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Observable } from 'rxjs';
import ChatPage from './ChatPage';
import { testIds } from '../components/testIds';

const health = jest.fn();
const stream = jest.fn();
const listTools = jest.fn();
const callTool = jest.fn();

jest.mock('@grafana/llm', () => ({
  llm: {
    Model: { BASE: 'base', LARGE: 'large' },
    health: () => health(),
    streamChatCompletions: (req: unknown) => stream(req),
  },
  mcp: {
    useMCPClient: () => ({ enabled: true, client: { listTools, callTool } }),
    convertToolsToOpenAI: (tools: Array<{ name: string }>) => tools.map((t) => ({ type: 'function', function: { name: t.name } })),
  },
}));

jest.mock('@grafana/runtime', () => ({
  ...jest.requireActual('@grafana/runtime'),
  PluginPage: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  config: { bootData: { user: { login: 'alice', name: 'Alice', orgRole: 'Editor' } } },
}));

const chunks = (...deltas: object[]) =>
  new Observable((sub) => {
    deltas.forEach((delta) => sub.next({ choices: [{ delta }] }));
    sub.complete();
  });

describe('ChatPage', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    window.localStorage.clear();
    health.mockResolvedValue({ configured: true, ok: true, models: { base: { ok: true }, large: { ok: true } } });
    listTools.mockResolvedValue({ tools: [{ name: 'query_sql' }] });
  });

  it('shows the empty state', async () => {
    render(<ChatPage />);
    expect(await screen.findByText(/Ask about your sensors and dashboards/)).toBeInTheDocument();
  });

  it('warns when the LLM plugin is not configured', async () => {
    health.mockResolvedValue({ configured: false, ok: false, error: 'No provider configured' });
    render(<ChatPage />);
    expect(await screen.findByText('No provider configured')).toBeInTheDocument();
  });

  it('runs a tool and shows the answer', async () => {
    stream
      .mockReturnValueOnce(chunks({ tool_calls: [{ index: 0, id: 'c1', function: { name: 'query_sql', arguments: '{"query":"select 1"}' } }] }))
      .mockReturnValueOnce(chunks({ content: 'There are ' }, { content: '**10** sensors.' }));
    callTool.mockResolvedValue({ content: [{ type: 'text', text: '[{"count":10}]' }] });

    render(<ChatPage />);
    const input = await screen.findByTestId(testIds.chat.input);
    await waitFor(() => expect(input).not.toBeDisabled());
    fireEvent.change(input, { target: { value: 'How many sensors?' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(await screen.findByText('sensors.', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('query_sql')).toBeInTheDocument();
    expect(callTool).toHaveBeenCalledWith({ name: 'query_sql', arguments: { query: 'select 1' } }, undefined, expect.anything());
    // The system prompt goes first, then the conversation.
    expect(stream.mock.calls[0][0].messages[0].role).toBe('system');
    expect(stream.mock.calls[0][0].tools).toEqual([{ type: 'function', function: { name: 'query_sql' } }]);
    await waitFor(() => expect(JSON.parse(window.localStorage.getItem('hamama-assistant-app:conversations:alice')!)).toHaveLength(1));
  });
});
