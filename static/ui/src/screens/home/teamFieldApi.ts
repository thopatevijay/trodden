import type { NotFound } from '../../api';

/**
 * The project's team field (ADR-0033): the shapes `teamField.get`, `teamField.options` and `teamField.set`
 * return (src/handlers/resolvers/teamField.ts). Field names are untrusted text: rendered as text, never
 * as HTML (ADR-0012).
 */
export type TeamFieldSource = 'setting' | 'sample' | 'none';

export interface TeamFieldView {
  readonly ok: true;
  readonly fieldId: string | null;
  readonly source: TeamFieldSource;
  readonly defaultFieldId: string | null;
  readonly canChange: boolean;
}

export interface TeamFieldOption {
  readonly id: string;
  readonly name: string;
}

export type TeamFieldOptions = { readonly ok: true; readonly fields: readonly TeamFieldOption[] };
export type TeamFieldBad = { readonly ok: false; readonly error: 'bad_request'; readonly reason: 'bad_setting' | 'bad_field_type' };

export interface TeamFieldApi {
  get(): Promise<TeamFieldView | NotFound>;
  /** Owner path only: a project admin or a procedure owner; anyone else gets not_found. */
  options(): Promise<TeamFieldOptions | NotFound>;
  /** `null` clears the setting (back to the sample default, or none). */
  set(fieldId: string | null): Promise<TeamFieldView | TeamFieldBad | NotFound>;
}

export const isTeamFieldView = (r: unknown): r is TeamFieldView => typeof r === 'object' && r !== null && (r as { ok?: unknown }).ok === true && 'source' in r;
