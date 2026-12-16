import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Observable } from 'rxjs';
import { resetChatStore } from '../../state/chatStore';
import { testIds } from '../testIds';
import { ChatView } from './ChatView';
import { resetAssistantCaches } from './useAssistant';

const fetchConfig = jest.fn();
const streamCompletion = jest.fn();
const listTools = jest.fn();
const callTool = jest.fn();
const userStorage = { getItem: jest.fn(async () => null), setItem: jest.fn(async () => {}) };

jest.mock('../../assistant/backendClient', () => ({
  fetchConfig: () => fetchConfig(),
  streamCompletion: (...args: unknown[]) => streamCompletion(...args),
}));

jest.mock('@grafana/llm', () => ({
  mcp: {
    useMCPClient: () => ({ enabled: true, client: { listTools, callTool } }),
    convertToolsToOpenAI: (tools: Array<{ name: string }>) => tools.map((t) => ({ type: 'function', function: { name: t.name } })),
  },
}));

jest.mock('@grafana/assistant', () => ({
  usePageContext: () => [],
  useQuestions: () => [{ prompt: 'Why is this panel empty?', title: 'Why is this panel empty?' }],
  usePageComponents: () => ({}),
}));

jest.mock('@grafana/data', () => ({
  ...jest.requireActual('@grafana/data'),
  useRestrictedGrafanaApis: () => ({}),
}));

jest.mock('@grafana/runtime', () => ({
  ...jest.requireActual('@grafana/runtime'),
  config: { bootData: { user: { login: 'alice', name: 'Alice Cohen', orgRole: 'Editor' } }, apps: {} },
  getAppEvents: () => ({ publish: jest.fn() }),
  getBackendSrv: () => ({ get: jest.fn().mockResolvedValue([{ type: 'grafana-postgresql-datasource' }]) }),
  usePluginUserStorage: () => userStorage,
  usePluginFunctions: () => ({ functions: [], isLoading: false }),
  locationService: {
    push: jest.fn(),
    getLocation: () => ({ pathname: '/d/u1', search: '' }),
    getLocationObservable: () => new Observable(() => {}),
  },
}));

const config = {
  configured: true,
  models: [
    { id: 'm1', label: 'Model One', reasoning: true },
    { id: 'm2', label: 'Model Two', reasoning: false },
  ],
  defaultModel: 'm1',
  efforts: ['none', 'low', 'medium', 'high'],
  defaultEffort: 'low',
  orgRules: 'Use Celsius.',
  isAdmin: false,
};

describe('ChatView', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.localStorage.clear();
    resetChatStore();
    resetAssistantCaches();
    fetchConfig.mockResolvedValue(config);
    listTools.mockResolvedValue({ tools: [{ name: 'query_sql' }, { name: 'query_prometheus' }] });
  });

  it('greets the user with page questions and suggestions', async () => {
    render(<ChatView variant="page" />);
    expect(await screen.findByText('Hi Alice, how can I help?')).toBeInTheDocument();
    expect(screen.getByText('Why is this panel empty?')).toBeInTheDocument();
  });

  it('answers with thinking, tools, the chosen model and usage', async () => {
    streamCompletion
      .mockImplementationOnce(async (_req, onUpdate) => {
        const turn = { content: '', reasoning: 'Check the DB.', toolCalls: [{ id: 'c1', type: 'function', function: { name: 'query_sql', arguments: '{"query":"select 1"}' } }] };
        onUpdate(turn);
        return turn;
      })
      .mockImplementationOnce(async (_req, onUpdate) => {
        const turn = { content: 'There are **10** sensors.', reasoning: '', toolCalls: [], usage: { promptTokens: 100, completionTokens: 20, cost: 0.0005 } };
        onUpdate(turn);
        return turn;
      });
    callTool.mockResolvedValue({ content: [{ type: 'text', text: '[{"count":10}]' }] });

    render(<ChatView variant="page" />);
    const input = await screen.findByTestId(testIds.chat.input);
    await waitFor(() => expect(input).not.toBeDisabled());
    fireEvent.change(input, { target: { value: 'How many sensors?' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(await screen.findByText('sensors.', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('Ran SQL query')).toBeInTheDocument();
    expect(screen.getByText(/Thought/)).toBeInTheDocument();
    expect(screen.getByText(/Model One · 120 tokens · \$0\.0005/)).toBeInTheDocument();

    const req = streamCompletion.mock.calls[0][0];
    expect(req.model).toBe('m1');
    expect(req.effort).toBe('low');
    expect(req.messages[0].role).toBe('system');
    expect(req.messages[0].content).toContain("Always reply in the language of the user's latest message");
    // Tools for data sources this Grafana doesn't have are left out.
    const toolNames = req.tools.map((t: { function: { name: string } }) => t.function.name);
    expect(toolNames).toContain('query_sql');
    expect(toolNames).not.toContain('query_prometheus');
    expect(toolNames).toContain('navigate_to');
  });

  it('opens with a request from openAssistant and sends it', async () => {
    streamCompletion.mockResolvedValue({ content: 'Done.', reasoning: '', toolCalls: [] });
    render(<ChatView variant="sidebar" request={{ requestId: 'x1', prompt: 'Summarize this dashboard', origin: 'test' }} />);
    expect(await screen.findByText('Done.')).toBeInTheDocument();
    expect(screen.getAllByText('Summarize this dashboard').length).toBeGreaterThan(0);
  });

  it('explains when the assistant is not configured', async () => {
    fetchConfig.mockResolvedValue({ ...config, configured: false });
    render(<ChatView variant="page" />);
    expect(await screen.findByText(/No model provider key is configured/)).toBeInTheDocument();
    expect(screen.getByTestId(testIds.chat.input)).toBeDisabled();
  });
});
