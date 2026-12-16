import { compareIds, parseFieldId, type FieldId } from '../../domain/ids';
import { asArray, asString, isRecord, JiraError, jiraJson, type JiraTransport } from './http';

/**
 * Fields that may hold a project's team (ADR-0033): custom single select and radio buttons. Their values
 * are option IDs, which the collector, ADR-0027's majority rule and ADR-0031's create-metadata naming
 * already handle. Multi-select, checkboxes, labels, user pickers, Atlassian Teams and cascading selects
 * are refused.
 */
export const TEAM_FIELD_TYPES: readonly string[] = ['com.atlassian.jira.plugin.system.customfieldtypes:select', 'com.atlassian.jira.plugin.system.customfieldtypes:radiobuttons'];

/** An allowed field: its ID, and its name as the reader sees it now (untrusted text, never stored). */
export interface TeamFieldOption {
  readonly id: FieldId;
  readonly name: string;
}

export const TEAM_FIELD_NAME_MAX = 120;
/** A site has a few hundred fields; the select is capped so the page stays small. */
export const MAX_TEAM_FIELD_OPTIONS = 200;

const capName = (s: string): string => (s.length > TEAM_FIELD_NAME_MAX ? `${s.slice(0, TEAM_FIELD_NAME_MAX - 1)}…` : s);

/**
 * The site's allowed team fields, as the transport's principal, from one `GET /rest/api/3/field`, sorted
 * by name then ID, at most `max`. Only the team-field setting (owner path) calls this, never an agent read or a
 * discovery case (ADR-0033, ADR-0020's design response).
 */
export async function teamFieldOptions(transport: JiraTransport, max = MAX_TEAM_FIELD_OPTIONS): Promise<TeamFieldOption[]> {
  const path = '/rest/api/3/field';
  const fields = await jiraJson(transport, { method: 'GET', path });
  if (!Array.isArray(fields)) throw new JiraError('bad_response', 200, path);
  return asArray(fields)
    .flatMap((f): TeamFieldOption[] => {
      if (!isRecord(f) || f.custom !== true || !isRecord(f.schema)) return [];
      const type = asString(f.schema.custom);
      const id = parseFieldId(asString(f.id));
      const name = asString(f.name);
      return id !== null && name !== null && type !== null && TEAM_FIELD_TYPES.includes(type) ? [{ id, name: capName(name) }] : [];
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'en') || compareIds(a.id.replace('customfield_', ''), b.id.replace('customfield_', '')))
    .slice(0, max);
}
