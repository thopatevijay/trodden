import { privacy } from '@forge/api';
import { forgeKvs, type KeyValueStore } from '../../adapters/kvs/store';
import { eraseAccounts, listStoredAccounts } from '../../adapters/sql/privacy';
import type { ClientOptions } from '../../adapters/sql/client';
import { DAY_MS } from '../../domain/privacy/retention';
import { consoleSink, logLine } from '../../adapters/log';

/**
 * Personal-data reporting for Forge apps (ADR-0026; https://developer.atlassian.com/platform/forge/user-privacy-guidelines/).
 * A daily scheduled trigger walks every stored account ID and reports it, at most once per 7-day
 * cycle, through `privacy.reportPersonalData` (`POST /app/report-accounts`, ≤ 90 accounts a call,
 * scope `report:personal-data`). Accounts Atlassian reports `closed` are erased in the same run.
 * Progress is kept in KVS, so a run that hits its time budget or a 429 resumes the next day.
 */

export const REPORT_STATE_KEY = 'privacy:report';
/** Atlassian's default cycle period. */
export const REPORT_CYCLE_MS = 7 * DAY_MS;
/** The API's per-request limit. */
export const REPORT_BATCH = 90;
export const REPORT_BUDGET_MS = 40_000;

export interface ReportState {
  readonly cycleStartedAt: number;
  /** The last account ID reported in this cycle ('' before the first). */
  readonly cursor: string;
  readonly done: boolean;
}

export type ReportAccount = { accountId: string; updatedAt: string };
export type AccountUpdate = { accountId: string; status: 'updated' | 'closed' };
export type Reporter = (accounts: ReportAccount[]) => Promise<AccountUpdate[]>;

export interface PersonalDataDeps {
  readonly now?: () => number;
  readonly report?: Reporter;
  readonly store?: KeyValueStore;
  readonly client?: ClientOptions;
  readonly budgetMs?: number;
  readonly log?: (line: string) => void;
}

export interface PersonalDataResult {
  readonly skipped: boolean;
  readonly reported: number;
  readonly erased: number;
  readonly done: boolean;
  readonly error?: string;
}

function errorCode(err: unknown): string {
  if (typeof err === 'object' && err !== null && 'status' in err) return `HTTP_${String((err).status)}`;
  return err instanceof Error ? err.message.slice(0, 64) : 'UNKNOWN';
}

export async function runPersonalDataReport(deps: PersonalDataDeps = {}): Promise<PersonalDataResult> {
  const { now = Date.now, report = privacy.reportPersonalData, store = forgeKvs, client = {}, budgetMs = REPORT_BUDGET_MS, log = consoleSink } = deps;
  const started = now();
  const saved = await store.get<ReportState>(REPORT_STATE_KEY);
  if (saved?.done === true && started - saved.cycleStartedAt < REPORT_CYCLE_MS) {
    return { skipped: true, reported: 0, erased: 0, done: true };
  }
  let state: ReportState = saved === undefined || saved.done ? { cycleStartedAt: started, cursor: '', done: false } : saved;
  let reported = 0;
  let erased = 0;
  let error: string | undefined;
  while (now() - started < budgetMs) {
    const accounts = await listStoredAccounts(state.cursor, REPORT_BATCH, client);
    if (accounts.length === 0) {
      state = { ...state, done: true };
      break;
    }
    let updates: AccountUpdate[];
    try {
      updates = await report(accounts.map((a) => ({ accountId: a.accountId, updatedAt: new Date(a.updatedAt).toISOString() })));
    } catch (err: unknown) {
      error = errorCode(err); // e.g. HTTP_429: stop now and resume from the same cursor next run
      break;
    }
    const closed = updates.filter((u) => u.status === 'closed').map((u) => u.accountId);
    if (closed.length > 0) {
      await eraseAccounts(closed, client);
      erased += closed.length;
    }
    reported += accounts.length;
    state = { ...state, cursor: accounts[accounts.length - 1]!.accountId };
    await store.set(REPORT_STATE_KEY, state);
  }
  await store.set(REPORT_STATE_KEY, state);
  log(logLine(error === undefined ? 'info' : 'warn', 'personal_data_report', { reported, erased, done: state.done, code: error, ms: now() - started }));
  return { skipped: false, reported, erased, done: state.done, ...(error === undefined ? {} : { error }) };
}

export async function handler(): Promise<void> {
  await runPersonalDataReport();
}
