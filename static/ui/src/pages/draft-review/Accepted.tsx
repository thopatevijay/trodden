import { t } from '../../i18n/t';
import type { AcceptedChangeView, AcceptedView } from './procedureTypes';

/**
 * Owner-accepted comment activities in an approved version (ADR-0032). Always marked "accepted from
 * comments" with their distinct-case count, never numbered and never an evidence badge: they are not
 * counted steps. Labels are untrusted LLM wording, rendered as plain text.
 */

/** "Also done (accepted from comments, N cases): <label>", the same wording agents receive. */
export function acceptedText(a: Pick<AcceptedView, 'label' | 'cases'>): string {
  return t('accepted.line', { count: a.cases, label: a.label });
}

/** The approved page's list of the current version's accepted activities, each with its anchor step. */
export function AcceptedList({ items, stepName }: { items: readonly AcceptedView[]; stepName: (key: string) => string }) {
  if (items.length === 0) return null;
  return (
    <section className="accepted" aria-labelledby="accepted-title">
      <h2 id="accepted-title" className="section-title">{t('accepted.section.title')}</h2>
      <p className="muted">{t('accepted.section.body')}</p>
      <ul className="accepted-list">
        {items.map((a) => (
          <li key={`${a.afterStepKey}:${a.label}`}>
            <span dir="auto">{acceptedText(a)}</span>
            <span className="accepted-after muted" dir="auto">{t('accepted.after', { step: a.step ?? stepName(a.afterStepKey) })}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Accepted activities added or removed between two versions (history and "Changes from vN"). */
export function AcceptedChanges({ rows }: { rows: readonly AcceptedChangeView[] }) {
  if (rows.length === 0) return null;
  return (
    <ul className="accepted-changes">
      {rows.map((r) => (
        <li key={`${r.kind}:${r.afterStepKey}:${r.label}`}>
          <span className={`diff-kind diff-kind-${r.kind}`}>{t(r.kind === 'added' ? 'diff.acceptedAdded' : 'diff.acceptedRemoved')}</span>{' '}
          <span dir="auto">{acceptedText(r)}</span>
          <span className="accepted-after muted" dir="auto">{t('accepted.after', { step: r.step })}</span>
        </li>
      ))}
    </ul>
  );
}
