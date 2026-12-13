/**
 * The sample's Jira schema, as IDs (ADR-0024): stored in `sample.schema_json` and, for adopt after a
 * reinstall, in the project entity property `trodden.sample`. A property is user-editable data, so
 * it is parsed and checked here before use, never trusted (ADR-0012).
 */
import { SAMPLE_ACTIVITIES, type SampleActivity } from './refund-ground-truth';

export interface FieldRef {
  readonly id: string;
  /** Option value → option ID (select fields only). */
  readonly options: Readonly<Record<string, string>>;
}

export interface SampleSchema {
  readonly v: 1;
  readonly projectId: string;
  readonly projectKey: string;
  readonly issueTypeId: string;
  /** The project's default work type (Task): the second work type, with no procedure. */
  readonly otherIssueTypeId: string;
  readonly fields: { readonly amount: FieldRef; readonly accountType: FieldRef; readonly team: FieldRef };
  readonly statusIds: Readonly<Record<SampleActivity, string>>;
  readonly workflowName: string;
  readonly schemeId: string;
  /** Currency of Amount (ADR-0018): field metadata, never part of the value. */
  readonly currency: 'USD';
}

/** Global transitions into each status; the IDs are set in the workflow we create. */
export const TRANSITION_IDS: Readonly<Record<SampleActivity, string>> = Object.fromEntries(
  SAMPLE_ACTIVITIES.map((a, i) => [a, String(11 + i * 10)]),
) as Record<SampleActivity, string>;

const JIRA_ID = /^[0-9]{1,18}$/;
const FIELD_ID = /^customfield_[0-9]{1,18}$/;
const KEY = /^[A-Z][A-Z0-9]{1,9}$/;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isId = (v: unknown): v is string => typeof v === 'string' && JIRA_ID.test(v);

function parseField(v: unknown): FieldRef | null {
  if (!isRecord(v) || typeof v.id !== 'string' || !FIELD_ID.test(v.id) || !isRecord(v.options)) return null;
  const options: Record<string, string> = {};
  for (const [name, id] of Object.entries(v.options)) {
    if (!isId(id) || name.length > 64) return null;
    options[name] = id;
  }
  return { id: v.id, options };
}

function parseStatuses(v: unknown): Record<SampleActivity, string> | null {
  if (!isRecord(v)) return null;
  const out: Partial<Record<SampleActivity, string>> = {};
  for (const a of SAMPLE_ACTIVITIES) {
    const id = v[a];
    if (!isId(id)) return null;
    out[a] = id;
  }
  return out as Record<SampleActivity, string>;
}

/** A checked schema, or `null` when anything is missing or not an ID. */
export function parseSampleSchema(raw: unknown): SampleSchema | null {
  if (!isRecord(raw) || raw.v !== 1 || !isRecord(raw.fields)) return null;
  const { projectId, projectKey, issueTypeId, otherIssueTypeId, workflowName, schemeId } = raw;
  if (!isId(projectId) || typeof projectKey !== 'string' || !KEY.test(projectKey) || !isId(issueTypeId) || !isId(otherIssueTypeId) || !isId(schemeId)) return null;
  if (typeof workflowName !== 'string' || workflowName.length === 0 || workflowName.length > 255) return null;
  const amount = parseField(raw.fields.amount);
  const accountType = parseField(raw.fields.accountType);
  const team = parseField(raw.fields.team);
  const statusIds = parseStatuses(raw.statusIds);
  if (amount === null || accountType === null || team === null || statusIds === null) return null;
  return { v: 1, projectId, projectKey, issueTypeId, otherIssueTypeId, fields: { amount, accountType, team }, statusIds, workflowName, schemeId, currency: 'USD' };
}

/** Maps a Jira status ID back to the sample activity it stands for. */
export function activityOfStatus(schema: SampleSchema, statusId: string | null): SampleActivity | null {
  return SAMPLE_ACTIVITIES.find((a) => schema.statusIds[a] === statusId) ?? null;
}

/** Kinds of Jira objects a sample records for removal, in teardown order (M0-02 "Teardown"). */
export const OBJECT_KINDS = ['project', 'workflowscheme', 'workflow', 'status', 'issuetypescreenscheme', 'screenscheme', 'screen', 'issuetypescheme', 'issuetype', 'field'] as const;
export type ObjectKind = (typeof OBJECT_KINDS)[number];

export interface SampleObject {
  readonly kind: ObjectKind;
  readonly id: string;
}

/**
 * The project entity property `trodden.sample`: written right after the project is created (objects
 * so far, no schema) and again when the schema is complete. A reinstall adopts a project whose
 * property has a schema, and can remove any tagged project from its recorded objects.
 */
export interface SampleProperty {
  readonly v: 1;
  readonly projectId: string;
  readonly projectKey: string;
  readonly schema: SampleSchema | null;
  readonly objects: readonly SampleObject[];
}

const OBJECT_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** A checked property, or `null`. The schema must belong to the same project. */
export function parseSampleProperty(raw: unknown): SampleProperty | null {
  if (!isRecord(raw) || raw.v !== 1 || !isId(raw.projectId) || typeof raw.projectKey !== 'string' || !KEY.test(raw.projectKey) || !Array.isArray(raw.objects)) return null;
  const objects: SampleObject[] = [];
  for (const o of raw.objects.slice(0, 200)) {
    if (!isRecord(o) || typeof o.id !== 'string' || !OBJECT_ID.test(o.id) || !(OBJECT_KINDS as readonly unknown[]).includes(o.kind)) return null;
    objects.push({ kind: o.kind as ObjectKind, id: o.id });
  }
  const schema = raw.schema === null || raw.schema === undefined ? null : parseSampleSchema(raw.schema);
  if (schema !== null && (schema.projectId !== raw.projectId || schema.projectKey !== raw.projectKey)) return null;
  return { v: 1, projectId: raw.projectId, projectKey: raw.projectKey, schema, objects };
}
