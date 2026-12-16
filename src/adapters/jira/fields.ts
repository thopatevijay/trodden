import { compareIds, parseFieldId, type FieldId } from '../../domain/ids';
import { asArray, asString, isRecord, JiraError, jiraJson, type JiraTransport } from './http';

/**
 * Candidate case attributes for decision rules (M2-02): Jira's own single-select, radio and number
 * custom fields, read from `GET /rest/api/3/field`. Values are option IDs or numbers, never names
 * (ADR-0024). Capped so search requests stay minimal (ADR-0020).
 */
export const ATTRIBUTE_FIELD_TYPES = [
  'com.atlassian.jira.plugin.system.customfieldtypes:select',
  'com.atlassian.jira.plugin.system.customfieldtypes:radiobuttons',
  'com.atlassian.jira.plugin.system.customfieldtypes:float',
] as const;
export const MAX_ATTRIBUTE_FIELDS = 50;

export async function attributeFields(transport: JiraTransport, max = MAX_ATTRIBUTE_FIELDS): Promise<FieldId[]> {
  const path = '/rest/api/3/field';
  const fields = await jiraJson(transport, { method: 'GET', path });
  if (!Array.isArray(fields)) throw new JiraError('bad_response', 200, path);
  return asArray(fields)
    .flatMap((f) => {
      if (!isRecord(f) || f.custom !== true || !isRecord(f.schema)) return [];
      const type = asString(f.schema.custom);
      const id = parseFieldId(asString(f.id));
      return id !== null && type !== null && (ATTRIBUTE_FIELD_TYPES as readonly string[]).includes(type) ? [id] : [];
    })
    .sort((a, b) => compareIds(a.replace('customfield_', ''), b.replace('customfield_', '')))
    .slice(0, max);
}

/** An attribute value as an ID or a number: `{ id }` options give the ID, numbers stay numbers. */
export function attributeValue(raw: unknown): string | number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (isRecord(raw)) return asString(raw.id);
  return null;
}

/** Field ID → name, as the transport's principal, for the given IDs (ADR-0024: names only at read time). */
export async function fieldNames(transport: JiraTransport, ids: readonly FieldId[]): Promise<Map<FieldId, string>> {
  const out = new Map<FieldId, string>();
  if (ids.length === 0) return out;
  const path = '/rest/api/3/field';
  const fields = await jiraJson(transport, { method: 'GET', path });
  if (!Array.isArray(fields)) throw new JiraError('bad_response', 200, path);
  for (const f of fields) {
    if (!isRecord(f)) continue;
    const id = parseFieldId(asString(f.id));
    const name = asString(f.name);
    if (id !== null && name !== null && ids.includes(id)) out.set(id, name.length > 120 ? `${name.slice(0, 119)}…` : name);
  }
  return out;
}

/** Names are capped at 120 characters (ADR-0012: untrusted text). */
const META_NAME_MAX = 120;
const capName = (s: string): string => (s.length > META_NAME_MAX ? `${s.slice(0, META_NAME_MAX - 1)}…` : s);

/** At most this many IDs per `field/search` call: one page (ADR-0020, design response to M3-11). */
export const FIELD_SEARCH_MAX_IDS = 50;

/**
 * Field ID → name for only the given IDs: `GET /rest/api/3/field/search?id=…`, as the transport's
 * principal ("Permission to access Jira"). 1 + k points instead of `GET /field`'s whole site (M3-11
 * measured 345, BL-01 7707285373). Read live on every call, so a renamed field shows its new name
 * on the next read. The answer is filtered to the requested IDs; IDs past the cap are not named.
 */
export async function fieldNamesByIds(transport: JiraTransport, ids: readonly FieldId[]): Promise<Map<FieldId, string>> {
  const out = new Map<FieldId, string>();
  const wanted = [...new Set(ids)].slice(0, FIELD_SEARCH_MAX_IDS);
  if (wanted.length === 0) return out;
  const query = [...wanted.map((id) => `id=${encodeURIComponent(id)}`), `maxResults=${wanted.length}`].join('&');
  const path = `/rest/api/3/field/search?${query}`;
  const body = await jiraJson(transport, { method: 'GET', path });
  if (!isRecord(body) || !Array.isArray(body.values)) throw new JiraError('bad_response', 200, '/rest/api/3/field/search');
  for (const f of body.values) {
    if (!isRecord(f)) continue;
    const id = parseFieldId(asString(f.id));
    const name = asString(f.name);
    if (id !== null && name !== null && wanted.includes(id)) out.set(id, capName(name));
  }
  return out;
}

/** Custom field types whose values are options (`allowedValues[]` of `{ id, value }`). */
const OPTION_FIELD_TYPES: readonly string[] = ['com.atlassian.jira.plugin.system.customfieldtypes:select', 'com.atlassian.jira.plugin.system.customfieldtypes:radiobuttons'];

/** The work type's field names, and option ID → name for its custom select and radio fields. */
export interface FieldMeta {
  readonly names: ReadonlyMap<FieldId, string>;
  readonly options: ReadonlyMap<FieldId, ReadonlyMap<string, string>>;
}

export const EMPTY_FIELD_META: FieldMeta = { names: new Map(), options: new Map() };

/**
 * `GET /rest/api/3/issue/createmeta/{projectId}/issuetypes/{issueTypeId}` as the transport's principal
 * (ADR-0031): names resolved at read time (ADR-0024), one call for field names and option names. It
 * needs Create permission on the work type; fields off the create screen are absent. Only the first
 * page (200 fields) is read: anything past it stays an ID.
 */
export async function fieldMeta(transport: JiraTransport, projectId: string, issueTypeId: string): Promise<FieldMeta> {
  const path = `/rest/api/3/issue/createmeta/${projectId}/issuetypes/${issueTypeId}?maxResults=200`;
  const body = await jiraJson(transport, { method: 'GET', path });
  if (!isRecord(body)) throw new JiraError('bad_response', 200, path);
  const names = new Map<FieldId, string>();
  const options = new Map<FieldId, Map<string, string>>();
  // The page lists its fields under `fields` (the Jira REST reference also shows `values`).
  for (const f of asArray(body.fields ?? body.values)) {
    if (!isRecord(f)) continue;
    const id = parseFieldId(asString(f.fieldId) ?? asString(f.key));
    const name = asString(f.name);
    if (id === null) continue;
    if (name !== null) names.set(id, capName(name));
    const type = isRecord(f.schema) ? asString(f.schema.custom) : null;
    if (type === null || !OPTION_FIELD_TYPES.includes(type)) continue;
    const byId = new Map<string, string>();
    for (const o of asArray(f.allowedValues)) {
      const optionId = isRecord(o) ? asString(o.id) : null;
      const value = isRecord(o) ? asString(o.value) : null;
      if (optionId !== null && value !== null) byId.set(optionId, capName(value));
    }
    options.set(id, byId);
  }
  return { names, options };
}

/** A custom field option's name by option ID, across the meta's option fields (option IDs are unique on a site). */
export function optionName(meta: FieldMeta, optionId: string): string | undefined {
  for (const byId of meta.options.values()) {
    const name = byId.get(optionId);
    if (name !== undefined) return name;
  }
  return undefined;
}
