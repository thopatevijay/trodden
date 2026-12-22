import {
  addFieldsToScreens,
  addIssueTypeToProject,
  assignWorkflowScheme,
  doneResolutionId,
  ensureField,
  ensureIssueType,
  ensureStatuses,
  ensureWorkflow,
  ensureWorkflowScheme,
  projectScreens,
  setProjectProperty,
  type AdminTransport,
  type EnsuredField,
} from '../../adapters/jira/admin';
import { listObjects, recordObject, removedObjectIds, setSchema } from '../../adapters/sql/sample';
import { PROJECT_PROPERTY, SAMPLE_WORK_TYPE } from '../../domain/sample/plan';
import { ACCOUNT_TYPES, SAMPLE_ACTIVITIES, SAMPLE_STATUSES, SAMPLE_TEAMS, type SampleActivity } from '../../domain/sample/refund-ground-truth';
import { OBJECT_KINDS, TRANSITION_IDS, type ObjectKind, type SampleObject, type SampleProperty, type SampleSchema } from '../../domain/sample/schema';
import type { SampleDeps } from './deps';

/**
 * Builds the sample's Jira schema as the clicking admin (ADR-0021, M0-02 Plan A): fields, screens,
 * work type, statuses, workflow and scheme. Every object is looked up before it is created and
 * recorded the moment it exists, so a run cut short by the resolver deadline resumes cleanly and
 * "Remove sample" knows exactly what to delete.
 */

export class DeadlineError extends Error {
  constructor() {
    super('schema deadline reached');
    this.name = 'DeadlineError';
  }
}

export const workflowNameFor = (key: string): string => `Trodden sample workflow (${key})`;
export const schemeNameFor = (key: string): string => `Trodden sample workflow scheme (${key})`;

interface Ctx {
  readonly deps: SampleDeps;
  readonly t: AdminTransport;
  readonly projectId: string;
  readonly key: string;
  readonly deadline: number;
}

function check(c: Ctx): void {
  if (c.deps.now() > c.deadline) throw new DeadlineError();
}

async function record(c: Ctx, kind: ObjectKind, id: string, created = true): Promise<void> {
  if (created) await recordObject(c.projectId, kind, id, c.deps.now(), c.deps.sql);
}

/** Writes the project property (objects so far, and the schema when complete). */
export async function writeProperty(deps: SampleDeps, t: AdminTransport, projectId: string, key: string, schema: SampleSchema | null): Promise<void> {
  const rows = await listObjects(projectId, deps.sql);
  const objects: SampleObject[] = rows.filter((r) => (OBJECT_KINDS as readonly string[]).includes(r.kind)).map((r) => ({ kind: r.kind as ObjectKind, id: r.objectId }));
  const value: SampleProperty = { v: 1, projectId, projectKey: key, schema, objects };
  await setProjectProperty(t, projectId, PROJECT_PROPERTY, value);
}

async function fields(c: Ctx): Promise<{ amount: EnsuredField; accountType: EnsuredField; team: EnsuredField }> {
  const exclude = await removedObjectIds('field', c.deps.sql);
  const amount = await ensureField(c.t, { name: 'Amount', kind: 'number', options: [] }, exclude);
  await record(c, 'field', amount.id, amount.created);
  const accountType = await ensureField(c.t, { name: 'Account type', kind: 'select', options: ACCOUNT_TYPES }, exclude);
  await record(c, 'field', accountType.id, accountType.created);
  const team = await ensureField(c.t, { name: 'Team', kind: 'select', options: SAMPLE_TEAMS }, exclude);
  await record(c, 'field', team.id, team.created);
  return { amount, accountType, team };
}

/** Fields on the project's screens (S3), then the work type in its issue type scheme (S4). */
async function screensAndType(c: Ctx, fieldIds: readonly string[]): Promise<{ issueTypeId: string; otherIssueTypeId: string }> {
  const schemes = await projectScreens(c.t, c.projectId, c.key);
  if (schemes.issueTypeScreenSchemeId !== null) await record(c, 'issuetypescreenscheme', schemes.issueTypeScreenSchemeId);
  for (const id of schemes.screenSchemeIds) await record(c, 'screenscheme', id);
  if (schemes.screenSchemeIds.length > 0) for (const id of schemes.screenIds) await record(c, 'screen', id);
  await addFieldsToScreens(c.t, schemes.screenIds, fieldIds);
  check(c);
  const type = await ensureIssueType(c.t, SAMPLE_WORK_TYPE);
  await record(c, 'issuetype', type.id, type.created);
  const scheme = await addIssueTypeToProject(c.t, c.projectId, c.key, type.id);
  if (scheme.own) await record(c, 'issuetypescheme', scheme.schemeId);
  return { issueTypeId: type.id, otherIssueTypeId: scheme.defaultIssueTypeId };
}

/** Statuses (A1), the workflow (A2), its scheme (A3) and the assignment, read back (A4). */
async function workflow(c: Ctx, issueTypeId: string): Promise<{ statusIds: Record<SampleActivity, string>; schemeId: string; workflowName: string }> {
  const specs = SAMPLE_ACTIVITIES.map((a) => SAMPLE_STATUSES[a]);
  // Only statuses this sample recorded as created may be reused; never one Trodden didn't create.
  const owned = new Set((await listObjects(c.projectId, c.deps.sql)).filter((o) => o.kind === 'status' && !o.removed).map((o) => o.objectId));
  const statuses = await ensureStatuses(c.t, specs, { owned, suffix: c.key });
  const statusIds = {} as Record<SampleActivity, string>;
  for (const [i, a] of SAMPLE_ACTIVITIES.entries()) {
    const s = statuses[i];
    if (s === undefined) throw new Error('status missing');
    statusIds[a] = s.id;
    await record(c, 'status', s.id, s.created);
  }
  check(c);
  const resolutionId = await doneResolutionId(c.t);
  const wf = await ensureWorkflow(
    c.t,
    workflowNameFor(c.key),
    statuses.map((s, i) => {
      const a = SAMPLE_ACTIVITIES[i] as SampleActivity;
      return { id: s.id, name: s.name, owned: s.created || owned.has(s.id), category: s.category, transitionId: TRANSITION_IDS[a], resolves: a === 'done' };
    }),
    resolutionId,
  );
  await record(c, 'workflow', wf.id, wf.created);
  check(c);
  // The workflow's own name (`… (TROD) 2` when a leftover on other statuses holds the first one, ADR-0021 2026-12-22).
  const scheme = await ensureWorkflowScheme(c.t, schemeNameFor(c.key), wf.name, issueTypeId);
  await record(c, 'workflowscheme', scheme.id, scheme.created);
  await assignWorkflowScheme(c.t, c.projectId, scheme.id);
  return { statusIds, schemeId: scheme.id, workflowName: wf.name };
}

const optionsOf = (f: EnsuredField): Record<string, string> => ({ ...f.options });

/** The whole schema; idempotent, so `resume` simply runs it again. Stored in SQL and on the project. */
export async function ensureSampleSchema(deps: SampleDeps, projectId: string, key: string, deadline: number): Promise<SampleSchema> {
  const c: Ctx = { deps, t: deps.user, projectId, key, deadline };
  const f = await fields(c);
  check(c);
  const types = await screensAndType(c, [f.amount.id, f.accountType.id, f.team.id]);
  check(c);
  const wf = await workflow(c, types.issueTypeId);
  const schema: SampleSchema = {
    v: 1,
    projectId,
    projectKey: key,
    issueTypeId: types.issueTypeId,
    otherIssueTypeId: types.otherIssueTypeId,
    fields: { amount: { id: f.amount.id, options: {} }, accountType: { id: f.accountType.id, options: optionsOf(f.accountType) }, team: { id: f.team.id, options: optionsOf(f.team) } },
    statusIds: wf.statusIds,
    workflowName: wf.workflowName,
    schemeId: wf.schemeId,
    currency: 'USD',
  };
  await writeProperty(deps, deps.user, projectId, key, schema);
  await setSchema(projectId, JSON.stringify(schema), deps.now(), deps.sql);
  return schema;
}
