import { events, invoke, router } from '@forge/bridge';
import type { AdminApi, AdminHealth, Api, ListWorkTypes, NotFound, RunStatus, StartDiscovery } from './api';
import type { DraftGet, Evidence } from './pages/draft-review/types';
import type { PanelApi, PanelView } from './pages/issue-panel/types';
import type { BadgeView, Decision, DriftListView } from './screens/procedure/drift/driftApi';
import type { DecideBad, SettingView, SuggestionsView } from './screens/draft/suggestions/suggestionsApi';
import type { SopBadRequest, SopStatus, SopView } from './screens/procedure/sop/sopApi';
import type { TeamFieldBad, TeamFieldOptions, TeamFieldView } from './screens/home/teamFieldApi';
import type { ApproveOutcome, ApprovePreview, BadRequest, ProcedureView, SkillMdView, TwgRetry, UserOption, VersionsView } from './pages/draft-review/procedureTypes';

/** The live API through the Forge bridge. IDs come from the Forge context on the server, never from here. */
export const bridgeApi: Api = {
  listWorkTypes: () => invoke<ListWorkTypes>('listWorkTypes', {}).then((r) => r as ListWorkTypes),
  startDiscovery: (issueTypeId) => invoke<StartDiscovery>('discovery.start', { issueTypeId }).then((r) => r as StartDiscovery),
  status: (runId) => invoke<RunStatus>('discovery.status', { runId }).then((r) => r as RunStatus),
  draft: (runId) => invoke<DraftGet | NotFound>('draft.get', { runId }).then((r) => r as DraftGet | NotFound),
  evidence: (runId, target, page) => invoke<Evidence | NotFound>('draft.evidence', { runId, ...target, page }).then((r) => r as Evidence | NotFound),
  openIssue: (key) => {
    router.open(`/browse/${encodeURIComponent(key)}`).catch(() => undefined);
  },
  procedure: (runId) => invoke<ProcedureView | NotFound>('procedure.get', { runId }).then((r) => r as ProcedureView | NotFound),
  preview: (runId, edits) => invoke('procedure.preview', { runId, edits }).then((r) => r as ApprovePreview | BadRequest | NotFound),
  approve: (runId, baseN, edits) => invoke('procedure.approve', { runId, baseN, edits }).then((r) => r as ApproveOutcome | NotFound),
  versions: (procedureId, compare) => invoke('procedure.versions', { procedureId, ...compare }).then((r) => r as VersionsView | NotFound),
  searchUsers: (query) => invoke('procedure.searchUsers', { query }).then((r) => r as { ok: true; users: UserOption[] } | NotFound),
  assignOwner: (procedureId, accountId) => invoke('procedure.assignOwner', { procedureId, accountId }).then((r) => r as { ok: true } | BadRequest | NotFound),
  skillMd: (procedureId) => invoke('procedure.skillMd', { procedureId }).then((r) => r as SkillMdView | NotFound),
  twgRetry: (procedureId) => invoke('twg.retry', { procedureId }).then((r) => r as TwgRetry | NotFound),
  drift: {
    list: (procedureId) => invoke('drift.list', { procedureId }).then((r) => r as DriftListView | NotFound),
    reconfirm: (procedureId, alertId) => invoke('drift.reconfirm', { procedureId, alertId }).then((r) => r as Decision | NotFound),
    exception: (procedureId, alertId, note) => invoke('drift.exception', { procedureId, alertId, note }).then((r) => r as Decision | NotFound),
    revise: (procedureId, alertId) => invoke('drift.revise', { procedureId, alertId }).then((r) => r as Decision | NotFound),
    openIssue: (key) => {
      router.open(`/browse/${encodeURIComponent(key)}`).catch(() => undefined);
    },
  },
  driftBadge: () => invoke('drift.badge', {}).then((r) => r as BadgeView | NotFound),
  suggestions: {
    list: (runId) => invoke('suggestions.list', { runId }).then((r) => r as SuggestionsView | NotFound),
    decide: (runId, idx, action) => invoke('suggestions.decide', { runId, idx, action }).then((r) => r as SuggestionsView | DecideBad | NotFound),
    setting: (runId, on) => invoke('suggestions.setting', on === undefined ? { runId } : { runId, on }).then((r) => r as SettingView | DecideBad | NotFound),
    },
  sop: {
    status: (procedureId) => invoke('sop.status', { procedureId }).then((r) => r as SopStatus | NotFound),
    get: (procedureId) => invoke('sop.get', { procedureId }).then((r) => r as SopView | NotFound),
    save: (procedureId, text) => invoke('sop.save', { procedureId, text }).then((r) => r as SopStatus | SopBadRequest | NotFound),
    decide: (procedureId, rev, sentence, decision) => invoke('sop.decide', { procedureId, rev, sentence, ...decision }).then((r) => r as SopView | SopBadRequest | NotFound),
    clear: (procedureId) => invoke('sop.clear', { procedureId }).then((r) => r as { ok: true } | NotFound),
  },
  teamField: {
    get: () => invoke('teamField.get', {}).then((r) => r as TeamFieldView | NotFound),
    options: () => invoke('teamField.options', {}).then((r) => r as TeamFieldOptions | NotFound),
    set: (fieldId) => invoke('teamField.set', { fieldId }).then((r) => r as TeamFieldView | TeamFieldBad | NotFound),
  },
};

/** The admin page's API: the health panel (M1-04). */
export const bridgeAdminApi: AdminApi = {
  adminHealth: () => invoke<AdminHealth>('adminHealth', {}).then((r) => r as AdminHealth),
  open: (url) => {
    router.open(url).catch(() => undefined);
  },
};

/** The issue panel's API (M2-12): one call; the issue comes from the Forge context on the server. */
export const bridgePanelApi: PanelApi = {
  get: () => invoke<PanelView | NotFound>('panel.get', {}).then((r) => r as PanelView | NotFound),
  // Jira's issue view emits JIRA_ISSUE_CHANGED to Custom UI when the issue is updated (issue-panel.md: refresh on change).
  onIssueChanged: (onChange) => {
    const sub = events.on('JIRA_ISSUE_CHANGED', () => onChange());
    return () => void sub.then((s) => s.unsubscribe(), () => undefined);
  },
};
