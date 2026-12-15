import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { stripUsers, toAccountRef } from '../jira/users';
import { appendAudit } from './audit';
import { MIGRATIONS } from './migrations';
import { eraseAccounts, listStoredAccounts } from './privacy';
import { sqliteDb } from './sqlite.testkit';

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

describe('schema stores account IDs only (ADR-0026)', () => {
  it('no table has an email column', () => {
    for (const m of MIGRATIONS) expect(m.sql, m.id).not.toMatch(/email/i);
  });
});

describe('append-only exception is confined to privacy.ts (ADR-0026 note)', () => {
  it('only src/adapters/sql/privacy.ts updates or deletes audit rows or rewrites versions', () => {
    const offenders = files('src')
      .filter((p) => p.endsWith('.ts') && !p.endsWith('.test.ts') && !p.includes('testkit') && p !== join('src', 'adapters', 'sql', 'privacy.ts') && p !== join('src', 'adapters', 'sql', 'twg.ts'))
      .filter((p) => /(update\s+`?(audit|version)`?\s|delete\s+from\s+`?audit`?)/i.test(readFileSync(p, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('the other UPDATE on version is twg.ts setting only twg_status and twg_reason (ADR-0025)', () => {
    const sets = [...readFileSync(join('src', 'adapters', 'sql', 'twg.ts'), 'utf8').matchAll(/UPDATE version SET (.*?) WHERE/g)].map((m) => m[1] ?? '');
    expect(sets).toHaveLength(2);
    for (const set of sets) expect(set.split(',').map((c) => c.split('=')[0]?.trim())).toEqual(['twg_status', 'twg_reason']);
  });
});

describe('no user details reach the SQL adapters', () => {
  it('recorded user objects, once stripped, put only account IDs into SQL statements and values', async () => {
    const body = (JSON.parse(readFileSync('fixtures/jira/P2-bulkfetch-wide-default.json', 'utf8')) as { body: { issueChangeLogs: { changeHistories: { author: unknown }[] }[] } }).body;
    const authors = body.issueChangeLogs.flatMap((l) => l.changeHistories.map((h) => h.author));
    const raw = JSON.stringify(authors);
    expect(raw).toMatch(/emailAddress|displayName|avatarUrls/);
    const t = sqliteDb();
    const refs = (stripUsers(authors) as unknown[]).map(toAccountRef).filter((r) => r !== null);
    let i = 0;
    for (const ref of refs.slice(0, 5)) {
      await appendAudit({ kind: 'agent_read', idemKey: `agent_read:v-1:${ref.accountId}:${i++}`, actorAccountId: ref.accountId, procedureId: 'proc-1', versionN: 1, data: {} }, { driver: t.driver });
    }
    await listStoredAccounts('', 90, { driver: t.driver });
    await eraseAccounts([refs[0]!.accountId], { driver: t.driver });
    const sent = JSON.stringify(t.statements);
    for (const k of ['emailAddress', 'displayName', 'avatarUrls', 'REDACTED-EMAIL', 'User acc-']) expect(sent).not.toContain(k);
    expect(t.statements.length).toBeGreaterThan(5);
  });
});
