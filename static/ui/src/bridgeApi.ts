import { invoke } from '@forge/bridge';
import type { Api, GetRun, ListWorkTypes, StartDiscovery } from './api';

/** The live API through the Forge bridge. IDs come from the Forge context on the server, never from here. */
export const bridgeApi: Api = {
  listWorkTypes: () => invoke<ListWorkTypes>('listWorkTypes', {}).then((r) => r as ListWorkTypes),
  startDiscovery: (issueTypeId) => invoke<StartDiscovery>('startDiscovery', { issueTypeId }).then((r) => r as StartDiscovery),
  getRun: (runId) => invoke<GetRun>('getRun', { runId }).then((r) => r as GetRun),
};
