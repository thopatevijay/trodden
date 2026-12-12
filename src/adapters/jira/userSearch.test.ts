import { describe, expect, it } from 'vitest';
import type { ProjectId } from '../../domain/ids';
import { replay } from './replay';
import { searchAssignable } from './userSearch';

const P = '10214' as ProjectId;

describe('searchAssignable (recorded user/assignable/search as the user)', () => {
  it('keeps only active human accounts, with account ID and display name; asks for the context project', async () => {
    const t = replay(() => 'M2-08-user-assignable-search.json');
    const users = await searchAssignable(t, P, '  fin ');
    expect(users).toHaveLength(8);
    expect(users.every((u) => /^acc-\d+$/.test(u.accountId) && u.displayName.startsWith('User acc-'))).toBe(true);
    expect(t.calls[0]?.path).toBe('/rest/api/3/user/assignable/search?project=10214&maxResults=20&query=fin');
  });

  it('no match gives an empty list; an empty query lists without a query parameter', async () => {
    expect(await searchAssignable(replay(() => 'M2-08-user-assignable-search-empty.json'), P, 'zzzz')).toEqual([]);
    const t = replay(() => 'M2-08-user-assignable-search.json');
    await searchAssignable(t, P, '');
    expect(t.calls[0]?.path).toBe('/rest/api/3/user/assignable/search?project=10214&maxResults=20');
  });
});
