import { createInlineAssistant, registerInlineAssistant } from './inline';

jest.mock('../assistant/backendClient', () => ({
  streamCompletion: jest.fn(async (req: { tools?: unknown[]; messages: Array<{ role: string }> }, onUpdate: (t: unknown) => void) => {
    const hasToolResult = req.messages.some((m) => m.role === 'tool');
    if (req.tools?.length && !hasToolResult) {
      const turn = { content: '', reasoning: '', toolCalls: [{ id: 't1', type: 'function', function: { name: 'lookup', arguments: '{"q":"x"}' } }] };
      onUpdate(turn);
      return turn;
    }
    for (const content of ['Hel', 'Hello']) {
      onUpdate({ content, reasoning: '', toolCalls: [] });
    }
    return { content: 'Hello', reasoning: '', toolCalls: [] };
  }),
}));

describe('inline assistant', () => {
  it('registers the globals the SDK looks up', async () => {
    registerInlineAssistant();
    const w = window as unknown as Record<string, unknown>;
    expect(typeof w.__grafanaAssistantInlineFactory__).toBe('function');
    expect(typeof w.__grafanaAssistantInlineInitializer__).toBe('function');
    const assistant = await (w.__grafanaAssistantInlineFactory__ as (o: string) => Promise<unknown>)('test');
    expect(assistant).toHaveProperty('sendPrompt');
  });

  it('streams deltas and completes', async () => {
    const deltas: string[] = [];
    const onComplete = jest.fn();
    await createInlineAssistant('test').sendPrompt({ prompt: 'Say hello', onDelta: (d) => deltas.push(d), onComplete });
    expect(deltas.join('')).toBe('Hello');
    expect(onComplete).toHaveBeenCalledWith('Hello');
  });

  it('runs tools passed by the caller', async () => {
    const invoke = jest.fn(async () => 'found');
    const onComplete = jest.fn();
    await createInlineAssistant('test').sendPrompt({
      prompt: 'Look up x',
      tools: [{ name: 'lookup', description: 'Look up', invoke }],
      onComplete,
    });
    expect(invoke).toHaveBeenCalledWith({ q: 'x' }, expect.anything());
    expect(onComplete).toHaveBeenCalledWith('Hello');
  });
});
