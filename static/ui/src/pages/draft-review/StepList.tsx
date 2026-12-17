import type { Api } from '../../api';
import { Glyph } from '../../components/Icon';
import { t } from '../../i18n/t';
import { BranchView, StepLabel } from './BranchView';
import { EvidenceButton } from './EvidencePopover';
import type { StepVM } from './model';
import { stepEdit, type Review } from './review';
import { StepEditor } from './StepEditor';

/**
 * The ordered spine steps (M2-07). Each row: the wording with its source chip, the Jira name always
 * beside it (ADR-0012), the team, rework, and "n of N" opening the evidence. The left rail's weight
 * encodes support. Path splits follow the step they split from. M2-08 adds the row actions here.
 */
export function StepList({ api, runId, runN, rows, review = null }: { api: Api; runId: string; runN: number; rows: readonly StepVM[]; review?: Review | null }) {
  return (
    <ol className="path" aria-label={t('path.listAria')}>
      {rows.map((r) => {
        const owner = review?.wording[r.key] ?? r.owner ?? null;
        const edit = stepEdit(review, r.key, r.number, owner ?? r.llm ?? r.name);
        return (
        <li key={r.key} className={`path-step path-w${String(r.weight)}${edit?.rejected === true ? ' step-excluded' : ''}`}>
          <div className="step-row">
            <span className="step-number" aria-hidden="true">{r.number}</span>
            <div className="step-main">
              <StepLabel name={r.name} llm={r.llm} owner={owner} excluded={edit?.rejected === true} />
              <p className="step-meta">
                <span>{r.team}</span>
                {r.rework !== null && <span className="lozenge lozenge-rework"><Glyph name="refresh" />{r.rework}</span>}
              </p>
            </div>
            <EvidenceButton api={api} runId={runId} runN={runN} badge={r.badge} />
            {edit !== null && <div className="step-edit"><StepEditor edit={edit} /></div>}
          </div>
          <BranchView api={api} runId={runId} runN={runN} branches={r.splits} review={review} />
        </li>
        );
      })}
    </ol>
  );
}
