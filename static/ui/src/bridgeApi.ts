import { invoke, router } from '@forge/bridge';
import type { AdminApi, AdminHealth, Api, GetRun, ListWorkTypes, RunStatus, StartDiscovery } from './api';

/** The live API through the Forge bridge. IDs come from the Forge context on the server, never from here. */
export const bridgeApi: Api = {
  listWorkTypes: () => invoke<ListWorkTypes>('listWorkTypes', {}).then((r) => r as ListWorkTypes),
  startDiscovery: (issueTypeId) => invoke<StartDiscovery>('discovery.start', { issueTypeId }).then((r) => r as StartDiscovery),
  status: (runId) => invoke<RunStatus>('discovery.status', { runId }).then((r) => r as RunStatus),
  getRun: (runId) => invoke<GetRun>('getRun', { runId }).then((r) => r as GetRun),
};

/** The admin page's API: the health panel (M1-04). */
export const bridgeAdminApi: AdminApi = {
  adminHealth: () => invoke<AdminHealth>('adminHealth', {}).then((r) => r as AdminHealth),
  open: (url) => {
    router.open(url).catch(() => undefined);
  },
};
