/**
 * Mining types (ADR-0007, ADR-0027). Every step, edge and count here comes from the event log;
 * nothing is named: names are resolved when read (ADR-0024).
 */
import type { StepKey } from '../draft';
import type { Case } from '../history';
import type { ActivityId, IssueId } from '../ids';

/** The resolved cases of one procedure (project × issue type). */
export type EventLog = readonly Case[];

export const START = 'start';
export const END = 'end';
/** A directly-follows graph node: an activity, or the synthetic start and end. */
export type NodeId = ActivityId | typeof START | typeof END;

export const DEFAULT_THETA = 0.05;
export const THETA_RANGE = { min: 0.05, max: 0.1 } as const;
export const DEFAULT_FLIP_WINDOW_MS = 10 * 60 * 1000;
/** ADR-0014: the claim covers work types with ≥ 30 resolved items and ≥ 3 activities. */
export const MIN_CASES = 30;
export const MIN_ACTIVITIES = 3;

export interface MiningOptions {
  /** Edge filter fraction of the source's outgoing cases, 0.05–0.10 (ADR-0007). */
  readonly theta?: number;
  /** Max time spent in B for A→B→A to merge into A. */
  readonly flipWindowMs?: number;
}

export class MiningOptionsError extends Error {
  readonly code = 'mining-options-invalid';
  constructor(
    readonly option: 'theta' | 'flipWindowMs',
    readonly value: number,
  ) {
    super(
      option === 'theta'
        ? `theta must be between ${THETA_RANGE.min} and ${THETA_RANGE.max}, got ${value}`
        : `flipWindowMs must be a finite number ≥ 0, got ${value}`,
    );
    this.name = 'MiningOptionsError';
  }
}

/** One case after rework collapse: its first-pass trace (ADR-0027). */
export interface CollapsedCase {
  readonly issueId: IssueId;
  readonly trace: readonly ActivityId[];
  /** The team field value on the first-pass event of each activity. */
  readonly teams: ReadonlyMap<ActivityId, string | null>;
  /** Distinct returns to an earlier activity, in order of first occurrence. */
  readonly loops: readonly { readonly from: ActivityId; readonly to: ActivityId }[];
}

export interface DfgEdge {
  readonly from: NodeId;
  readonly to: NodeId;
  /** Distinct cases that contain the edge. */
  readonly cases: number;
  readonly evidenceKeys: readonly IssueId[];
}

export interface ReworkLoop {
  readonly from: ActivityId;
  /** The earlier step the cases returned to. */
  readonly to: ActivityId;
  readonly cases: number;
  readonly evidenceKeys: readonly IssueId[];
}

export interface Variant {
  readonly trace: readonly ActivityId[];
  readonly cases: number;
  readonly evidenceKeys: readonly IssueId[];
  /** Fewer than max(2, 5% of N) cases. Outliers are shown, and stay in N. */
  readonly outlier: boolean;
}

export interface DraftStep {
  readonly key: StepKey;
  readonly activityId: ActivityId;
  readonly team: string | null;
  readonly support: { readonly n: number; readonly N: number };
  readonly evidenceKeys: readonly IssueId[];
}

/** An activity off the spine reached by kept edges; M2-02 turns it into a condition or "owner decides". */
export interface BranchCandidate {
  readonly step: DraftStep;
  /** The kept edges into it, with the cases that took each. */
  readonly inEdges: readonly DfgEdge[];
}

export interface NotEnoughSignal {
  readonly kind: 'not-enough-signal';
  readonly cases: number;
  readonly activities: number;
  readonly needCases: typeof MIN_CASES;
  readonly needActivities: typeof MIN_ACTIVITIES;
}

interface GraphParts {
  readonly N: number;
  readonly theta: number;
  readonly flipWindowMs: number;
  /** Edges kept by the filter: frequent enough, and reachable from start over kept edges. */
  readonly edges: readonly DfgEdge[];
  /** Edges dropped by the filter (too rare, or unreachable once rare edges go), returned rather than discarded. */
  readonly filteredEdges: readonly DfgEdge[];
  readonly variants: readonly Variant[];
  /** Issue IDs of outlier cases, sorted. */
  readonly outliers: readonly IssueId[];
  readonly reworkLoops: readonly ReworkLoop[];
}

/** No variant runs from start to end over kept edges: no spine is guessed. */
export interface NoDominantPath extends GraphParts {
  readonly kind: 'no-dominant-path';
}

export interface Mined extends GraphParts {
  readonly kind: 'mined';
  readonly spine: readonly DraftStep[];
  readonly branchCandidates: readonly BranchCandidate[];
}

export type MiningResult = NotEnoughSignal | NoDominantPath | Mined;
