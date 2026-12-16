import { applyChunk, emptyTurn, parseArguments } from './stream';

const chunk = (delta: object) => ({ choices: [{ delta }] });

describe('applyChunk', () => {
  it('appends streamed text', () => {
    let turn = emptyTurn();
    for (const c of ['של', 'ום', ' world']) {
      turn = applyChunk(turn, chunk({ content: c }));
    }
    expect(turn).toEqual({ content: 'שלום world', toolCalls: [] });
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
