/** Payloads of the M2-08 procedure resolvers (src/handlers/resolvers/procedure.ts). */

export type ActorDisplay =
  | { kind: 'you' }
  | { kind: 'name'; name: string }
  | { kind: 'team'; team: string }
  | { kind: 'role'; role: 'owner' | 'admin' | 'user' }
  | { kind: 'erased' };

export interface ProcedureView {
  procedureId: string;
  baseN: number;
  current: number | null;
  currentRunId: string | null;
  currentApproval: { approver: ActorDisplay; fromCases: number } | null;
  retired: boolean;
  owner: ActorDisplay | null;
  viewer: { canApprove: boolean; canAssign: boolean; role: 'owner' | 'admin' | 'user' };
  /** The rovo:mcp server URL (M2-11); absent from an older backend, null when unknown. */
  mcpUrl?: string | null;
  /** The current version's owner-accepted comment activities (ADR-0032); absent from an older backend. */
  currentAccepted?: AcceptedView[];
  /** The current version as the approved page renders it (M4-09); absent from an older backend. */
  version?: VersionPage | null;
  /** The project is the sample workspace (M4-09); absent from an older backend. */
  isSample?: boolean;
}

/**
 * A stored version step as `procedure.get` serves it (M4-09): the same step model as `skill.md` and MCP
 * (`versionStepModels`), in the order agents follow. Labels and names are untrusted text.
 */
export interface VersionPageStep {
  key: string;
  /** 1-based position in the list agents follow. */
  number: number;
  /** Spine position, or null for a branch step. */
  spine: number | null;
  label: string;
  source: 'owner' | 'llm' | 'deterministic';
  /** The Jira status name, resolved now (always shown beside the wording, ADR-0012). */
  jiraName: string;
  team: string | null;
  /** The branch condition in plain words; null for a spine step or an owner-decides branch. */
  condition: string | null;
  ownerDecides: boolean;
  n: number;
  N: number;
  alsoDone?: { label: string; cases: number }[];
}

export interface VersionPage {
  n: number;
  /** The run the version was approved from: evidence popovers read it. */
  runId: string | null;
  fromCases: number;
  steps: VersionPageStep[];
}

/** An owner-accepted comment activity in a version (ADR-0032): never a counted step, no quote. */
export interface AcceptedView {
  afterStepKey: string;
  label: string;
  /** Distinct cases the quote came from. */
  cases: number;
  /** The anchor step's display label; null or absent → named from the page's own step labels. */
  step?: string | null;
}

/** An accepted activity added or removed between versions; `step` is the anchor's name. */
export interface AcceptedChangeView extends AcceptedView {
  kind: 'added' | 'removed';
  step: string;
}

/** `procedure.skillMd` (M2-11). */
export type SkillMdView = { ok: true; status: 'ok'; fileName: string; text: string; version: number } | { ok: true; status: 'none' | 'paused' };

/** The owner's review edits, kept in client state and sent with approve. */
export interface ReviewEdits {
  wording: Record<string, string>;
  rejected: string[];
}

export interface SideView {
  position: number;
  label: string;
  team: string | null;
  n: number;
  N: number;
  rule: string | null;
}
export type DiffKind = 'added' | 'removed' | 'reworded' | 'rule' | 'support' | 'team' | 'reordered';
export interface DiffView {
  kind: DiffKind;
  key: string;
  step: string;
  before: SideView | null;
  after: SideView | null;
}

export type BadRequest = { ok: false; error: 'bad_request'; reason: string };

export interface ApprovePreview {
  ok: true;
  next: number;
  baseN: number;
  N: number;
  counts: { steps: number; splits: number; exceptions: number; rejected: number };
  wording: { llm: number; owner: number; jira: number };
  changes: DiffView[];
  /** Path order; spine steps numbered, branch steps `number: null` with their branch's count. */
  steps: { key: string; label: string; number: number | null; n: number; N: number }[];
  /** Accepted comment activities this version carries (ADR-0032); absent from an older backend. */
  accepted?: AcceptedView[];
  acceptedChanges?: AcceptedChangeView[];
}

export type ApproveOutcome = { ok: true; n: number } | { ok: false; error: 'STALE_DRAFT'; current: number } | BadRequest;

/** The Teamwork Graph status of the current version (M3-06, ADR-0025 amended). */
export type TwgReason = 'anyone' | 'issue_security' | 'role_on_issue' | 'unknown_holder' | 'too_many_users';
export type TwgView = { status: 'pending' | 'done' | 'not_connected' | 'failed' | 'retired' } | { status: 'unpublishable'; reason: TwgReason };
export type TwgRetry = { ok: true; twg: TwgView };
/** Calls `twg.retry` and resolves to the new status, or null on failure. */
export type RetryTwg = () => Promise<TwgView | null>;

export interface VersionsView {
  /** `twg` is set on the current version only (M3-06); older servers omit it. */
  versions: { n: number; approvedAt: number; fromCases: number; approver: ActorDisplay; current: boolean; twg?: TwgView | null }[];
  /** The viewer may press Retry publishing (the owner or a project admin). */
  canRetry?: boolean;
  diff: { from: number; to: number; rows: DiffView[]; accepted?: AcceptedChangeView[] } | null;
}

export interface UserOption {
  accountId: string;
  displayName: string;
}
