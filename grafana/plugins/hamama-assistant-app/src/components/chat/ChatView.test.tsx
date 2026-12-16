import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Observable } from 'rxjs';
import { resetChatStore } from '../../state/chatStore';
import { testIds } from '../testIds';
import { ChatView } from './ChatView';
import { resetAssistantCaches } from './useAssistant';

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
  config: { bootData: { user: { login: 'alice', name: 'Alice Cohen', orgRole: 'Editor' } } },
  getAppEvents: () => ({ publish: jest.fn() }),
  getBackendSrv: () => ({ get: jest.fn().mockResolvedValue({ dashboard: { title: 'Avocado', panels: [] } }) }),
  locationService: {
    push: jest.fn(),
    getLocation: () => ({ pathname: '/d/u1', search: '' }),
    getLocationObservable: () => new Observable(() => {}),
  },
}));

const chunks = (...deltas: object[]) =>
  new Observable((sub) => {
    deltas.forEach((delta) => sub.next({ choices: [{ delta }] }));
    sub.complete();
  });

describe('ChatView', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.localStorage.clear();
    resetChatStore();
    resetAssistantCaches();
    health.mockResolvedValue({ configured: true, ok: true, models: { base: { ok: true }, large: { ok: true } } });
    listTools.mockResolvedValue({ tools: [{ name: 'query_sql' }] });
  });

  it('greets the user with suggestions', async () => {
    render(<ChatView variant="page" />);
    expect(await screen.findByText('Hi Alice, how can I help?')).toBeInTheDocument();
    expect(screen.getByText('Which sensors stopped reporting today?')).toBeInTheDocument();
  });

  it('answers a suggestion using a tool and saves the conversation', async () => {
    stream
      .mockReturnValueOnce(chunks({ tool_calls: [{ index: 0, id: 'c1', function: { name: 'query_sql', arguments: '{"query":"select 1"}' } }] }))
      .mockReturnValueOnce(chunks({ content: 'There are ' }, { content: '**10** sensors.' }));
    callTool.mockResolvedValue({ content: [{ type: 'text', text: '[{"count":10}]' }] });

    render(<ChatView variant="page" />);
    await waitFor(() => expect(screen.getByTestId(testIds.chat.input)).not.toBeDisabled());
    fireEvent.click(screen.getByText('Which sensors stopped reporting today?'));

    expect(await screen.findByText('sensors.', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('Ran SQL query')).toBeInTheDocument();
    expect(callTool).toHaveBeenCalledWith({ name: 'query_sql', arguments: { query: 'select 1' } }, undefined, expect.anything());
    expect(stream.mock.calls[0][0].messages[0].role).toBe('system');
    await waitFor(() =>
      expect(JSON.parse(window.localStorage.getItem('hamama-assistant-app:conversations:alice')!)).toHaveLength(1)
    );
  });

  it('shows the page context in the side chat', async () => {
    render(<ChatView variant="sidebar" />);
    expect(await screen.findByText('Avocado')).toBeInTheDocument();
    expect(screen.getByText('Summarize this dashboard')).toBeInTheDocument();
  });

  it('explains when the assistant is not available', async () => {
    health.mockResolvedValue({ configured: false, ok: false, error: 'No provider configured' });
    render(<ChatView variant="page" />);
    expect(await screen.findByText('No provider configured')).toBeInTheDocument();
    expect(screen.getByTestId(testIds.chat.input)).toBeDisabled();
  });
});
