import { invoke, router } from '@forge/bridge';
import type { AdminApi, AdminHealth, Api, ListWorkTypes, NotFound, RunStatus, StartDiscovery } from './api';
import type { DraftGet, Evidence } from './pages/draft-review/types';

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
};

/** The admin page's API: the health panel (M1-04). */
export const bridgeAdminApi: AdminApi = {
  adminHealth: () => invoke<AdminHealth>('adminHealth', {}).then((r) => r as AdminHealth),
  open: (url) => {
    router.open(url).catch(() => undefined);
  },
};
