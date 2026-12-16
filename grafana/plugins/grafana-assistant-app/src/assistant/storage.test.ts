import { MAX_CONVERSATIONS, deleteConversation, loadConversations, newConversation, saveConversation, titleFrom } from './storage';

class MemoryStorage {
  private data = new Map<string, string>();
  get length() {
    return this.data.size;
  }
  clear() {
    this.data.clear();
  }
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  key(i: number) {
    return [...this.data.keys()][i] ?? null;
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
}

const withExchange = (title: string, updatedAt: number) => ({
  ...newConversation(),
  title,
  updatedAt,
  exchanges: [{ user: title, steps: [] }],
});

describe('storage', () => {
  it('saves newest first, per user, and skips empty conversations', () => {
    const s = new MemoryStorage() as unknown as Storage;
    const a = withExchange('a', 1);
    const b = withExchange('b', 2);
    saveConversation('alice', a, s);
    saveConversation('alice', b, s);
    saveConversation('alice', newConversation(), s);
    expect(loadConversations('alice', s).map((c) => c.title)).toEqual(['b', 'a']);
    expect(loadConversations('bob', s)).toEqual([]);

    saveConversation('alice', { ...a, updatedAt: 3 }, s);
    expect(loadConversations('alice', s).map((c) => c.title)).toEqual(['a', 'b']);
    expect(deleteConversation('alice', a.id, s).map((c) => c.title)).toEqual(['b']);
  });

  it(`keeps at most ${MAX_CONVERSATIONS} conversations`, () => {
    const s = new MemoryStorage() as unknown as Storage;
    for (let i = 0; i < MAX_CONVERSATIONS + 5; i++) {
      saveConversation('alice', withExchange(`c${i}`, i), s);
    }
    const list = loadConversations('alice', s);
    expect(list).toHaveLength(MAX_CONVERSATIONS);
    expect(list[0].title).toBe(`c${MAX_CONVERSATIONS + 4}`);
  });

  it('ignores corrupt data', () => {
    const s = new MemoryStorage() as unknown as Storage;
    s.setItem('grafana-assistant-app:conversations:alice', '{not json');
    expect(loadConversations('alice', s)).toEqual([]);
  });

  it('builds short single-line titles', () => {
    expect(titleFrom('  hello\n  world ')).toBe('hello world');
    expect(titleFrom('x'.repeat(100))).toHaveLength(58);
  });
});
