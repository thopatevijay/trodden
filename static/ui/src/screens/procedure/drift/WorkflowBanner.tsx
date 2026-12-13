import { t } from '../../../i18n/t';
import type { DriftListView } from './driftApi';

/**
 * "Workflow changed since vN" (drift.md, ADR-0024): a case went through a status the version doesn't
 * know. Not an alert and never counted as drift; the unknown statuses are named as the viewer, now.
 */
export function WorkflowBanner({ change, version }: { change: NonNullable<DriftListView['workflowChange']>; version: number }) {
  return (
    <div className="message message-warning workflow-banner" role="status">
      <h3>{t('drift.workflow.title', { version })}</h3>
      <p>{t('drift.workflow.body', { version })}</p>
      <ul className="plain-list">
        {change.statuses.map((s) => (
          <li key={s.id}>{t('drift.workflow.newStatus', { status: s.name ?? t('issuePanel.step.unnamed', { id: s.id }) })}</li>
        ))}
      </ul>
      <p className="muted">{t('drift.workflow.cases', { count: change.checks })}</p>
    </div>
  );
}
