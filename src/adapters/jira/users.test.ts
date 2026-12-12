import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { lookupNames, stripUsers, toAccountRef, type UsersTransport } from './users';

const fixture = (p: string): unknown => (JSON.parse(readFileSync(p, 'utf8')) as { body: unknown }).body;
const PII_KEYS = ['emailAddress', 'displayName', 'avatarUrls', 'timeZone', 'self'];

/** Every object carrying `accountId` (a user object), anywhere in the value. */
function users(v: unknown, out: Record<string, unknown>[] = []): Record<string, unknown>[] {
  if (Array.isArray(v)) v.forEach((x) => users(x, out));
  else if (typeof v === 'object' && v !== null) {
    if ('accountId' in v) out.push(v as Record<string, unknown>);
    Object.values(v).forEach((x) => users(x, out));
  }
  return out;
}

function keysDeep(v: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(v)) v.forEach((x) => keysDeep(x, out));
  else if (typeof v === 'object' && v !== null) for (const [k, x] of Object.entries(v)) (out.add(k), keysDeep(x, out));
  return out;
}

describe('users at the boundary (ADR-0026): account IDs only', () => {
  it('reduces a user object to { accountId }', () => {
    expect(toAccountRef({ accountId: 'acc-01', displayName: 'Dana', emailAddress: 'x@example.com', avatarUrls: {} })).toEqual({ accountId: 'acc-01' });
    expect(toAccountRef({ displayName: 'no id' })).toBeNull();
    expect(toAccountRef('acc-01')).toBeNull();
  });

  it.each([
    'fixtures/jira/P2-bulkfetch-wide-default.json', // changelog authors
    'fixtures/jira/P4-comments-endpoint.json', // comment authors
    'fixtures/jira/P7-project-without-browse-as-site-admin.json', // project lead
  ])('strips every user object in recorded %s', (path) => {
    const raw = fixture(path);
    expect([...keysDeep(raw)].some((k) => PII_KEYS.includes(k))).toBe(true); // the recording really has them
    expect(users(raw).length).toBeGreaterThan(0);
    const stripped = stripUsers(raw);
    const found = users(stripped);
    expect(found.length).toBe(users(raw).length);
    for (const u of found) expect(Object.keys(u)).toEqual(['accountId']);
    expect(JSON.stringify(stripped)).not.toMatch(/emailAddress|"timeZone"|User acc-/);
  });
});

describe('lookupNames: read-time names, as the user, never stored', () => {
  it('batches account IDs and returns names in memory', async () => {
    const calls: string[][] = [];
    const transport: UsersTransport = (ids) => {
      calls.push([...ids]);
      return Promise.resolve({ status: 200, json: () => Promise.resolve({ values: ids.map((id) => ({ accountId: id, displayName: `Name ${id}`, emailAddress: 'x@example.com' })) }) });
    };
    const ids = Array.from({ length: 120 }, (_, i) => `acc-${i}`);
    const names = await lookupNames([...ids, 'erased', ''], { transport });
    expect(calls.map((c) => c.length)).toEqual([50, 50, 20]);
    expect(names.size).toBe(120);
    expect(names.get('acc-7')).toBe('Name acc-7');
    expect(names.has('erased')).toBe(false);
  });

  it('fails soft: an error or timeout gives no names (the UI then shows roles)', async () => {
    const lines: string[] = [];
    const failing: UsersTransport = () => Promise.resolve({ status: 500, json: () => Promise.resolve({}) });
    expect((await lookupNames(['acc-1'], { transport: failing, log: (l) => lines.push(l) })).size).toBe(0);
    const hanging: UsersTransport = () => new Promise(() => {});
    expect((await lookupNames(['acc-1'], { transport: hanging, timeoutMs: 10, log: (l) => lines.push(l) })).size).toBe(0);
    expect(lines.map((l) => (JSON.parse(l) as { code: string }).code)).toEqual(['HTTP_500', 'TIMEOUT']);
  });
});
