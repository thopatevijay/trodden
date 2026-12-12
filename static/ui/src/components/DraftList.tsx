import { t } from '../i18n/t';
import type { DraftView } from '../api';

/**
 * The skeleton draft (M1-03): ordered steps with "n of N cases" and the transitions with counts.
 * Status names are untrusted text from Jira: React renders them as text only, capped by the server.
 * The full review screen is M2-07.
 */
export function DraftList({ draft }: { draft: DraftView }) {
  return (
    <section aria-labelledby="draft-steps">
      <p className="muted">{t('draft.meta.found', { count: draft.N })}</p>
      <p className="muted">{t('draft.meta.honesty')}</p>
      <h2 id="draft-steps" className="section-title">{t('skeleton.steps.title')}</h2>
      <ol className="steps">
        {draft.steps.map((s) => (
          <li key={s.key} className="step">
            <span className="step-name">{s.name}</span>
            <span className="evidence">{t('evidence.badgeLong', { n: s.n, total: s.N })}</span>
          </li>
        ))}
      </ol>
      <h2 className="section-title">{t('skeleton.edges.title')}</h2>
      <ul className="edges">
        {[...draft.edges].sort((a, b) => b.cases - a.cases || (a.from < b.from ? -1 : a.from > b.from ? 1 : a.to < b.to ? -1 : 1)).map((e) => (
          <li key={`${e.from}>${e.to}`} className="edge">
            <span>{t('skeleton.edges.row', { from: e.from, to: e.to })}</span>
            <span className="count">{t('skeleton.edges.cases', { count: e.cases })}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
