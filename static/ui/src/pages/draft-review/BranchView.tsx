import type { Api } from '../../api';
import { Glyph } from '../../components/Icon';
import { t } from '../../i18n/t';
import { EvidenceButton } from './EvidencePopover';
import type { BranchVM } from './model';
import { stepEdit, type Review } from './review';
import { StepEditor } from './StepEditor';

/**
 * Path splits after a step (M2-02 rules). Every case at the split is in one arm: the condition arm
 * ("When Amount > 500", its step and "n of N") or "Owner decides" with its step, then "Otherwise"
 * with its own count. Each arm is a group named by its condition.
 */
export function BranchView({ api, runId, runN, branches, review = null }: { api: Api; runId: string; runN: number; branches: readonly BranchVM[]; review?: Review | null }) {
  if (branches.length === 0) return null;
  return (
    <div className="branch">
      <p className="branch-title"><Glyph name="branch" />{t('path.branch.title')}</p>
      {branches.map((b) => (
        <div key={b.id} className="branch-split">
          {b.source !== null && <p className="branch-source">{b.source}</p>}
          {b.body !== null && <p className="branch-body">{b.body}</p>}
          <div role="group" aria-label={b.heading} className={`branch-arm branch-${b.kind}`}>
            <div className="branch-head">
              <span className="branch-condition" dir="auto">{b.heading}</span>
              <EvidenceButton api={api} runId={runId} runN={runN} badge={b.badge} />
            </div>
            <BranchStep b={b} review={review} />
            {b.counter !== null && <p className="muted">{b.counter}</p>}
          </div>
          {b.otherwise !== null && (
            <div role="group" aria-label={b.otherwise.heading} className="branch-arm branch-otherwise">
              <div className="branch-head">
                <span className="branch-condition">{b.otherwise.heading}</span>
                <EvidenceButton api={api} runId={runId} runN={runN} badge={b.otherwise.badge} />
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function BranchStep({ b, review }: { b: BranchVM; review: Review | null }) {
  const owner = review?.wording[b.stepKey] ?? b.stepOwner ?? null;
  const edit = stepEdit(review, b.stepKey, null, owner ?? b.stepLlm ?? b.stepName);
  return (
    <div className={edit?.rejected === true ? 'branch-step step-excluded' : 'branch-step'}>
      <StepLabel name={b.stepName} llm={b.stepLlm} owner={owner} excluded={edit?.rejected === true} />
      <p className="step-meta"><span>{b.stepTeam}</span></p>
      {edit !== null && <StepEditor edit={edit} />}
    </div>
  );
}

/**
 * The label pair (ADR-0012): the wording, with a chip saying where it came from, and the Jira status
 * name always on the line below, so suggested wording never replaces the deterministic label.
 */
export function StepLabel({ name, llm, owner = null, excluded = false }: { name: string; llm: string | null; owner?: string | null; excluded?: boolean }) {
  return (
    <>
      <span className="step-labels">
        <span className="step-label" dir="auto">{owner ?? llm ?? name}</span>
        {owner !== null ? (
          <span className="lozenge lozenge-owner" title={t('labelSource.owner.tip')}><Glyph name="edit" />{t('labelSource.owner')}</span>
        ) : llm === null ? (
          <span className="lozenge lozenge-jira" title={t('labelSource.deterministic.tip')}><Glyph name="database" />{t('labelSource.deterministic')}</span>
        ) : (
          <span className="lozenge lozenge-llm" title={t('labelSource.llm.tip')}><Glyph name="ai-generative-text-summary" />{t('labelSource.llm')}</span>
        )}
        {excluded && <span className="lozenge lozenge-excluded">{t('path.excluded')}</span>}
      </span>
      <span className="step-jira" dir="auto">{t('path.jiraName', { status: name })}</span>
    </>
  );
}
