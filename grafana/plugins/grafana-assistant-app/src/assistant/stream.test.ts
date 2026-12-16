import { SSEParser, applyChunk, emptyTurn, parseArguments } from './stream';

const chunk = (delta: object) => ({ choices: [{ delta }] });

describe('applyChunk', () => {
  it('appends streamed text', () => {
    let turn = emptyTurn();
    for (const c of ['של', 'ום', ' world']) {
      turn = applyChunk(turn, chunk({ content: c }));
    }
    expect(turn).toEqual({ content: 'שלום world', reasoning: '', toolCalls: [] });
  });

  it('reassembles tool calls streamed in fragments', () => {
    let turn = emptyTurn();
    turn = applyChunk(turn, chunk({ tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'query_sql', arguments: '' } }] }));
    turn = applyChunk(turn, chunk({ tool_calls: [{ index: 0, function: { arguments: '{"query":' } }] }));
    turn = applyChunk(turn, chunk({ tool_calls: [{ index: 0, function: { arguments: '"select 1"}' } }] }));
    turn = applyChunk(turn, chunk({ tool_calls: [{ index: 1, id: 'call_2', function: { name: 'list_datasources', arguments: '{}' } }] }));
    expect(turn.toolCalls).toEqual([
      { id: 'call_1', type: 'function', function: { name: 'query_sql', arguments: '{"query":"select 1"}' } },
      { id: 'call_2', type: 'function', function: { name: 'list_datasources', arguments: '{}' } },
    ]);
  });

  it('ignores chunks without a delta', () => {
    const turn = applyChunk(emptyTurn(), { choices: [] });
    expect(turn).toEqual(emptyTurn());
    expect(applyChunk(turn, undefined)).toBe(turn);
  });
});

describe('parseArguments', () => {
  it('parses JSON objects', () => {
    expect(parseArguments('{"uid":"abc","limit":5}')).toEqual({ uid: 'abc', limit: 5 });
  });
  it('treats empty, invalid or non-object JSON as no arguments', () => {
    expect(parseArguments('')).toEqual({});
    expect(parseArguments('{oops')).toEqual({});
    expect(parseArguments('[1,2]')).toEqual({});
  });
});

describe('reasoning and usage', () => {
  it('collects reasoning separately from content', () => {
    let turn = emptyTurn();
    turn = applyChunk(turn, chunk({ reasoning: 'Let me ' }));
    turn = applyChunk(turn, chunk({ reasoning: 'think.', content: '' }));
    turn = applyChunk(turn, chunk({ content: 'Answer' }));
    expect(turn.reasoning).toBe('Let me think.');
    expect(turn.content).toBe('Answer');
  });
  it('reads usage and cost from the final chunk', () => {
    const turn = applyChunk(emptyTurn(), {
      choices: [],
      usage: { prompt_tokens: 10, completion_tokens: 5, cost: 0.0012, completion_tokens_details: { reasoning_tokens: 3 } },
    });
    expect(turn.usage).toEqual({ promptTokens: 10, completionTokens: 5, reasoningTokens: 3, cost: 0.0012 });
  });
});

describe('SSEParser', () => {
  it('splits events across chunk boundaries', () => {
    const p = new SSEParser();
    expect(p.push('data: {"a":1}\n\ndata: {"b"')).toEqual(['{"a":1}']);
    expect(p.push(':2}\n\ndata: [DONE]\n\n')).toEqual(['{"b":2}', '[DONE]']);
    expect(p.push(': keep-alive\n\n')).toEqual([]);
  });
});
