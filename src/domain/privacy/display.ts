/**
 * How a person is shown (ADR-0026): a role or team by default, the name only when the procedure's
 * "Show names" setting is on. Names are never stored; the caller resolves them at read time, as the
 * user, and passes them in. Pure.
 */

/** The account ID that replaces a closed account's ID everywhere it was stored (personal-data purge). */
export const ERASED_ACCOUNT = 'erased';

export type ActorRole = 'owner' | 'admin' | 'user';

export interface Actor {
  readonly accountId: string;
  /** The role this person had in the context shown (owner, project admin, or plain user). */
  readonly role: ActorRole;
  /** The team label, when the procedure has one for this person (e.g. the owner team). */
  readonly team?: string | null;
  /** The display name resolved at read time; ignored unless names are shown. */
  readonly name?: string | null;
}

export interface DisplaySettings {
  readonly showNames: boolean;
}

/** What to show; the UI maps `role` to a catalogue string (`common.roleOwner`, …). */
export type ActorDisplay =
  | { readonly kind: 'you' }
  | { readonly kind: 'name'; readonly name: string }
  | { readonly kind: 'team'; readonly team: string }
  | { readonly kind: 'role'; readonly role: ActorRole }
  | { readonly kind: 'erased' };

const nonEmpty = (s: string | null | undefined): s is string => typeof s === 'string' && s.trim() !== '';

/** The label for `actor`: you, an erased account, the name (only when shown), the team, or the role. */
export function displayActor(actor: Actor, settings: DisplaySettings, viewerAccountId?: string | null): ActorDisplay {
  if (actor.accountId === ERASED_ACCOUNT) return { kind: 'erased' };
  if (viewerAccountId !== undefined && viewerAccountId !== null && actor.accountId === viewerAccountId) return { kind: 'you' };
  if (settings.showNames && nonEmpty(actor.name)) return { kind: 'name', name: actor.name.trim() };
  if (nonEmpty(actor.team)) return { kind: 'team', team: actor.team.trim() };
  return { kind: 'role', role: actor.role };
}

/** The settings in force when none are stored: names hidden. */
export const DEFAULT_DISPLAY_SETTINGS: DisplaySettings = Object.freeze({ showNames: false });
