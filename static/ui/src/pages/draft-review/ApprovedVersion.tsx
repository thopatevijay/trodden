import type { Api } from '../../api';
import { t } from '../../i18n/t';
import { SuggestionsSection, type SuggestionsSummary } from '../../screens/draft/suggestions/SuggestionsSection';
import type { VersionPage } from './procedureTypes';
import { StepList } from './StepList';
import { versionLabels, versionRows } from './version';

/**
 * The approved view's body (M4-09, draft-review.md "Approved (read-only variant)"): the stored version
 * `procedure.get` serves, never the run's draft. Each step shows its final wording with its source chip
 * (an owner edit reads "Edited by owner") and the Jira name beside it; evidence badges open the run the
 * version was approved from. Read-only: no row actions.
 */
export function ApprovedVersionBody({ api, runId, version, canStart, restart, onSuggestions }: { api: Api; runId: string; version: VersionPage; canStart: boolean; restart: () => void; onSuggestions: (s: SuggestionsSummary) => void }) {
  const evidenceRun = version.runId ?? runId;
  return (
    <>
      <section aria-labelledby="steps-title" id="steps">
        <h2 id="steps-title" className="visually-hidden">{t('draft.tab.procedure')}</h2>
        <StepList api={api} runId={evidenceRun} runN={version.fromCases} rows={versionRows(version)} />
      </section>
      {api.suggestions !== undefined && <SuggestionsSection api={api.suggestions} runId={evidenceRun} editable={false} stepLabels={versionLabels(version)} openIssue={(key) => api.openIssue(key)} onSummary={onSuggestions} />}
      {canStart && (
        <p className="actions"><button type="button" className="button" onClick={restart}>{t('draft.approved.findAgain')}</button></p>
      )}
    </>
  );
}

/** The approved view's meta: the case count, the honesty line, and the sample note (no dates, ADR-0021). */
export function ApprovedVersionMeta({ version, sample, comments }: { version: VersionPage; sample: boolean; comments: boolean }) {
  return (
    <div className="draft-meta">
      <p>{t('draft.meta.found', { count: version.fromCases })}</p>
      <p className="honesty">{t(comments ? 'draft.meta.honestyComments' : 'draft.meta.honesty')}</p>
      {sample && <p className="muted">{t('common.sampleData.note')}</p>}
    </div>
  );
}
