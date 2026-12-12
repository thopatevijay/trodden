import type { Api } from '../../api';
import { t } from '../../i18n/t';
import { EvidenceButton } from './EvidencePopover';
import type { BranchVM } from './model';

/**
 * A path split after a step (M2-02 rules): "When Amount > 500" with the step it leads to and its
 * "n of N", or "Owner decides" with the counts and why. The arm is a group named by its condition.
 */
export function BranchView({ api, runId, runN, branches }: { api: Api; runId: string; runN: number; branches: readonly BranchVM[] }) {
  if (branches.length === 0) return null;
  return (
    <div className="branch">
      <p className="branch-title">{t('path.branch.title')}</p>
      {branches.map((b) => (
        <div key={b.id} role="group" aria-label={b.heading} className={`branch-arm branch-${b.kind}`}>
          <div className="branch-head">
            <span className="branch-condition" dir="auto">{b.heading}</span>
            <EvidenceButton api={api} runId={runId} runN={runN} badge={b.badge} />
          </div>
          <div className="branch-step">
            <StepLabel name={b.stepName} llm={b.stepLlm} />
          </div>
          {b.body !== null && <p className="branch-body">{b.body}</p>}
          {b.counter !== null && <p className="muted">{b.counter}</p>}
        </div>
      ))}
    </div>
  );
}

/**
 * The label pair (ADR-0012): the wording, with a chip saying where it came from, and the Jira status
 * name always on the line below, so suggested wording never replaces the deterministic label.
 */
export function StepLabel({ name, llm }: { name: string; llm: string | null }) {
  return (
    <>
      <span className="step-labels">
        <span className="step-label" dir="auto">{llm ?? name}</span>
        {llm === null ? (
          <span className="lozenge lozenge-jira" title={t('labelSource.deterministic.tip')}>{t('labelSource.deterministic')}</span>
        ) : (
          <span className="lozenge lozenge-llm" title={t('labelSource.llm.tip')}>{t('labelSource.llm')}</span>
        )}
      </span>
      <span className="step-jira" dir="auto">{t('path.jiraName', { status: name })}</span>
    </>
  );
}
