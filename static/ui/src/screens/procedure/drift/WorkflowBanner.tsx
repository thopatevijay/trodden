import { Glyph } from '../../../components/Icon';
import { Notice } from '../../../components/Message';
import { t } from '../../../i18n/t';
import type { DriftCase, DriftListView } from './driftApi';

export interface WorkflowBannerProps {
  readonly change: NonNullable<DriftListView['workflowChange']>;
  readonly version: number;
  /** Owner or project admin: show "Find the procedure again"; others see the read-only line. */
  readonly canDecide: boolean;
  readonly onFindAgain?: (() => void) | undefined;
  readonly openIssue: (key: string) => void;
}

/**
 * "Workflow changed since vN" (drift.md, ADR-0024): a case went through a status the version doesn't
 * know. Not an alert and never counted as drift; the unknown statuses are named as the viewer, now,
 * and the cases that couldn't be compared are listed.
 */
export function WorkflowBanner({ change, version, canDecide, onFindAgain, openIssue }: WorkflowBannerProps) {
  const shown = change.cases.filter((c): c is DriftCase & { key: string } => c.key !== null);
  return (
    // Not drift (drift.md): the neutral `status.workflowChanged` pattern with `data-flow`, never the warning look.
    <Notice tone="neutral" className="workflow-banner" role="status">
      <h3 className="workflow-title"><Glyph name="data-flow" />{t('drift.workflow.title', { version })}</h3>
      <p>{t('drift.workflow.body', { version })}</p>
      <ul className="plain-list">
        {change.statuses.map((s) => (
          <li key={s.id}>{t('drift.workflow.newStatus', { status: s.name ?? t('issuePanel.step.unnamed', { id: s.id }) })}</li>
        ))}
      </ul>
      <h4 className="drift-h4">{t('drift.workflow.cases', { count: change.checks })}</h4>
      <ul className="drift-cases">
        {shown.map((c) => (
          <li key={c.id}>
            <button type="button" className="link-button" onClick={() => openIssue(c.key)}>{c.key}</button>
          </li>
        ))}
      </ul>
      {canDecide && onFindAgain !== undefined ? (
        <p className="actions"><button type="button" className="button" onClick={onFindAgain}>{t('draft.approved.findAgain')}</button></p>
      ) : (
        <p className="muted workflow-readonly">{t('drift.readOnly')}</p>
      )}
    </Notice>
  );
}
