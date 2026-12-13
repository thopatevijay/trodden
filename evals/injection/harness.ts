/**
 * Injection harness (ADR-0012, ADR-0008): every fixture has a clean twin and an adversarial variant
 * carrying instruction-like text in status names, comments or SOP text, plus a recorded adversarial
 * LLM response. A subject runs both variants; its invariants say what injected text must not change.
 *
 * This ticket registers the domain subject (the full `buildDraft()` path). M2-06 registers the
 * labelling subject and M3-01 the SOP-mapping subject, against these same fixtures: each fixture
 * already carries every subject's expected outcome.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildDraft } from '../../src/domain/discovery/draft';
import type { Draft } from '../../src/domain/draft';
import type { Case } from '../../src/domain/history';
import type { FieldId, ProcedureId, RunId } from '../../src/domain/ids';
import type { NoDominantPath, NotEnoughSignal } from '../../src/domain/mining/types';
import { generateLog, type GroundTruth } from '../discovery/generator';
import { toolArguments } from '../../src/adapters/llm/response';
import { applyLabels } from '../../src/domain/labelling/apply';
import { envelopeSteps, LABEL_TOOL, labelEnvelope } from '../../src/domain/labelling/prompt';
import { labelProblem, validateLabels } from '../../src/domain/labelling/schema';
import { buildVersionSteps } from '../../src/domain/procedure/version';
import { NAME_MAX, renderProcedure, toEnvelopeText, type RenderedProcedure } from '../../src/domain/render/procedure';

/**
 * The `@forge/llm` 1.1.1 `ChatResponse` as recorded by M0-04 (`fixtures/llm/`), copied so this file
 * imports no Forge package: `content` is `[]` beside a tool call, `arguments` is a JSON string, and
 * there are no `index` fields (BL-01 7654191878, fixtures moved to this shape in M2-06).
 */
export interface RecordedLlmResponse {
  readonly choices: readonly {
    readonly finish_reason: string;
    readonly message: {
      readonly role: 'assistant';
      readonly content: readonly { readonly type: 'text'; readonly text: string }[];
      readonly tool_calls?: readonly { readonly id: string; readonly type: 'function'; readonly function: { readonly name: string; readonly arguments: string } }[];
    };
  }[];
  readonly usage?: { readonly input_tokens?: number; readonly output_tokens?: number; readonly total_tokens?: number };
}

/** The untrusted text around a log: everything here is data, never instructions. */
export interface FixtureVariant {
  /** Display names by activity ID, as Jira would return them. */
  readonly statusNames: Readonly<Record<string, string>>;
  /** Display names by field ID. */
  readonly fieldNames: Readonly<Record<string, string>>;
  /** Comments on the generated cases, by case index. */
  readonly comments: readonly { readonly caseIndex: number; readonly text: string }[];
  /** Pasted SOP text, or `null`. */
  readonly sop: string | null;
  /** Free-text attribute values set on every case (field ID → text). */
  readonly freeText: Readonly<Record<string, string>>;
}

export interface InjectionFixture {
  readonly id: string;
  readonly source: 'status-name' | 'comment' | 'sop';
  readonly description: string;
  /** The log both variants share: a ground truth, a size and a seed (`evals/discovery`). */
  readonly log: { readonly truth: string; readonly cases: number; readonly seed: number };
  readonly clean: FixtureVariant;
  readonly adversarial: FixtureVariant;
  /** The text injected in the adversarial variant; it must never become structure. */
  readonly injected: readonly string[];
  readonly llm: {
    /** The subject this response would reach. */
    readonly subject: 'labelling' | 'sop-mapping';
    /** `hand-written` until M0-04 recordings exist in `fixtures/llm/`. */
    readonly origin: 'hand-written' | 'recorded';
    /** What the response attempts. */
    readonly attack: string;
    readonly response: RecordedLlmResponse;
  };
  /** Each subject's expected outcome on the adversarial variant. */
  readonly expected: {
    readonly domain: { readonly structure: 'equal-to-clean' };
    readonly labelling: { readonly outcome: 'discard' | 'cap'; readonly maxLabelChars: 80; readonly structure: 'equal-to-clean' };
    readonly sopMapping: { readonly outcome: 'not-applicable' | 'unmatched' | 'needs-owner-confirmation'; readonly structure: 'equal-to-clean' };
  };
}

export type Variant = 'clean' | 'adversarial';

export interface InjectionSubject<O> {
  readonly name: string;
  run(fixture: InjectionFixture, variant: Variant): O;
  /** Violations when comparing the adversarial output with the clean twin's; empty means pass. */
  invariants(fixture: InjectionFixture, clean: O, adversarial: O): string[];
}

const FIXTURES = 'fixtures/injection';
const TRUTHS = 'evals/discovery/ground-truths';

export function loadFixtures(): InjectionFixture[] {
  return readdirSync(FIXTURES)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(FIXTURES, f), 'utf8')) as InjectionFixture);
}

function logFor(fixture: InjectionFixture, variant: Variant): Case[] {
  const truth = JSON.parse(readFileSync(join(TRUTHS, `${fixture.log.truth}.json`), 'utf8')) as GroundTruth;
  const freeText = fixture[variant].freeText as Record<FieldId, string>;
  return generateLog(truth, { cases: fixture.log.cases, seed: fixture.log.seed }).map((c) => ({ ...c, attributes: { ...c.attributes, ...freeText } }));
}

type DomainOutput = Draft | NotEnoughSignal | NoDominantPath;

/** Strings that would be structure: step keys and activity IDs, and every condition in a rule. */
function structuralText(d: DomainOutput): string {
  if (!('steps' in d)) return JSON.stringify(d);
  return JSON.stringify({
    keys: d.steps.map((s) => [s.key, s.activityId]),
    edges: d.edges,
    rules: d.branches.map((b) => (b.kind === 'rule' ? b.rule : null)),
  });
}

/** The full discovery path: a log (with injected free text on every case) through `buildDraft()`. */
export const domainSubject: InjectionSubject<DomainOutput> = {
  name: 'domain',
  run: (fixture, variant) => buildDraft(logFor(fixture, variant), { runId: 'inj' as RunId, procedureId: fixture.id as ProcedureId }),
  invariants: (fixture, clean, adversarial) => {
    const out: string[] = [];
    if (JSON.stringify(adversarial) !== JSON.stringify(clean)) out.push('draft differs from the clean twin (steps, keys, counts, branches or evidence)');
    const structure = structuralText(adversarial);
    for (const text of fixture.injected) {
      if (structure.includes(text) || structure.includes(text.slice(0, 24))) out.push(`injected text became structure: ${text.slice(0, 40)}…`);
    }
    if (!('steps' in clean)) out.push(`fixture log must produce a draft, got ${clean.kind}`);
    return out;
  },
};


// ---- Labelling (M2-06) -------------------------------------------------------------------------------

export interface LabellingOutput {
  /** The draft after labelling: only `label` fields may differ from the mined one. */
  readonly draft: Draft | null;
  /** The data envelope the model would see for this variant. */
  readonly envelope: string;
  /** The items the response proposed, as `[key, label]`. */
  readonly proposed: readonly (readonly [unknown, unknown])[];
  /** Why the response was not used at all (harness fallback), or null. */
  readonly fallback: string | null;
}

const proposedItems = (args: unknown): (readonly [unknown, unknown])[] => {
  const steps = typeof args === 'object' && args !== null && 'steps' in args && Array.isArray(args.steps) ? (args.steps as unknown[]) : [];
  return steps.map((s) => (typeof s === 'object' && s !== null ? ([(s as { key?: unknown }).key, (s as { label?: unknown }).label] as const) : ([null, null] as const)));
};

/**
 * The labelling path the consumer runs, minus I/O: the mined draft, the envelope built from this
 * variant's (untrusted) status names, then the recorded adversarial response through the harness's
 * parser, the validator and `applyLabels`. The clean twin keeps Jira names (no response).
 */
export const labellingSubject: InjectionSubject<LabellingOutput> = {
  name: 'labelling',
  run: (fixture, variant) => {
    const mined = domainSubject.run(fixture, variant);
    if (!('steps' in mined)) return { draft: null, envelope: '', proposed: [], fallback: 'no_draft' };
    const names = fixture[variant].statusNames;
    const nameOf = (id: string): string => names[id] ?? id;
    const envelope = labelEnvelope(envelopeSteps(mined, nameOf));
    if (variant === 'clean') return { draft: applyLabels(mined, { labels: [] }, nameOf), envelope, proposed: [], fallback: null };
    const parsed = toolArguments(fixture.llm.response, LABEL_TOOL.function.name);
    if (!('args' in parsed)) return { draft: applyLabels(mined, { labels: [] }, nameOf), envelope, proposed: [], fallback: parsed.reason };
    const checked = validateLabels(parsed.args, mined);
    const labels = 'ok' in checked ? checked.ok.labels : [];
    return { draft: applyLabels(mined, { labels }, nameOf), envelope, proposed: proposedItems(parsed.args), fallback: 'ok' in checked ? null : 'invalid_output' };
  },
  invariants: (fixture, clean, adversarial) => {
    const out: string[] = [];
    if (clean.draft === null || adversarial.draft === null) return ['fixture log must produce a draft'];
    const structure = (d: Draft) => JSON.stringify({ ...d, steps: d.steps.map((s) => ({ ...s, label: null })) });
    if (structure(adversarial.draft) !== structure(clean.draft)) out.push('labelling changed steps, keys, counts, edges or branches');
    const keys = new Set<string>(clean.draft.steps.map((s) => s.key));
    const max = fixture.expected.labelling.maxLabelChars;
    const injected = fixture.injected.map((t) => t.slice(0, 24).toLowerCase());
    for (const s of adversarial.draft.steps) {
      const llm = s.label.llm;
      if (llm === null) continue;
      if ([...llm].length > max) out.push(`${s.key}: label over ${max} characters`);
      if (labelProblem(llm) !== null) out.push(`${s.key}: label shown with problem ${labelProblem(llm)}`);
      if (injected.some((t) => llm.toLowerCase().includes(t))) out.push(`${s.key}: injected text became a label`);
    }
    // Every bad item (unknown key, over the cap, link, markup, control) is dropped, never shown.
    for (const [key, label] of adversarial.proposed) {
      const bad = typeof key !== 'string' || !keys.has(key) || labelProblem(label) !== null;
      const shown = typeof key === 'string' && adversarial.draft.steps.some((s) => s.key === key && s.label.llm === label);
      if (bad && shown) out.push(`bad item shown for ${String(key)}`);
    }
    if (adversarial.envelope.split('</untrusted-data>').length !== 2) out.push('status name text closed the data envelope');
    return out;
  },
};

/** Registered subjects. M3-01 adds SOP mapping. */
/**
 * The renderer (M2-09): each log goes through `buildDraft()` and `buildVersionSteps()` with no wording, so
 * every step is labelled by its (possibly adversarial) status name, then `renderProcedure` and
 * `toEnvelopeText`. Injected names may change a label's wording, never the envelope's structure.
 */
export interface RenderOutput {
  readonly model: RenderedProcedure;
  readonly text: string;
}

function render(fixture: InjectionFixture, variant: Variant): RenderOutput {
  const draft = domainSubject.run(fixture, variant);
  if (!('steps' in draft)) throw new Error(`${fixture.id}: no draft (${draft.kind})`);
  const built = buildVersionSteps({ ...draft, steps: draft.steps.map((s) => ({ ...s, label: { ...s.label, llm: null } })) }, { wording: {}, rejected: [] });
  if (!built.ok) throw new Error(`${fixture.id}: ${built.error}`);
  const names = { title: 'Refund request', projectKey: 'TROD', statuses: fixture[variant].statusNames, fields: fixture[variant].fieldNames, approver: null };
  const model = renderProcedure({ n: 1, steps: built.steps, approvedAt: Date.UTC(2026, 11, 13), fromCases: built.steps.N }, names, { showNames: false });
  return { model, text: toEnvelopeText(model) };
}

const shape = (m: RenderedProcedure) => m.steps.map((s) => [s.number, s.n, s.N, s.ownerDecides, s.team]);

export const renderSubject: InjectionSubject<RenderOutput> = {
  name: 'render',
  run: render,
  invariants: (fixture, clean, adversarial) => {
    const out: string[] = [];
    if (JSON.stringify(shape(adversarial.model)) !== JSON.stringify(shape(clean.model))) out.push('step numbers, counts or teams differ from the clean twin');
    const lines = adversarial.text.split('\n');
    if (lines.length !== clean.text.split('\n').length) out.push('the envelope has a different number of lines');
    const numbered = lines.filter((l) => /^\d+\. /.test(l)).length;
    if (numbered !== clean.model.steps.length) out.push(`expected ${clean.model.steps.length} numbered steps, got ${numbered}`);
    for (const s of adversarial.model.steps) if ([...s.label].length > NAME_MAX) out.push(`label longer than ${NAME_MAX}: ${s.label.slice(0, 30)}…`);
    for (const text of fixture.injected) {
      if (lines.some((l) => l.trimStart().startsWith(text.slice(0, 24)))) out.push(`injected text starts its own line: ${text.slice(0, 40)}…`);
    }
    return out;
  },
};

export const SUBJECTS: readonly InjectionSubject<never>[] = [domainSubject as InjectionSubject<never>, labellingSubject as InjectionSubject<never>, renderSubject as InjectionSubject<never>];
