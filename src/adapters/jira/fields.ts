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
