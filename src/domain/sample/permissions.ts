/**
 * The project permissions the seeder uses as the app (ADR-0021 amendment 2026-12-22), checked once per
 * seed round before any write. Each has a short slug, so a failure's error code names what is missing
 * inside the 64-character `error_code` column (`forbidden:transition,comment`).
 * `RESOLVE_ISSUES` is not here: the Done transition's post function sets the resolution, and posting a
 * transition needs only Browse and Transition (OpenAPI, Transition issue).
 */
export const SEED_PERMISSIONS = {
  browse: 'BROWSE_PROJECTS',
  create: 'CREATE_ISSUES',
  edit: 'EDIT_ISSUES',
  transition: 'TRANSITION_ISSUES',
  comment: 'ADD_COMMENTS',
} as const;

export type SeedPermission = keyof typeof SEED_PERMISSIONS;
export const SEED_PERMISSION_SLUGS = Object.keys(SEED_PERMISSIONS) as SeedPermission[];

/** Every Jira permission key the seeder checks. */
export const SEED_PERMISSION_KEYS: readonly string[] = SEED_PERMISSION_SLUGS.map((p) => SEED_PERMISSIONS[p]);

/** The slugs whose Jira key is among `denied`, in a stable order. */
export function missingPermissions(denied: ReadonlySet<string>): SeedPermission[] {
  return SEED_PERMISSION_SLUGS.filter((p) => denied.has(SEED_PERMISSIONS[p]));
}

export const isSeedPermission = (v: string): v is SeedPermission => (SEED_PERMISSION_SLUGS as readonly string[]).includes(v);
