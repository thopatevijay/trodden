import { guarded, type GuardedResolver } from '../guard';
import { instrumentAll } from '../instrument';
import { adminHealth, forgeHealthDeps, type HealthDeps } from './adminHealth';
import { sampleResolvers } from './sample';
import { killSwitchResolver, settingsResolvers } from './settings';
import { start, status } from './discovery';
import { forgeDraftDeps, getDraft, getEvidence, type DraftDeps } from './draft';
import { approve, assignOwner, forgeProcedureDeps, forgeSkillMdDeps, getProcedure, previewApproval, retire, retryPublication, searchUsers, skillMd, versions, type ProcedureDeps, type SkillMdDeps } from './procedure';
import { forgeDeps, listWorkTypes, type PageDeps } from './projectPage';
import { forgePanelDeps, getPanel, type PanelDeps } from './panel';
import { clear as sopClear, decide as sopDecide, forgeSopDeps, get as sopGet, save as sopSave, status as sopStatus, type SopDeps } from './sop';
import { badge, exception, forgeDriftDeps, listDrift, reconfirm, revise, type DriftResolverDeps } from './drift';
import { teamFieldResolvers } from './teamField';
import { forgeTwgAdminDeps, twgRetryAll, twgStatus, type TwgAdminDeps } from './twg';
import { decide as suggestionsDecide, forgeSuggestionsDeps, list as suggestionsList, setting as suggestionsSetting, type SuggestionsDeps } from './suggestions';

/** Built on first use, so a module import does nothing with Forge. */
let deps: PageDeps | null = null;
const live = (): PageDeps => (deps ??= forgeDeps());
let healthDeps: HealthDeps | null = null;
const liveHealth = (): HealthDeps => (healthDeps ??= forgeHealthDeps());
let draftDeps: DraftDeps | null = null;
const liveDraft = (): DraftDeps => (draftDeps ??= forgeDraftDeps());
let procDeps: ProcedureDeps | null = null;
const liveProc = (): ProcedureDeps => (procDeps ??= forgeProcedureDeps());
let skillDeps: SkillMdDeps | null = null;
const liveSkill = (): SkillMdDeps => (skillDeps ??= forgeSkillMdDeps());
let panelDeps: PanelDeps | null = null;
const livePanel = (): PanelDeps => (panelDeps ??= forgePanelDeps());
let driftDeps: DriftResolverDeps | null = null;
const liveDrift = (): DriftResolverDeps => (driftDeps ??= forgeDriftDeps());
let sopDeps: SopDeps | null = null;
const liveSop = (): SopDeps => (sopDeps ??= forgeSopDeps());
let suggestionsDeps: SuggestionsDeps | null = null;
const liveSuggestions = (): SuggestionsDeps => (suggestionsDeps ??= forgeSuggestionsDeps());
let twgAdminDeps: TwgAdminDeps | null = null;
const liveTwgAdmin = (): TwgAdminDeps => (twgAdminDeps ??= forgeTwgAdminDeps());

/**
 * Every resolver the app defines, each wrapped by a guard (ADR-0011). `handlers/index.ts` registers
 * this map; `resolvers.test.ts` fails if an entry is not guarded. Add new resolvers here. Every entry
 * logs start, done (`ms`) and failure (`code`) through `instrumentAll` (M1-04).
 */
export const RESOLVERS: Readonly<Record<string, GuardedResolver<unknown>>> = instrumentAll({
  // Liveness check for the project page; answers only to users who can browse the context project.
  ping: guarded('browse', () => ({ ok: true })),
  // Per-procedure "Show names" (ADR-0026, M3-07).
  ...settingsResolvers(),
  // Project page (M1-03): list work types and their latest run; start finding a procedure; poll a run.
  listWorkTypes: guarded('browse', (_req, ctx) => listWorkTypes(ctx, live())),
  // Draft review (M2-07): the run's draft with names resolved as the viewer, and per-target evidence.
  'draft.get': guarded('browse', (req, ctx) => getDraft(req, ctx, liveDraft())),
  'draft.evidence': guarded('browse', (req, ctx) => getEvidence(req, ctx, liveDraft())),
  // Approval and versioning (M2-08). Owner or project admin is checked inside (the owner is a row, not
  // a Jira permission); owner assignment and user search are project admin only.
  'procedure.get': guarded('browse', (req, ctx) => getProcedure(req, ctx, liveProc())),
  'procedure.preview': guarded('browse', (req, ctx) => previewApproval(req, ctx, liveProc())),
  'procedure.approve': guarded('browse', (req, ctx) => approve(req, ctx, liveProc())),
  'procedure.retire': guarded('browse', (req, ctx) => retire(req, ctx, liveProc())),
  'procedure.versions': guarded('browse', (req, ctx) => versions(req, ctx, liveProc())),
  'procedure.assignOwner': guarded('project_admin', (req, ctx) => assignOwner(req, ctx, liveProc())),
  'procedure.searchUsers': guarded('project_admin', (req, ctx) => searchUsers(req, ctx, liveProc())),
  // Teamwork Graph (M3-06): publish the current version again; the owner or a project admin, checked inside.
  'twg.retry': guarded('browse', (req, ctx) => retryPublication(req, ctx, liveProc())),
  // skill.md download (M2-11): the current version through M2-09's core as the user; audited as skill_md.
  'procedure.skillMd': guarded('browse', (req, ctx) => skillMd(req, ctx, liveSkill())),
  // Issue panel (M2-12): the context issue read as the user is the BROWSE check (ADR-0011 amendment),
  // so the guard only requires the signed issue context; one Jira call, two SQL statements.
  'panel.get': guarded('issue_browse', (req, ctx) => getPanel(req, ctx, livePanel())),
  // Drift (M3-04): open alerts and the conformance rate for a procedure in the context project; owner or
  // project admin decides (checked inside); the badge counts across projects the user can browse.
  'drift.list': guarded('browse', (req, ctx) => listDrift(req, ctx, liveDrift())),
  'drift.reconfirm': guarded('browse', (req, ctx) => reconfirm(req, ctx, liveDrift())),
  'drift.exception': guarded('browse', (req, ctx) => exception(req, ctx, liveDrift())),
  'drift.revise': guarded('browse', (req, ctx) => revise(req, ctx, liveDrift())),
  'drift.badge': guarded('browse', (req, ctx) => badge(req, ctx, liveDrift())),
  // SOP mapping (M3-01): reads need BROWSE; save, decide (one sentence per call) and clear need the
  // procedure owner or a project admin, checked inside.
  'sop.save': guarded('browse', (req, ctx) => sopSave(req, ctx, liveSop())),
  'sop.status': guarded('browse', (req, ctx) => sopStatus(req, ctx, liveSop())),
  'sop.get': guarded('browse', (req, ctx) => sopGet(req, ctx, liveSop())),
  'sop.decide': guarded('browse', (req, ctx) => sopDecide(req, ctx, liveSop())),
  'sop.clear': guarded('browse', (req, ctx) => sopClear(req, ctx, liveSop())),
  // Comment suggestions (M3-08): list resolves quotes as the user; decide (one item per call) and the
  // per-procedure setting need the procedure owner or a project admin, checked inside.
  'suggestions.list': guarded('browse', (req, ctx) => suggestionsList(req, ctx, liveSuggestions())),
  'suggestions.decide': guarded('browse', (req, ctx) => suggestionsDecide(req, ctx, liveSuggestions())),
  'suggestions.setting': guarded('browse', (req, ctx) => suggestionsSetting(req, ctx, liveSuggestions())),
  // The project's team field (ADR-0033): get for anyone who can browse; options and set need a project
  // admin or a procedure owner in the project, checked inside. The field list is read only on that path.
  ...teamFieldResolvers(),
  // Discovery pipeline (M2-03): start a run (one active run per procedure) and poll its status.
  'discovery.start': guarded('discovery_starter', (req, ctx) => start(req, ctx, live())),
  'discovery.status': guarded('browse', (req, ctx) => status(req, ctx, live())),
  // Admin health panel (M1-04): site admins only; anyone else gets not_found.
  adminHealth: guarded('site_admin', () => adminHealth(liveHealth())),
  // Admin page: the Teamwork Graph block (M4-08): connection state and counts, and Retry all; site admins only.
  'twg.status': guarded('site_admin', () => twgStatus(liveTwgAdmin())),
  'twg.retryAll': guarded('site_admin', () => twgRetryAll(liveTwgAdmin())),
  // Admin page: the sample workspace, site admins only (ADR-0021, M2-04).
  ...sampleResolvers(),
  // Admin page: the LLM and agent kill switch with today's use (ADR-0013, M2-06); site admins, else 403.
  ...killSwitchResolver(),
});
