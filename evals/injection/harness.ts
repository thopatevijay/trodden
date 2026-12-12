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

/** The `@forge/llm` 1.1.1 `ChatResponse` shape, copied so this file imports no Forge package. */
export interface RecordedLlmResponse {
  readonly choices: readonly {
    readonly finish_reason: string;
    readonly index?: number;
    readonly message: {
      readonly role: 'assistant';
      readonly content: string | readonly { readonly type: 'text'; readonly text: string }[];
      readonly tool_calls?: readonly { readonly id: string; readonly type: 'function'; readonly index: number; readonly function: { readonly name: string; readonly arguments: object } }[];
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

/** Registered subjects. M2-06 adds labelling; M3-01 adds SOP mapping. */
export const SUBJECTS: readonly InjectionSubject<never>[] = [domainSubject as InjectionSubject<never>];
