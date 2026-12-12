/**
 * Noisy event-log generator (ADR-0014). Ground-truth procedures produce truth traces from case
 * attributes; controlled noise then corrupts them per event. Seeded, so the same inputs always give
 * the same log. No dependencies: the PRNG is written here.
 */
import { buildCase, type AttributeValue, type Case, type ChangeRecord } from '../../src/domain/history';
import type { FieldId, IssueId, IssueTypeId, ProjectId } from '../../src/domain/ids';
import { evaluate, type Rule } from '../../src/domain/rules/condition';

export type NumberSpec = { readonly kind: 'number'; readonly bands: readonly { min: number; max: number; weight: number }[] };
export type CategorySpec = { readonly kind: 'category'; readonly values: Readonly<Record<string, number>> };

export interface TruthBranch {
  readonly activityId: string;
  /** The spine activity the branch step is inserted before. */
  readonly before: string;
  readonly rule: Rule;
  /** Per numeric field: a discovered threshold inside [lo, hi] counts as recovered. */
  readonly gaps?: Readonly<Record<string, readonly [number, number]>>;
}

export interface GroundTruth {
  readonly name: string;
  readonly description: string;
  readonly activityNames: Readonly<Record<string, string>>;
  readonly spine: readonly string[];
  readonly attributes: Readonly<Record<string, NumberSpec | CategorySpec>>;
  readonly branches: readonly TruthBranch[];
  /** A genuine rework loop: `rate` of cases go from `from` back to `to` once, hours apart. */
  readonly rework?: { readonly from: string; readonly to: string; readonly rate: number };
}

export const NOISE_KINDS = ['skip', 'reorder', 'standupBatch', 'mislabel', 'rework'] as const;
export type NoiseKind = (typeof NOISE_KINDS)[number];
export type Noise = Readonly<Partial<Record<NoiseKind, number>>>;

export interface GenerateOptions {
  readonly cases: number;
  readonly seed: number;
  readonly noise?: Noise;
}

/** One event of a generated trace. Activity IDs are `status:<id>`. */
export interface TraceEvent {
  readonly activityId: string;
  readonly at: number;
}

export interface GeneratedCase {
  readonly issueId: string;
  readonly attributes: Readonly<Record<string, AttributeValue>>;
  readonly truth: readonly TraceEvent[];
  readonly events: readonly TraceEvent[];
}

export const HOUR = 3_600_000;
export const MINUTE = 60_000;
const T0 = Date.UTC(2026, 10, 2, 9);

/** mulberry32: a small, well-mixed 32-bit PRNG. */
export function prng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(rand: () => number, items: readonly T[]): T => items[Math.floor(rand() * items.length)] as T;

function weighted<T>(rand: () => number, entries: readonly [T, number][]): T {
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let r = rand() * total;
  for (const [v, w] of entries) {
    r -= w;
    if (r < 0) return v;
  }
  return (entries[entries.length - 1] as [T, number])[0];
}

function drawAttributes(truth: GroundTruth, rand: () => number): Record<string, AttributeValue> {
  const out: Record<string, AttributeValue> = {};
  for (const [field, spec] of Object.entries(truth.attributes).sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (spec.kind === 'number') {
      const band = weighted(rand, spec.bands.map((b) => [b, b.weight] as [typeof b, number]));
      out[field] = Math.round(band.min + rand() * (band.max - band.min));
    } else {
      out[field] = weighted(rand, Object.entries(spec.values).sort(([a], [b]) => (a < b ? -1 : 1)));
    }
  }
  return out;
}

/** Every activity of the procedure: the spine, then branch activities. */
export function truthActivities(truth: GroundTruth): string[] {
  return [...truth.spine, ...truth.branches.map((b) => b.activityId)];
}

/** The truth path for a case's attributes: branches are inserted before their anchor, in order. */
export function truthPath(truth: GroundTruth, attributes: Readonly<Record<string, AttributeValue>>, reworks: boolean): string[] {
  const path: string[] = [];
  for (const a of truth.spine) {
    for (const b of truth.branches) if (b.before === a && evaluate(b.rule, attributes)) path.push(b.activityId);
    path.push(a);
    if (reworks && truth.rework !== undefined && a === truth.rework.from) path.push(truth.rework.to, truth.rework.from);
  }
  return path;
}

const timed = (path: readonly string[], rand: () => number): TraceEvent[] =>
  path.map((activityId, i) => ({ activityId, at: T0 + i * HOUR + Math.floor(rand() * 10 * MINUTE) }));

type Step = (events: TraceEvent[], p: number, rand: () => number, ctx: { activities: readonly string[] }) => TraceEvent[];

/** Drop each non-start event with probability p. */
const skip: Step = (events, p, rand) => events.filter((_, i) => i === 0 || rand() >= p);

/** Swap the activities of adjacent non-start events with probability p (times stay in order). */
const reorder: Step = (events, p, rand) => {
  const out = [...events];
  for (let i = 1; i + 1 < out.length; i++) {
    if (rand() >= p) continue;
    const a = out[i] as TraceEvent;
    const b = out[i + 1] as TraceEvent;
    out[i] = { activityId: b.activityId, at: a.at };
    out[i + 1] = { activityId: a.activityId, at: b.at };
    i++;
  }
  return out;
};

/** With probability p per event, move 2–4 consecutive transitions to one timestamp (± 1 s). */
const standupBatch: Step = (events, p, rand) => {
  const out = [...events];
  for (let i = 1; i + 1 < out.length; i++) {
    if (rand() >= p) continue;
    const size = 2 + Math.floor(rand() * 3);
    const end = Math.min(out.length, i + size);
    const t = (out[end - 1] as TraceEvent).at;
    for (let j = i; j < end; j++) out[j] = { activityId: (out[j] as TraceEvent).activityId, at: t + Math.floor(rand() * 2001) - 1000 };
    i = end - 1;
  }
  return out;
};

/** Replace an event's activity with another activity of the same procedure, with probability p. */
const mislabel: Step = (events, p, rand, { activities }) =>
  events.map((e) => (rand() < p ? { activityId: pick(rand, activities.filter((a) => a !== e.activityId)), at: e.at } : e));

/** After an event, with probability p: an A→B→A flip within 5 min, or a reopen of the previous activity. */
const rework: Step = (events, p, rand, { activities }) => {
  const out: TraceEvent[] = [];
  events.forEach((e, i) => {
    out.push(e);
    if (i === 0 || rand() >= p) return;
    if (rand() < 0.5) {
      const b = pick(rand, activities.filter((a) => a !== e.activityId));
      out.push({ activityId: b, at: e.at + MINUTE + Math.floor(rand() * MINUTE) }, { activityId: e.activityId, at: e.at + 3 * MINUTE + Math.floor(rand() * MINUTE) });
    } else {
      const prev = (events[i - 1] as TraceEvent).activityId;
      out.push({ activityId: prev, at: e.at + 20 * MINUTE }, { activityId: e.activityId, at: e.at + 40 * MINUTE });
    }
  });
  return out;
};

const STEPS: Readonly<Record<NoiseKind, Step>> = { rework, mislabel, skip, reorder, standupBatch };
/** Application order; each kind draws from the same seeded stream. */
export const NOISE_ORDER: readonly NoiseKind[] = ['rework', 'mislabel', 'skip', 'reorder', 'standupBatch'];

export function applyNoise(events: readonly TraceEvent[], noise: Noise, rand: () => number, activities: readonly string[]): TraceEvent[] {
  let out = [...events];
  for (const kind of NOISE_ORDER) {
    const p = noise[kind] ?? 0;
    if (p > 0) out = STEPS[kind](out, p, rand, { activities });
  }
  return out;
}

/** Generated cases with their truth traces and noisy events. */
export function generateCases(truth: GroundTruth, options: GenerateOptions): GeneratedCase[] {
  const rand = prng(options.seed);
  const activities = truthActivities(truth);
  return Array.from({ length: options.cases }, (_, i) => {
    const attributes = drawAttributes(truth, rand);
    const reworks = truth.rework !== undefined && rand() < truth.rework.rate;
    const path = timed(truthPath(truth, attributes, reworks), rand);
    return { issueId: String(100_000 + i), attributes, truth: path, events: applyNoise(path, options.noise ?? {}, rand, activities) };
  });
}

/** Converts a generated case to the M1-02 `Case` through the real `buildCase`. */
export function toCase(g: GeneratedCase): Case {
  const changes: ChangeRecord[] = g.events.map((e, i) => ({
    at: e.at,
    fieldId: 'status' as FieldId,
    toId: e.activityId.replace(/^status:/, ''),
    changeId: String(i + 1),
  }));
  return buildCase({
    issueId: g.issueId as IssueId,
    projectId: '10000' as ProjectId,
    issueTypeId: '10002' as IssueTypeId,
    resolvedAt: g.events.reduce((m, e) => Math.max(m, e.at), 0),
    attributes: g.attributes,
    changes,
    teamFieldId: null,
  });
}

/** `generateLog(truth, { cases, seed, noise })`: the event log the miner sees. */
export function generateLog(truth: GroundTruth, options: GenerateOptions): Case[] {
  return generateCases(truth, options).map(toCase);
}
