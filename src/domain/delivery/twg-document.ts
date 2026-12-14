/**
 * The Teamwork Graph copy of an approved version (ADR-0025, ADR-0012). It is rendered by the one
 * renderer every agent surface uses (`renderProcedure` → `toEnvelopeText`), so steps, teams, counts,
 * the version and the approver's role are the same as `skill.md` and the Rovo action. Names appear
 * only when the procedure's "Show names" setting is on: the caller passes the approver's name in
 * `RenderNames` (the M3-07 hook) and `showNames` in the options.
 *
 * One difference (BL-01 7655248047, the `graph:connector` data rule): decision-rule values (amounts,
 * thresholds, field values) are not published; a branch step reads "If a condition recorded in
 * Trodden holds". Pure.
 */
import { renderProcedure, toEnvelopeText, type ApprovedVersion, type RenderedProcedure, type RenderNames, type RenderOptions } from '../render/procedure';

export const REDACTED_CONDITION = 'a condition recorded in Trodden holds';

/** The model with every rule's text replaced; everything else untouched. */
export function redactConditions(m: RenderedProcedure): RenderedProcedure {
  return { ...m, steps: m.steps.map((s) => (s.condition === null ? s : { ...s, condition: REDACTED_CONDITION })) };
}

/** What the adapter publishes as one `atlassian:document`, without principals or sequence number. */
export interface TwgDocument {
  /** ADR-0006: the procedure ID, so every version upserts the same object. */
  readonly externalId: string;
  readonly displayName: string;
  readonly description: string;
  /** Markdown: a heading, then the envelope text, one line per paragraph. */
  readonly text: string;
  readonly version: number;
}

/** The markdown body: the title, then each envelope line as its own paragraph. */
export function documentText(m: RenderedProcedure): string {
  return [`# ${m.title} (v${m.version})`, ...toEnvelopeText(redactConditions(m)).split('\n')].join('\n\n');
}

export function twgDocument(procedureId: string, version: ApprovedVersion, names: RenderNames, opts: RenderOptions): TwgDocument {
  const m = renderProcedure(version, names, opts);
  return {
    externalId: procedureId,
    displayName: `${m.title} (v${m.version})`,
    description: `Approved procedure v${m.version} for ${m.title} (project ${m.projectKey}), from ${m.fromCases} resolved cases.`,
    text: documentText(m),
    version: m.version,
  };
}
