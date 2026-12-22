/**
 * Every screen × state the axe suite (screens.a11y.test.tsx) and the pseudo-locale suite
 * (i18n/pseudo.test.tsx) render, from the preview harness's fixed answers (previewApp.tsx).
 * **Adding a screen or state is one line here.** `press` names buttons to click after the page
 * settles (for dialogs and popovers); names are computed with `t()` so they follow the catalogue.
 */
import { t } from '../i18n';

export interface ScreenCase {
  readonly screen: string;
  readonly state: string;
  readonly search: string;
  readonly press?: () => readonly (string | RegExp)[];
}

const approve = () => [t('draft.approve', { version: 1 })];
const evidence = () => [new RegExp(escape(t('evidence.badgeAria', { n: 50, total: 50 })))];
const history = () => [t('history.open')];
const twgRetry = () => [t('history.open'), t('history.twg.retry')];
const reconfirm = () => [t('drift.action.reconfirm', { version: 1 })];
function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export const SCREENS: readonly ScreenCase[] = [
  // Home (project page)
  { screen: 'home', state: 'loading', search: '?state=loading' },
  { screen: 'home', state: 'error', search: '?state=error' },
  { screen: 'home', state: 'empty', search: '?state=empty' },
  { screen: 'home', state: 'empty read-only', search: '?state=emptyReadOnly' },
  { screen: 'home', state: 'setting up', search: '?state=settingUp' },
  { screen: 'home', state: 'not found', search: '?state=notFound' },
  { screen: 'home', state: 'populated', search: '?state=list' },
  { screen: 'home', state: 'running', search: '?state=running' },
  { screen: 'home', state: 'failed', search: '?state=failed' },
  { screen: 'home', state: 'approved + drift badge', search: '?state=approved&drift=open' },
  { screen: 'home', state: 'drift badge error', search: '?state=approved&drift=error' },
  // Team field on home (ADR-0033); saving, saved, refused and save error are in TeamFieldSetting.test.tsx (they need a choice)
  { screen: 'home team field', state: 'loading', search: '?state=list&team=loading' },
  { screen: 'home team field', state: 'error', search: '?state=list&team=error' },
  { screen: 'home team field', state: 'read-only, none', search: '?state=approvedReadOnly&team=readonly' },
  { screen: 'home team field', state: 'read-only, set', search: '?state=approvedReadOnly&team=readonlySet' },
  { screen: 'home team field', state: 'read-only, sample default', search: '?state=sampleReadOnly&team=readonlySample' },
  { screen: 'home team field', state: 'editable, none', search: '?state=list&team=none' },
  { screen: 'home team field', state: 'editable, set', search: '?state=list&team=set' },
  { screen: 'home team field', state: 'editable, sample default', search: '?state=sample&team=sample' },
  { screen: 'home team field', state: 'stored field unavailable', search: '?state=list&team=unavailable' },
  { screen: 'home team field', state: 'no allowed fields', search: '?state=list&team=empty' },
  { screen: 'home team field', state: 'fields loading', search: '?state=list&team=optionsLoading' },
  { screen: 'home team field', state: 'fields error', search: '?state=list&team=optionsError' },
  { screen: 'home team field', state: 'empty project', search: '?state=empty&team=none' },
  { screen: 'home team field', state: 'untrusted and odd names', search: '?state=list&team=odd' },
  { screen: 'home team field', state: 'duplicate names', search: '?state=list&team=dup' },
  { screen: 'home', state: 'sample data badge', search: '?state=sample' },
  // Draft review
  { screen: 'draft review', state: 'loading', search: '?state=draft-loading' },
  { screen: 'draft review', state: 'error', search: '?state=draft-error' },
  { screen: 'draft review', state: 'running', search: '?state=draft-running' },
  { screen: 'draft review', state: 'mining', search: '?state=draft-mining' },
  { screen: 'draft review', state: 'empty', search: '?state=draft-empty' },
  { screen: 'draft review', state: 'not enough signal', search: '?state=draft-signal' },
  { screen: 'draft review', state: 'no dominant path', search: '?state=draft-nopath' },
  { screen: 'draft review', state: 'failed', search: '?state=draft-failed' },
  { screen: 'draft review', state: 'populated', search: '?state=draft-refund' },
  { screen: 'draft review', state: 'partial wording', search: '?state=draft-partial' },
  { screen: 'draft review', state: 'deterministic fallback', search: '?state=draft-fallback' },
  { screen: 'draft review', state: 'sample with teams', search: '?state=draft-teams' },
  { screen: 'draft review', state: 'read-only', search: '?state=draft-readonly' },
  { screen: 'draft review', state: 'admin owner picker', search: '?state=draft-admin' },
  { screen: 'evidence popover', state: 'populated', search: '?state=draft-refund', press: evidence },
  { screen: 'evidence popover', state: 'error', search: '?state=draft-evidence-error', press: evidence },
  // Approve dialog
  { screen: 'approve', state: 'loading', search: '?state=draft-approve-loading', press: approve },
  { screen: 'approve', state: 'populated', search: '?state=draft-refund', press: approve },
  { screen: 'approve', state: 'v2 with changes', search: '?state=draft-v2', press: () => [t('draft.approve', { version: 2 })] },
  { screen: 'approve', state: 'approved', search: '?state=draft-approved' },
  { screen: 'approve', state: 'with accepted activity', search: '?state=draft-v2&acc=1', press: () => [t('draft.approve', { version: 2 })] },
  { screen: 'approve', state: 'approved with accepted activity', search: '?state=draft-approved&acc=1' },
  { screen: 'approve', state: 'accepted activity removed', search: '?state=draft-v2&acc=removed', press: () => [t('draft.approve', { version: 2 })] },
  { screen: 'approve', state: 'only an accepted activity changed', search: '?state=draft-v2&acc=only', press: () => [t('draft.approve', { version: 2 })] },
  // Version history
  { screen: 'history', state: 'loading', search: '?state=draft-history-loading', press: history },
  { screen: 'history', state: 'error', search: '?state=draft-history-error', press: history },
  { screen: 'history', state: 'empty', search: '?state=draft-history-empty', press: history },
  { screen: 'history', state: 'one version', search: '?state=draft-history-one', press: history },
  { screen: 'history', state: 'populated', search: '?state=draft-v2', press: history },
  // Teamwork Graph status on history (M3-06): chip states, the "Not connected" help, Retry
  { screen: 'history twg', state: 'published', search: '?state=draft-v2&twg=done', press: history },
  { screen: 'history twg', state: 'publishing', search: '?state=draft-v2&twg=pending', press: history },
  { screen: 'history twg', state: 'not connected + help + retry', search: '?state=draft-v2&twg=not_connected', press: history },
  { screen: 'history twg', state: 'not connected read-only', search: '?state=draft-v2&twg=not_connected&twgview=readonly', press: history },
  { screen: 'history twg', state: 'failed + retry', search: '?state=draft-v2&twg=failed', press: history },
  { screen: 'history twg', state: 'retry error', search: '?state=draft-v2&twg=failed&twgview=retryerror', press: twgRetry },
  { screen: 'history twg', state: 'retrying', search: '?state=draft-v2&twg=failed&twgview=retrying', press: twgRetry },
  { screen: 'history twg', state: 'not published (permissions)', search: '?state=draft-v2&twg=anyone', press: history },
  { screen: 'history twg', state: 'retired', search: '?state=draft-v2&twg=retired', press: history },
  { screen: 'history', state: 'accepted activity added', search: '?state=draft-v2&acc=1', press: history },
  { screen: 'history', state: 'accepted activity removed', search: '?state=draft-v2&acc=removed', press: history },
  { screen: 'history', state: 'only an accepted activity changed', search: '?state=draft-v2&acc=only', press: history },
  // Suggested from comments (on the draft)
  { screen: 'suggestions', state: 'loading', search: '?state=draft-refund&sugg=loading' },
  { screen: 'suggestions', state: 'error', search: '?state=draft-refund&sugg=error' },
  { screen: 'suggestions', state: 'empty', search: '?state=draft-refund&sugg=empty' },
  { screen: 'suggestions', state: 'off', search: '?state=draft-refund&sugg=off' },
  { screen: 'suggestions', state: 'unavailable', search: '?state=draft-refund&sugg=unavailable' },
  { screen: 'suggestions', state: 'populated', search: '?state=draft-refund&sugg=ready' },
  { screen: 'suggestions', state: 'decided', search: '?state=draft-refund&sugg=accepted' },
  // SOP gaps (on the draft)
  { screen: 'sop', state: 'empty', search: '?state=draft-refund&sop=empty' },
  { screen: 'sop', state: 'loading', search: '?state=draft-refund&sop=loading' },
  { screen: 'sop', state: 'error', search: '?state=draft-refund&sop=error' },
  { screen: 'sop', state: 'populated', search: '?state=draft-refund&sop=populated' },
  { screen: 'sop', state: 'pending', search: '?state=draft-refund&sop=pending' },
  { screen: 'sop', state: 'partly confirmed (provisional)', search: '?state=draft-refund&sop=partial' },
  { screen: 'sop', state: 'llm off', search: '?state=draft-refund&sop=llmoff' },
  // Drift
  { screen: 'drift', state: 'loading', search: '?state=drift-loading' },
  { screen: 'drift', state: 'error', search: '?state=drift-error' },
  { screen: 'drift', state: 'empty', search: '?state=drift-empty' },
  { screen: 'drift', state: 'nothing checked', search: '?state=drift-none' },
  { screen: 'drift', state: 'populated', search: '?state=drift-open' },
  { screen: 'drift', state: 'read-only', search: '?state=drift-readonly' },
  { screen: 'drift', state: 'workflow changed', search: '?state=drift-workflow' },
  { screen: 'drift', state: 'resolved', search: '?state=drift-resolved' },
  { screen: 'drift', state: 'confirm dialog', search: '?state=drift-reconfirm', press: reconfirm },
  // Issue panel
  { screen: 'issue panel', state: 'loading', search: '?state=panel-loading' },
  { screen: 'issue panel', state: 'error', search: '?state=panel-error' },
  { screen: 'issue panel', state: 'empty (no version)', search: '?state=panel-noversion' },
  { screen: 'issue panel', state: 'not found', search: '?state=panel-notfound' },
  { screen: 'issue panel', state: 'populated', search: '?state=panel-approved' },
  { screen: 'issue panel', state: 'accepted activity', search: '?state=panel-accepted' },
  { screen: 'issue panel', state: 'skipped step', search: '?state=panel-skipped' },
  { screen: 'issue panel', state: 'owner decides later (v2)', search: '?state=panel-v2-ownerdecides-ahead' },
  { screen: 'issue panel', state: 'owner choice next (v2, at Finance approval)', search: '?state=panel-v2-at-finance' },
  { screen: 'issue panel', state: 'owner choice next (v2, $50 at Check)', search: '?state=panel-v2-small-at-check' },
  { screen: 'issue panel', state: 'accepted under owner-decides (v2)', search: '?state=panel-v2-accepted-ownerdecides' },
  { screen: 'issue panel', state: 'workflow changed', search: '?state=panel-changed' },
  { screen: 'issue panel', state: 'drift', search: '?state=panel-drift' },
  { screen: 'issue panel', state: 'owner decides', search: '?state=panel-ownerdecides' },
  // Admin (health, sample workspace, kill switch)
  { screen: 'admin', state: 'loading', search: '?page=admin&state=loading&kill=loading' },
  { screen: 'admin', state: 'error', search: '?page=admin&state=error&kill=error' },
  { screen: 'admin', state: 'empty', search: '?page=admin&state=none' },
  { screen: 'admin', state: 'populated', search: '?page=admin&state=ready' },
  { screen: 'admin', state: 'seeding', search: '?page=admin&state=seeding' },
  { screen: 'admin', state: 'simulating', search: '?page=admin&state=simulating' },
  { screen: 'admin', state: 'failed', search: '?page=admin&state=failed' },
  { screen: 'admin', state: 'failed: missing permission', search: '?page=admin&state=failedPermission' },
  { screen: 'admin', state: 'failed: refused status change', search: '?page=admin&state=failedTransition' },
  { screen: 'admin', state: 'failed: workflow mismatch', search: '?page=admin&state=failedMismatch' },
  { screen: 'admin', state: 'simulate failed with status', search: '?page=admin&state=simulateFailedStatus' },
  { screen: 'admin', state: 'kill switch on', search: '?page=admin&state=ready&kill=on' },
  // Confirm dialogs (M4-07: modal) and the global kill-switch banner (M4-07)
  { screen: 'admin', state: 'remove sample confirm', search: '?page=admin&state=ready', press: () => [t('admin.sample.remove')] },
  { screen: 'drift', state: 'reconfirm confirm', search: '?state=drift-open', press: reconfirm },
  { screen: 'home', state: 'kill switch banner', search: '?state=list&paused=on' },
  { screen: 'draft review', state: 'kill switch banner', search: '?state=draft-refund&paused=on' },
  { screen: 'history', state: 'kill switch banner', search: '?state=draft-refund&paused=on', press: history },
  { screen: 'issue panel', state: 'kill switch on', search: '?state=panel-approved&paused=on' },
];
