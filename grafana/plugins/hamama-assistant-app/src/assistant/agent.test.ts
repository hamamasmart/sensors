import { AgentDeps, ChatMessage, MAX_TOOL_ROUNDS, Step, runAgent, truncate } from './agent';
import { AssistantTurn } from './stream';

const text = (content: string): AssistantTurn => ({ content, toolCalls: [] });
const call = (id: string, name: string, args = '{}'): AssistantTurn => ({
  content: '',
  toolCalls: [{ id, type: 'function', function: { name, arguments: args } }],
});

function deps(turns: AssistantTurn[], callTool: AgentDeps['callTool'] = async (name) => ({ text: `result of ${name}`, isError: false })) {
  const seen: ChatMessage[][] = [];
  const d: AgentDeps = {
    complete: async (messages, onUpdate) => {
      seen.push(messages);
      const turn = turns.shift() ?? text('done');
      onUpdate(turn);
      return turn;
    },
    callTool,
  };
  return { d, seen };
}

const user: ChatMessage[] = [{ role: 'user', content: 'How many sensors?' }];

describe('runAgent', () => {
  it('runs tools and feeds the results back until the model answers', async () => {
    const callTool = jest.fn(async () => ({ text: '[{"count":10}]', isError: false }));
    const { d, seen } = deps([call('c1', 'query_sql', '{"query":"select count(*) from sensors"}'), text('There are **10** sensors.')], callTool);
    let steps: Step[] = [];
    const added = await runAgent(user, d, (s) => (steps = s), new AbortController().signal);

    expect(callTool).toHaveBeenCalledWith('query_sql', { query: 'select count(*) from sensors' }, expect.any(AbortSignal));
    expect(added).toEqual([
      { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'query_sql', arguments: '{"query":"select count(*) from sensors"}' } }] },
      { role: 'tool', tool_call_id: 'c1', content: '[{"count":10}]' },
      { role: 'assistant', content: 'There are **10** sensors.' },
    ]);
    expect(seen[1]).toEqual([...user, added[0], added[1]]);
    expect(steps).toEqual([
      { kind: 'tool', id: 'c1', name: 'query_sql', args: '{"query":"select count(*) from sensors"}', status: 'done', result: '[{"count":10}]' },
      { kind: 'text', text: 'There are **10** sensors.' },
    ]);
  });

  it('reports tool errors to the model and keeps going', async () => {
    const callTool = jest
      .fn()
      .mockResolvedValueOnce({ text: "You don't have the Grafana permissions this tool needs: datasources:create.", isError: true })
      .mockRejectedValueOnce(new Error('network down'));
    const { d } = deps([call('c1', 'create_datasource'), call('c2', 'list_datasources'), text('I could not do that.')], callTool);
    let steps: Step[] = [];
    const added = await runAgent(user, d, (s) => (steps = s), new AbortController().signal);

    expect(added[1]).toEqual({ role: 'tool', tool_call_id: 'c1', content: "ERROR: You don't have the Grafana permissions this tool needs: datasources:create." });
    expect(added[3]).toEqual({ role: 'tool', tool_call_id: 'c2', content: 'ERROR: Tool call failed: network down' });
    expect(steps.filter((s) => s.kind === 'tool').map((s) => (s as { status: string }).status)).toEqual(['error', 'error']);
  });

  it('stops after the round limit', async () => {
    const turns = Array.from({ length: MAX_TOOL_ROUNDS + 5 }, (_, i) => call(`c${i}`, 'search_dashboards'));
    const callTool = jest.fn(async () => ({ text: '[]', isError: false }));
    const { d } = deps(turns, callTool);
    const added = await runAgent(user, d, () => {}, new AbortController().signal);

    expect(callTool).toHaveBeenCalledTimes(MAX_TOOL_ROUNDS);
    expect(added[added.length - 1]).toEqual({ role: 'assistant', content: expect.stringContaining(`${MAX_TOOL_ROUNDS} rounds`) });
  });

  it('rethrows when stopped during a tool call', async () => {
    const controller = new AbortController();
    const { d } = deps([call('c1', 'query_sql')], async () => {
      controller.abort();
      throw new Error('aborted');
    });
    await expect(runAgent(user, d, () => {}, controller.signal)).rejects.toThrow('aborted');
  });

  it('truncates large tool results', () => {
    expect(truncate('abcdef', 3)).toBe('abc\n…[truncated 3 characters]');
    expect(truncate('abc', 3)).toBe('abc');
  });
});
