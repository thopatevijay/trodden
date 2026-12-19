/** Response shapes of the project-page resolvers (src/handlers/resolvers/projectPage.ts, draft.ts). */
import type { DraftGet, Evidence, EvidenceTarget } from './pages/draft-review/types';
import type { BadgeView, DriftApi } from './screens/procedure/drift/driftApi';
import type { SuggestionsApi } from './screens/draft/suggestions/suggestionsApi';
import type { SopApi } from './screens/procedure/sop/sopApi';
import type { TeamFieldApi } from './screens/home/teamFieldApi';
import type { ApproveOutcome, ApprovePreview, BadRequest, ProcedureView, ReviewEdits, SkillMdView, TwgRetry, UserOption, VersionsView } from './pages/draft-review/procedureTypes';

export type RunState = 'queued' | 'collecting' | 'mining' | 'labelling' | 'drafted' | 'failed';
export type NotFound = { ok: false; error: 'not_found' };
export type NotReady = { state: 'setting_up' } | { state: 'error'; reason: 'setup' | 'jira' };

export interface WorkTypeRow {
  id: string;
  name: string;
  /** `errorCode` is absent on older servers; `NOT_ENOUGH_SIGNAL` is a refusal, not a failure (#51). */
  run: { runId: string; state: RunState; errorCode?: string | null; /** A refusal's counts (home.md "Not enough signal"). */ signal?: { cases: number; activities: number } | null } | null;
  /** The current approved version and the run it was approved from (its page is the approved view). */
  current: { n: number; runId: string | null } | null;
}
export type ListWorkTypes = NotReady | NotFound | { state: 'ready'; canStart: boolean; /** The live sample project ("Sample data" badge); absent on older servers. */ isSample?: boolean; /** The admin kill switch (M4-07 banner); absent on older servers → off. */ killSwitch?: boolean; workTypes: WorkTypeRow[] };
export type StartDiscovery = NotReady | NotFound | { state: 'started'; runId: string; existing: boolean };

export type RunStatus = NotFound | { state: RunState; step: string | null; casesN: number | null; errorCode: string | null };

export interface Api {
  listWorkTypes(): Promise<ListWorkTypes>;
  /** `discovery.start` (M2-03). */
  startDiscovery(issueTypeId: string): Promise<StartDiscovery>;
  /** `discovery.status`: polled every 2 s while a run is active. */
  status(runId: string): Promise<RunStatus>;
  /** `draft.get`: read once the run is terminal (M2-07). */
  draft(runId: string): Promise<DraftGet | NotFound>;
  /** `draft.evidence`: one page of the cases behind a count, as the viewer. */
  evidence(runId: string, target: EvidenceTarget, page: number): Promise<Evidence | NotFound>;
  /** Opens a work item in a new tab. */
  openIssue(key: string): void;
  /** `procedure.get` (M2-08): the run's procedure, its owner, base version and the viewer's role. */
  procedure(runId: string): Promise<ProcedureView | NotFound>;
  /** `procedure.preview`: what approving these edits would create, and its changes. */
  preview(runId: string, edits: ReviewEdits): Promise<ApprovePreview | BadRequest | NotFound>;
  /** `procedure.approve`: one guarded insert; STALE_DRAFT when another version was approved first. */
  approve(runId: string, baseN: number, edits: ReviewEdits): Promise<ApproveOutcome | NotFound>;
  /** `procedure.versions`: history, and the diff between two versions (default: the last two). */
  versions(procedureId: string, compare?: { from: number; to: number }): Promise<VersionsView | NotFound>;
  /** `procedure.searchUsers` (project admin): people for the owner picker. */
  searchUsers(query: string): Promise<{ ok: true; users: UserOption[] } | NotFound>;
  /** `procedure.assignOwner` (project admin). */
  assignOwner(procedureId: string, accountId: string): Promise<{ ok: true } | BadRequest | NotFound>;
  /** `procedure.skillMd` (M2-11): the current version as skill.md, audited. Absent → no download button. */
  skillMd?(procedureId: string): Promise<SkillMdView | NotFound>;
  /** `twg.retry` (M3-06): publish the current version to Teamwork Graph again. Absent → no Retry button. */
  twgRetry?(procedureId: string): Promise<TwgRetry | NotFound>;
  /** `drift.*` (M3-04): the drift section on an approved procedure. Absent → the section is not shown. */
  drift?: DriftApi;
  /** `drift.badge` (M3-04): open alerts across browsable projects. Absent → no badges. */
  driftBadge?(): Promise<BadgeView | NotFound>;
  /** `suggestions.*` (M3-08): "Suggested from comments" on the draft. Absent → the section is not shown. */
  suggestions?: SuggestionsApi;
  /** `sop.*` (M3-01/M3-02): the SOP comparison on the procedure page. Absent → the panel is not shown. */
  sop?: SopApi;
  /** `teamField.*` (ADR-0033): the project's team field on the project page. Absent → the section is not shown. */
  teamField?: TeamFieldApi;
}

/** Exactly the guard's "not found" (no access or missing); other `{ ok: false }` answers (STALE_DRAFT, bad_request) are not it. */
export const isNotFound = (x: unknown): x is NotFound =>
  typeof x === 'object' && x !== null && 'ok' in x && x.ok === false && 'error' in x && x.error === 'not_found';

/** Response of the `adminHealth` resolver (src/handlers/resolvers/adminHealth.ts), site admins only. */
export interface HealthRun {
  runId: string;
  projectId: string;
  workType: { id: string; name: string | null };
  state: RunState;
  createdAt: number;
  collectMs: number | null;
  mineMs: number | null;
  labelMs: number | null;
  casesN: number | null;
  tokens: number;
  errorCode: string | null;
  /** The newest version approved from this run, or null. */
  approvedN: number | null;
}
export interface HealthReady {
  state: 'ready';
  runs: HealthRun[];
  failures: { since: number; total: number; byCode: { code: string; count: number }[] };
  /** Today's LLM use (UTC day) against the per-install daily cap (M2-06). */
  spend: { day: string; tokensIn: number; tokensOut: number; calls: number; costUsd: number; cap: number } | null;
  pending: number;
  consoleUrl: string;
}
export type AdminHealth = NotFound | { state: 'setting_up' } | { state: 'error'; reason: 'setup' } | HealthReady;

export interface AdminApi {
  adminHealth(): Promise<AdminHealth>;
  /** Opens an external page (the developer console) through the Forge router. */
  open(url: string): void;
}
