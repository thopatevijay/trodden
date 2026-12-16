/**
 * The sample workspace's ground truth (ADR-0021, M2-04): "Refund over policy limit", 50 resolved
 * cases of a fictional refund process, with teams instead of people (ADR-0026). Pure and shipped in
 * the bundle: the seed consumer creates exactly these cases in Jira, and the judges' guide quotes
 * the counts below. Changing a count is an owner decision, not a worker's.
 *
 * Amounts are plain numbers; the currency (USD) lives on the Amount field's metadata only (ADR-0018).
 */

/** The process activities. The Jira adapter maps each to a real status ID at runtime (Plan A). */
export const SAMPLE_ACTIVITIES = ['received', 'check', 'financeApproval', 'legalCheck', 'issueRefund', 'done'] as const;
export type SampleActivity = (typeof SAMPLE_ACTIVITIES)[number];

export type StatusCategory = 'TODO' | 'IN_PROGRESS' | 'DONE';

/**
 * Status names and categories of the sample workflow. The names are terse, as real Jira workflows
 * often are, so the LLM's step wording visibly differs from the "Jira status:" name in the demo
 * (owner decision 2026-12-15). Display only: activities are keyed by status ID (ADR-0024), and
 * nothing in the ground truth, the counts or the seeder's structure depends on a name.
 */
export const SAMPLE_STATUSES: Readonly<Record<SampleActivity, { readonly name: string; readonly category: StatusCategory }>> = {
  received: { name: 'REQ IN', category: 'TODO' },
  check: { name: 'CHK-AMT', category: 'IN_PROGRESS' },
  financeApproval: { name: 'FIN APPR', category: 'IN_PROGRESS' },
  legalCheck: { name: 'LEGAL RVW', category: 'IN_PROGRESS' },
  issueRefund: { name: 'REFUND ISSUED', category: 'IN_PROGRESS' },
  done: { name: 'CASE CLOSED', category: 'DONE' },
};

/**
 * Built-in and default Jira status names (compared ignoring case and surrounding space). Statuses are
 * global, so a sample status with one of these names would collide with a status the site already
 * uses in other workflows. The sample never uses, reuses or deletes a status with such a name: it
 * always creates and owns its own (fix of 2026-12-16; #114's "NEW" and "CLOSED" took Jira's own).
 */
export const RESERVED_STATUS_NAMES = ['New', 'Open', 'To Do', 'In Progress', 'Done', 'Closed', 'Resolved', 'Reopened', 'Backlog', 'Selected for Development'] as const;

const norm = (name: string): string => name.trim().toLowerCase();

export function isReservedStatusName(name: string): boolean {
  return RESERVED_STATUS_NAMES.some((r) => norm(r) === norm(name));
}

/**
 * Names earlier sample seeds gave the statuses they created (before #114, and #114's own), less the
 * reserved ones. Removal recognises a recorded status by these, because the workflow create call
 * cleared the tag from status descriptions before 2026-12-16 (A2 recordings answer `description: ""`).
 */
const EARLIER_SAMPLE_STATUS_NAMES = ['Received', 'Check order and amount', 'Finance approval', 'Legal check', 'Issue refund'] as const;

/**
 * True only for a status the sample can have created: never a reserved name; and either tagged in its
 * description (`trodden-sample`) or named as a sample status, now or earlier (with a unique-name suffix
 * such as "REQ IN (TROD2)"). Removal checks this as well as the recorded object list.
 */
export function looksLikeSampleStatus(status: { readonly name: string; readonly description: string }): boolean {
  if (isReservedStatusName(status.name)) return false;
  if (status.description.includes('trodden-sample')) return true;
  const base = norm(status.name.replace(/\s*\([A-Z][A-Z0-9]{1,9}\)$/, ''));
  const known = [...SAMPLE_ACTIVITIES.map((a) => SAMPLE_STATUSES[a].name), ...EARLIER_SAMPLE_STATUS_NAMES];
  return known.some((n) => norm(n) === base);
}

/** Teams, never people (ADR-0026). Options of the Team select field. */
export const SAMPLE_TEAMS = ['Support', 'Finance', 'Finance approvals', 'Legal ops'] as const;
export type SampleTeam = (typeof SAMPLE_TEAMS)[number];

/** Options of the Account type select field. */
export const ACCOUNT_TYPES = ['Enterprise', 'Business', 'Personal'] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export interface SampleStep {
  readonly activity: SampleActivity;
  readonly team: SampleTeam;
}

export interface GroundTruthCase {
  /** 0-based seed index; also the `trodden.seed.index` entity property on the issue. */
  readonly index: number;
  readonly amount: number;
  readonly accountType: AccountType;
  /** "Partial refund after a 2nd complaint": reopened and reworked after the first Done. */
  readonly rework: boolean;
  /** Ordered steps, starting at `received` (the creation status). */
  readonly steps: readonly SampleStep[];
}

/** The numbers the judges' guide quotes (M4-01). */
export const REFUND_EXPECTED = { cases: 50, financeApproval: 9, legalCheck: 7, under100: 31, rework: 3 } as const;
/** Finance approval is taken exactly when Amount is above this. */
export const FINANCE_APPROVAL_OVER = 500;
export const REFUND_SEED = 20261212;
export const GROUND_TRUTH_ID = `refund-over-policy-limit/v1/seed-${REFUND_SEED}`;

type Band = 'high' | 'mid' | 'low';
interface Slot {
  readonly band: Band;
  readonly enterprise: boolean;
  readonly rework: boolean;
  /** A fixed amount, used for the two values either side of the threshold. */
  readonly fixed?: number;
}

/** mulberry32: a small seeded PRNG, so the same seed always gives the same truth. */
export function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const intIn = (rand: () => number, min: number, max: number): number => min + Math.floor(rand() * (max - min + 1));

function repeatSlot(n: number, slot: Slot): Slot[] {
  return Array.from({ length: n }, () => slot);
}

/**
 * 9 high (> 500), 10 mid (100–500), 31 low (< 100). Enterprise spans every band (2 high, 1 mid,
 * 4 low), so no Amount threshold can stand in for it. 480 and 520 sit either side of 500, so the
 * mined threshold is exactly 500 (the midpoint of the empty gap).
 */
function slots(): Slot[] {
  return [
    { band: 'high', enterprise: false, rework: false, fixed: 520 },
    ...repeatSlot(5, { band: 'high', enterprise: false, rework: false }),
    { band: 'high', enterprise: true, rework: false, fixed: 1840 },
    { band: 'high', enterprise: true, rework: false },
    { band: 'high', enterprise: false, rework: false },
    { band: 'mid', enterprise: false, rework: false, fixed: 480 },
    ...repeatSlot(8, { band: 'mid', enterprise: false, rework: false }),
    { band: 'mid', enterprise: true, rework: false },
    ...repeatSlot(4, { band: 'low', enterprise: true, rework: false }),
    ...repeatSlot(3, { band: 'low', enterprise: false, rework: true }),
    ...repeatSlot(24, { band: 'low', enterprise: false, rework: false }),
  ];
}

function amountFor(slot: Slot, rand: () => number): number {
  if (slot.fixed !== undefined) return slot.fixed;
  if (slot.band === 'high') return intIn(rand, 56, 240) * 10;
  if (slot.band === 'mid') return intIn(rand, 11, 47) * 10;
  return intIn(rand, 15, 95);
}

/** The ordered steps of a case: the spine, the branches its attributes call for, then any rework. */
export function stepsFor(amount: number, accountType: AccountType, rework: boolean): SampleStep[] {
  const steps: SampleStep[] = [
    { activity: 'received', team: 'Support' },
    { activity: 'check', team: 'Support' },
  ];
  if (amount > FINANCE_APPROVAL_OVER) steps.push({ activity: 'financeApproval', team: 'Finance approvals' });
  if (accountType === 'Enterprise') steps.push({ activity: 'legalCheck', team: 'Legal ops' });
  steps.push({ activity: 'issueRefund', team: 'Finance' }, { activity: 'done', team: 'Finance' });
  if (rework) steps.push({ activity: 'check', team: 'Support' }, { activity: 'issueRefund', team: 'Finance' }, { activity: 'done', team: 'Finance' });
  return steps;
}

/** The 50 cases, in seed-index order. The same seed gives a deep-equal result. */
export function refundGroundTruth(seed: number = REFUND_SEED): GroundTruthCase[] {
  const rand = prng(seed);
  const pool = slots();
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j] as Slot, pool[i] as Slot];
  }
  return pool.map((slot, index) => {
    const amount = amountFor(slot, rand);
    const accountType: AccountType = slot.enterprise ? 'Enterprise' : rand() < 0.55 ? 'Business' : 'Personal';
    return { index, amount, accountType, rework: slot.rework, steps: stepsFor(amount, accountType, slot.rework) };
  });
}
