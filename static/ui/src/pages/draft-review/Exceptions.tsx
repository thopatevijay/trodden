import type { Api } from '../../api';
import { t } from '../../i18n/t';
import { EvidenceButton } from './EvidencePopover';
import type { ExceptionVM } from './model';

function Items({ api, runId, runN, items }: { api: Api; runId: string; runN: number; items: readonly ExceptionVM[] }) {
  return (
    <ul className="exceptions">
      {items.map((e) => (
        <li key={e.id} className="exception">
          <span dir="auto">{e.text}</span>
          <EvidenceButton api={api} runId={runId} runN={runN} badge={e.badge} />
        </li>
      ))}
    </ul>
  );
}

/**
 * Rework exceptions and outlier paths, each with "n of N" and its evidence. Shown, never hidden
 * (ADR-0007): outliers stay in N and are listed even though they are not steps.
 */
export function Exceptions({ api, runId, runN, rework, outliers }: { api: Api; runId: string; runN: number; rework: readonly ExceptionVM[]; outliers: readonly ExceptionVM[] }) {
  return (
    <>
      <section aria-labelledby="exceptions-title">
        <h2 id="exceptions-title" className="section-title">{t('exceptions.title')}</h2>
        {rework.length === 0 ? <p className="muted">{t('exceptions.empty')}</p> : <Items api={api} runId={runId} runN={runN} items={rework} />}
      </section>
      <section aria-labelledby="outliers-title">
        <h2 id="outliers-title" className="section-title">{t('outliers.title')}</h2>
        {outliers.length === 0 ? <p className="muted">{t('outliers.empty')}</p> : (
          <>
            <p className="muted">{t('outliers.body')}</p>
            <Items api={api} runId={runId} runN={runN} items={outliers} />
          </>
        )}
      </section>
    </>
  );
}
