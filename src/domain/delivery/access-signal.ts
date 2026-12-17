import { grantKeys, schemeReason, type BrowseScheme } from './principals';

/**
 * The Teamwork Graph access signal (ADR-0034). The hourly sweep re-lists a published version's
 * audience (`user/permission/search`, 2 points per account) only when the inputs Jira uses to list
 * who can browse the project have changed, or the backstop is due. Pure: the adapter reads the inputs.
 */

/** A full re-list at least this often, for the changes the signal can't see (same-count swaps). */
export const RELIST_BACKSTOP_MS = 24 * 60 * 60 * 1000;

/** What the adapter must read for a scheme. Nothing beyond the scheme when it can't be mirrored. */
export interface SignalReads {
  readonly roles: readonly string[];
  readonly groups: readonly string[];
  readonly appRoles: boolean;
  readonly lead: boolean;
}

/** A group reference: `id:<groupId>` when Jira gives the ID, else `name:<group name>`. */
export const groupRef = (groupId: string | null, name: string | null): string => (groupId ? `id:${groupId}` : `name:${name ?? ''}`);

/** A role's actors: account IDs and group references (`groupRef`). */
export interface RoleActors {
  readonly users: readonly string[];
  readonly groups: readonly string[];
}

/** The inputs behind the BROWSE user list. Maps are keyed by role ID, group, application-role key. */
export interface AccessInputs {
  readonly scheme: BrowseScheme;
  readonly roles: ReadonlyMap<string, RoleActors>;
  readonly groupTotals: ReadonlyMap<string, number>;
  readonly appRoleCounts: ReadonlyMap<string, number> | null;
  readonly lead: string | null;
}

const sorted = (xs: Iterable<string>): string[] => [...new Set(xs)].sort();

/** The role IDs, group references and other inputs to read for a scheme's BROWSE grants. */
export function signalReads(s: BrowseScheme): SignalReads {
  if (schemeReason(s) !== null) return { roles: [], groups: [], appRoles: false, lead: false };
  const roles = sorted(s.grants.filter((h) => h.type === 'projectRole' && (h.parameter ?? '') !== '').map((h) => h.parameter ?? ''));
  const groups = sorted(s.grants.filter((h) => h.type === 'group').flatMap((h) => (h.value ? [groupRef(h.value, null)] : h.parameter ? [groupRef(null, h.parameter)] : [])));
  return { roles, groups, appRoles: s.grants.some((h) => h.type === 'applicationRole'), lead: s.grants.some((h) => h.type === 'projectLead') };
}

/** Groups to count: those granted directly plus those that are actors of a granting role. */
export function groupsToCount(reads: SignalReads, roles: ReadonlyMap<string, RoleActors>): string[] {
  return sorted([...reads.groups, ...[...roles.values()].flatMap((r) => r.groups)]);
}

const entries = <V>(m: ReadonlyMap<string, V>, f: (v: V) => string): string => [...m].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${k}=${f(v)}`).join(';');

/** The canonical text the fingerprint covers. Equal text means the same inputs. */
export function signalText(i: AccessInputs): string {
  const head = `grants|${grantKeys(i.scheme).join(',')}|sec|${i.scheme.issueSecurity ? 1 : 0}`;
  if (schemeReason(i.scheme) !== null) return head;
  const roles = entries(i.roles, (r) => `${sorted(r.users).join(',')}/${sorted(r.groups).join(',')}`);
  const groups = entries(i.groupTotals, String);
  const apps = i.appRoleCounts === null ? '-' : entries(i.appRoleCounts, String);
  return `${head}|roles|${roles}|groups|${groups}|apps|${apps}|lead|${i.lead ?? '-'}`;
}

/** What the sweep stored after its last full re-list of a version. */
export interface StoredSignal {
  readonly sig: string;
  readonly at: number;
}

export type RelistDecision = 'no_signal' | 'changed' | 'backstop' | 'unchanged';

/** Re-list unless the stored signal equals the new one and the last full re-list is recent. */
export function relistDecision(stored: StoredSignal | null, sig: string, now: number, backstopMs: number = RELIST_BACKSTOP_MS): RelistDecision {
  if (stored === null) return 'no_signal';
  if (stored.sig !== sig) return 'changed';
  if (now - stored.at >= backstopMs) return 'backstop';
  return 'unchanged';
}
