import { describe, expect, it } from 'vitest';
import {
  adoptCase,
  claimCase,
  getLatestSample,
  getSample,
  heartbeat,
  insertSample,
  isSampleProject,
  listCases,
  listObjects,
  markCaseDone,
  markObjectRemoved,
  reclaimCase,
  recordObject,
  removedObjectIds,
  sampleTeamField,
  setCaseIssue,
  setStepsDone,
  transitionSample,
} from './sample';
import { sqliteDb } from './sqlite.testkit';

const base = { projectId: '10300', projectKey: 'TROD', state: 'schema' as const, total: 52, groundTruth: 'gt', schemaJson: null, createdBy: 'acc-1', now: 1000 };

describe('sampleTeamField (ADR-0031)', () => {
  const schema = {
    v: 1,
    projectId: '10300',
    projectKey: 'TROD',
    issueTypeId: '10205',
    otherIssueTypeId: '10002',
    fields: { amount: { id: 'customfield_1', options: {} }, accountType: { id: 'customfield_2', options: { Enterprise: '1' } }, team: { id: 'customfield_3', options: { Support: '2' } } },
    statusIds: { received: '1', check: '2', financeApproval: '3', legalCheck: '4', issueRefund: '5', done: '6' },
    workflowName: 'Trodden sample workflow (TROD)',
    schemeId: '10204',
    currency: 'USD',
  };

  it("is the sample schema's Team field for the sample project, and null for any other project", async () => {
    const { driver } = sqliteDb();
    await insertSample({ ...base, schemaJson: JSON.stringify(schema) }, { driver });
    expect(await sampleTeamField('10300', { driver })).toBe('customfield_3');
    expect(await sampleTeamField('10301', { driver })).toBeNull();
    await transitionSample('10300', { from: ['schema'], to: 'removed', now: 2 }, { driver });
    expect(await sampleTeamField('10300', { driver })).toBeNull();
  });

  it('a missing, unparseable or mismatched schema means no team field', async () => {
    for (const schemaJson of [null, '{not json', JSON.stringify({ ...schema, projectId: '99999' }), JSON.stringify({ ...schema, fields: { ...schema.fields, team: { id: 'Team', options: {} } } })]) {
      const { driver } = sqliteDb();
      await insertSample({ ...base, schemaJson }, { driver });
      expect(await sampleTeamField('10300', { driver })).toBeNull();
    }
  });
});

describe('sample rows (real SQL engine)', () => {
  it('inserts once; compare-and-set moves state only from the expected states', async () => {
    const { driver } = sqliteDb();
    expect(await insertSample(base, { driver })).toBe(true);
    expect(await insertSample(base, { driver })).toBe(false);
    expect(await transitionSample('10300', { from: ['ready'], to: 'removing', now: 2 }, { driver })).toBe(false);
    expect(await transitionSample('10300', { from: ['schema'], to: 'seeding', now: 2 }, { driver })).toBe(true);
    expect(await transitionSample('10300', { from: ['schema'], to: 'seeding', now: 3 }, { driver })).toBe(false);
    expect(await transitionSample('10300', { from: ['seeding'], to: 'failed', errorCode: 'rate_limited', now: 4 }, { driver })).toBe(true);
    expect(await transitionSample('10300', { from: ['failed'], to: 'seeding', bumpGeneration: true, now: 5 }, { driver })).toBe(true);
    const row = await getSample('10300', { driver });
    expect(row).toMatchObject({ state: 'seeding', generation: 2, errorCode: null, updatedAt: 5, total: 52 });
    await heartbeat('10300', 17, 6, { driver });
    expect(await getSample('10300', { driver })).toMatchObject({ seedIndex: 17, updatedAt: 6 });
    expect(await isSampleProject('10300', { driver })).toBe(true);
    await transitionSample('10300', { from: ['seeding'], to: 'removed', now: 7 }, { driver });
    expect(await isSampleProject('10300', { driver })).toBe(false);
    expect((await getLatestSample({ driver }))?.state).toBe('removed');
  });

  it('a seed index is claimed once; a dead claim is taken over by one caller only', async () => {
    const { driver } = sqliteDb();
    expect(await claimCase('10300', 4, 1, 10, { driver })).toBe(true);
    expect(await claimCase('10300', 4, 1, 11, { driver })).toBe(false);
    expect(await reclaimCase('10300', 4, 1, 2, 12, { driver })).toBe(true);
    expect(await reclaimCase('10300', 4, 1, 2, 12, { driver })).toBe(false);
    await setCaseIssue('10300', 4, '70004', 0, { driver });
    expect(await reclaimCase('10300', 4, 2, 3, 13, { driver })).toBe(false);
    await setStepsDone('10300', 4, 3, { driver });
    await setStepsDone('10300', 4, 2, { driver });
    await markCaseDone('10300', 4, 14, { driver });
    await adoptCase('10300', 9, '70009', 5, true, 15, { driver });
    expect(await listCases('10300', { driver })).toEqual([
      { seedIndex: 4, issueId: '70004', stepsDone: 3, claimedGen: 2, done: true },
      { seedIndex: 9, issueId: '70009', stepsDone: 5, claimedGen: 1, done: true },
    ]);
  });

  it('records objects once and marks removals idempotently', async () => {
    const { driver } = sqliteDb();
    await recordObject('10300', 'field', 'customfield_10900', 1, { driver });
    await recordObject('10300', 'field', 'customfield_10900', 2, { driver });
    await recordObject('10300', 'project', '10300', 3, { driver });
    await markObjectRemoved('10300', 'field', 'customfield_10900', 4, { driver });
    await markObjectRemoved('10300', 'field', 'customfield_10900', 5, { driver });
    expect(await listObjects('10300', { driver })).toEqual([
      { kind: 'field', objectId: 'customfield_10900', removed: true },
      { kind: 'project', objectId: '10300', removed: false },
    ]);
    expect(await removedObjectIds('field', { driver })).toEqual(new Set(['customfield_10900']));
  });
});
