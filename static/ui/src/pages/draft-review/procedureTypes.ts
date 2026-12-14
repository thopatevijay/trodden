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
}

export type ApproveOutcome = { ok: true; n: number } | { ok: false; error: 'STALE_DRAFT'; current: number } | BadRequest;

export interface VersionsView {
  versions: { n: number; approvedAt: number; fromCases: number; approver: ActorDisplay; current: boolean }[];
  diff: { from: number; to: number; rows: DiffView[] } | null;
}

export interface UserOption {
  accountId: string;
  displayName: string;
}
