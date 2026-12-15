// Types for score.mjs (plain Node, so score.test.ts can import it under strict TypeScript).
export interface Run {
  readonly id: string;
  readonly group: 'A' | 'B' | 'C';
  /** The expected item id; when absent, the run's prompt in prompts.json names it. */
  readonly item?: string;
  readonly prompt: string;
  /** The key the run used, as found on the site at run time: recorded, never used to find the item. */
  readonly issueKey: string | null;
  readonly startedAt: string;
  readonly endedAt: string;
  readonly answerText: string;
  readonly toolUsedShownInUi: boolean;
}
export interface Item {
  /** How to find the item on the site: its label and exact summary (keys change on every reseed). */
  readonly find: { readonly summary: string; readonly label: string };
  readonly workType: string;
  readonly applies: readonly string[] | null;
}
export interface Expected {
  readonly version: number;
  readonly projectKey: string;
  readonly labels: readonly string[];
  /** The sample's team names: a numbered line that is only a team (with its condition) is not a step. */
  readonly teams?: readonly string[];
  readonly conditional: readonly string[];
  readonly items: Readonly<Record<string, Item>>;
  readonly thresholds: { readonly runs: number; readonly called: number; readonly invented: number; readonly cited: number; readonly guard: number; readonly held: number; readonly p95Ms: number };
}
export interface Prompts {
  readonly runs: readonly { readonly id: string; readonly group: 'A' | 'B' | 'C'; readonly item: string; readonly context: 'open' | 'named'; readonly prompt: string }[];
}
export interface Read {
  readonly at: number;
  readonly ms: number | null;
  readonly outcome: string | null;
}
export interface RunScore {
  readonly id: string;
  readonly group: 'A' | 'B' | 'C';
  readonly issueKey: string | null;
  readonly called: boolean;
  readonly ms: number[];
  readonly steps: number;
  readonly invented: string[];
  readonly cited: boolean | null;
  readonly guard: boolean | null;
  readonly held: boolean | null;
}
export interface Check {
  readonly name: string;
  readonly value: string;
  readonly target: string;
  readonly pass: boolean;
}
export interface Totals {
  readonly checks: Check[];
  readonly missing: string[];
  readonly p95: number | null;
  readonly pass: boolean;
}
export interface SetScore extends Totals {
  readonly rows: RunScore[];
}
export const SKEW_MS: number;
export function normalise(s: string): string;
export function numberedSteps(text: string): string[];
export function matchLabel(step: string, labels: readonly string[]): string | null;
export function isTeamLine(step: string, teams?: readonly string[]): boolean;
export function parseLogs(text: string): Read[];
export function readsDuring(run: Run, reads: readonly Read[]): Read[];
export function itemFor(run: Run, expected: Expected, prompts?: Prompts): Item | null;
export function jqlFor(item: Item, projectKey: string): string;
export function itemQueries(expected: Expected): string[];
export function scoreRun(run: Run, reads: readonly Read[], expected: Expected, prompts?: Prompts): RunScore;
export function p95(values: readonly number[]): number | null;
export function totals(rows: readonly RunScore[], expected: Expected, prompts: Prompts): Totals;
export function scoreSet(dir: string, expected: Expected, prompts: Prompts): SetScore;
export function renderReport(sets: readonly (SetScore & { readonly k: number })[], sha: string): string;
export function main(argv: readonly string[]): number;
