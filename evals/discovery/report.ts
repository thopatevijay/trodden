/**
 * Aggregation, gating and the Markdown report for the discovery eval. Accuracy is quoted per noise
 * level only (CLAUDE.md claims discipline).
 */
import type { Score } from './score';

export const LEVELS = { L0: 0, L1: 0.05, L2: 0.1, L3: 0.2 } as const;
export type Level = keyof typeof LEVELS;
export const SIZES = [30, 100, 500] as const;
export const GATED_SIZES: readonly number[] = [100, 500];
export const SEEDS = 10;
export const SINGLE_KIND_RATE = 0.1;
export const BASELINE_TOLERANCE = 0.02;

/** CI fails below these (mean over procedures × seeds, at 100 and 500 cases). `null` = reported only. */
export const THRESHOLDS: Readonly<Record<Level, { precision: number; recall: number; ruleRecovery: number | null }>> = {
  L0: { precision: 1, recall: 1, ruleRecovery: 1 },
  L1: { precision: 0.95, recall: 0.95, ruleRecovery: 0.9 },
  L2: { precision: 0.9, recall: 0.9, ruleRecovery: 0.8 },
  L3: { precision: 0.75, recall: 0.75, ruleRecovery: null },
};

export interface Stat {
  readonly mean: number;
  readonly min: number;
}

export interface Row {
  /** `L0`–`L3`, or a single noise kind at p = 0.10. */
  readonly config: string;
  readonly size: number;
  readonly runs: number;
  readonly drafted: number;
  readonly precision: Stat;
  readonly recall: Stat;
  /** Over procedures with truth rules; `null` when none. */
  readonly ruleRecovery: Stat | null;
  readonly ruleRecoveryPartition: Stat | null;
  /** Mean per procedure, for the breakdown table. */
  readonly byProcedure: Readonly<Record<string, { precision: number; recall: number; ruleRecovery: number | null }>>;
}

const round = (x: number): number => Math.round(x * 1000) / 1000;

function stat(xs: readonly number[]): Stat | null {
  if (xs.length === 0) return null;
  return { mean: round(xs.reduce((s, x) => s + x, 0) / xs.length), min: round(Math.min(...xs)) };
}

export function aggregate(config: string, size: number, scores: readonly { procedure: string; score: Score }[]): Row {
  const nums = (pick: (s: Score) => number | null, from = scores) => from.map((x) => pick(x.score)).filter((v): v is number => v !== null);
  const procedures = [...new Set(scores.map((s) => s.procedure))].sort();
  const byProcedure = Object.fromEntries(
    procedures.map((p) => {
      const mine = scores.filter((s) => s.procedure === p);
      return [p, { precision: stat(nums((s) => s.precision, mine))?.mean ?? 0, recall: stat(nums((s) => s.recall, mine))?.mean ?? 0, ruleRecovery: stat(nums((s) => s.ruleRecovery, mine))?.mean ?? null }];
    }),
  );
  return {
    config,
    size,
    runs: scores.length,
    drafted: scores.filter((s) => s.score.drafted).length,
    precision: stat(nums((s) => s.precision)) ?? { mean: 0, min: 0 },
    recall: stat(nums((s) => s.recall)) ?? { mean: 0, min: 0 },
    ruleRecovery: stat(nums((s) => s.ruleRecovery)),
    ruleRecoveryPartition: stat(nums((s) => s.ruleRecoveryPartition)),
    byProcedure,
  };
}

export type Baseline = Readonly<Record<string, { precision: number; recall: number; ruleRecovery: number | null }>>;
export const rowKey = (r: Pick<Row, 'config' | 'size'>): string => `${r.config}/${r.size}`;

export function toBaseline(rows: readonly Row[]): Baseline {
  return Object.fromEntries(rows.map((r) => [rowKey(r), { precision: r.precision.mean, recall: r.recall.mean, ruleRecovery: r.ruleRecovery?.mean ?? null }]));
}

/** Every gated row under its threshold, and every 100/500 row more than 0.02 under the baseline. */
export function violations(rows: readonly Row[], baseline: Baseline | null): string[] {
  const out: string[] = [];
  for (const r of rows.filter((x) => GATED_SIZES.includes(x.size))) {
    const t = THRESHOLDS[r.config as Level] as (typeof THRESHOLDS)[Level] | undefined;
    const checks: [string, number | undefined, number | null | undefined][] = [
      ['precision', r.precision.mean, t?.precision],
      ['recall', r.recall.mean, t?.recall],
      ['rule recovery', r.ruleRecovery?.mean, t?.ruleRecovery],
    ];
    for (const [name, got, min] of checks) {
      if (got !== undefined && min !== null && min !== undefined && got < min) out.push(`${rowKey(r)} ${name} ${got} < threshold ${min}`);
    }
    const base = baseline?.[rowKey(r)];
    if (base === undefined) continue;
    const pairs: [string, number | undefined, number | null][] = [
      ['precision', r.precision.mean, base.precision],
      ['recall', r.recall.mean, base.recall],
      ['rule recovery', r.ruleRecovery?.mean, base.ruleRecovery],
    ];
    for (const [name, got, was] of pairs) {
      if (got !== undefined && was !== null && got < was - BASELINE_TOLERANCE) out.push(`${rowKey(r)} ${name} ${got} is more than ${BASELINE_TOLERANCE} below baseline ${was}`);
    }
  }
  return out;
}

const f = (x: number): string => x.toFixed(2);
const fs = (s: Stat | null): string => (s === null ? '–' : `${f(s.mean)} / ${f(s.min)}`);

function table(rows: readonly Row[]): string[] {
  return [
    '| Noise | Cases | Runs | Drafted | Step precision (mean / min) | Step recall (mean / min) | Rule recovery (mean / min) | Rule recovery, same partition (mean / min) |',
    '|---|---|---|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.config} | ${r.size} | ${r.runs} | ${r.drafted} | ${fs(r.precision)} | ${fs(r.recall)} | ${fs(r.ruleRecovery)} | ${fs(r.ruleRecoveryPartition)} |`),
  ];
}

function procedureTable(rows: readonly Row[]): string[] {
  const procedures = Object.keys(rows[0]?.byProcedure ?? {});
  return [
    `| Noise | Cases | ${procedures.map((p) => `${p} P / R / rules`).join(' | ')} |`,
    `|---|---|${procedures.map(() => '---').join('|')}|`,
    ...rows.map((r) => {
      const cells = procedures.map((p) => {
        const s = r.byProcedure[p];
        return s === undefined ? '–' : `${f(s.precision)} / ${f(s.recall)} / ${s.ruleRecovery === null ? '–' : f(s.ruleRecovery)}`;
      });
      return `| ${r.config} | ${r.size} | ${cells.join(' | ')} |`;
    }),
  ];
}

export function markdown(rows: readonly Row[], meta: { sha: string; procedures: readonly string[]; failures: readonly string[] }): string {
  const levels = rows.filter((r) => r.config in LEVELS);
  const single = rows.filter((r) => !(r.config in LEVELS));
  const thresholdRows = (Object.keys(THRESHOLDS) as Level[]).map((l) => {
    const t = THRESHOLDS[l];
    return `| ${l} | ${LEVELS[l]} | ${f(t.precision)} | ${f(t.recall)} | ${t.ruleRecovery === null ? 'reported only' : f(t.ruleRecovery)} |`;
  });
  return [
    '# Discovery eval',
    '',
    '> Generated by `npm run eval` (`evals/discovery/discovery.eval.test.ts`). Do not edit by hand.',
    '',
    `- **Commit:** \`${meta.sha}\``,
    `- **Procedures:** ${meta.procedures.join(', ')} (\`evals/discovery/ground-truths/\`)`,
    `- **Seeds:** ${SEEDS} per procedure × noise × size; sizes ${SIZES.join(', ')} cases`,
    `- **Gate:** the mean over procedures × seeds, at ${GATED_SIZES.join(' and ')} cases, against the thresholds below, and no more than ${BASELINE_TOLERANCE} under \`evals/discovery/baseline.json\`. The 30-case rows are reported only.`,
    `- **Result:** ${meta.failures.length === 0 ? 'every gated row passes' : `${meta.failures.length} gated check(s) fail (listed at the end)`}`,
    '',
    'Accuracy is quoted **per noise level only**. Each noise kind is applied per event at the level’s rate p.',
    '',
    '- **Step precision and recall** match on activity ID. A run with no draft (not enough signal or no dominant path) scores 0, never a skip.',
    '- **Rule recovery** is the share of truth rules found with the same field ID and operator, the same category values, and a threshold inside the truth’s value gap.',
    '- **Same partition** (reported only) counts a threshold that splits the generated cases exactly as the truth threshold does.',
    '',
    '## Thresholds',
    '',
    '| Level | p per kind | Step precision | Step recall | Rule recovery |',
    '|---|---|---|---|---|',
    ...thresholdRows,
    '',
    '## By noise level',
    '',
    ...table(levels),
    '',
    `## Single noise kinds (p = ${SINGLE_KIND_RATE})`,
    '',
    ...table(single),
    '',
    '## By procedure (means)',
    '',
    ...procedureTable(rows),
    '',
    ...(meta.failures.length === 0 ? [] : ['## Failing checks', '', ...meta.failures.map((x) => `- ${x}`), '']),
  ].join('\n');
}
