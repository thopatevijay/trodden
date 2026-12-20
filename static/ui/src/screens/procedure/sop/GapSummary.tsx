import type { Api } from '../../../api';
import { t } from '../../../i18n/t';
import { Badge } from '../../../components/Icon';
import { Notice } from '../../../components/Message';
import { EvidenceButton } from '../../../pages/draft-review/EvidencePopover';
import { badge } from '../../../pages/draft-review/model';
import { mappingText, stepLabel } from './format';
import type { Gaps, SopView } from './sopApi';

/**
 * The three gap lists (M3-02), counted over confirmed matches only by the server's domain core:
 * practised but not written (each step opens its M2-07 evidence), written but never practised
 * ("0 of n" with the condition), and couldn't match. Sentences are plain text.
 */
export interface GapSummaryProps {
  readonly gaps: Gaps;
  readonly view: Pick<SopView, 'steps' | 'allowed' | 'sentences'>;
  readonly api: Api;
  readonly runId: string;
}

function Group({ id, title, body, count, provisional, children }: { id: string; title: string; body: string; count: number; provisional: boolean; children: React.ReactNode }) {
  return (
    <section className="sop-gap" aria-labelledby={id}>
      <h4 id={id} className="sop-gap-title">
        {title} <Badge family="neutral" icon="chart-bar">{t(provisional ? 'sop.gap.countProvisional' : 'sop.gap.count', { count })}</Badge>
      </h4>
      <p className="muted">{body}</p>
      {count === 0 ? <p className="muted">{t('sop.gap.none')}</p> : <ul className="sop-gap-list">{children}</ul>}
    </section>
  );
}

export function GapSummary({ gaps, view, api, runId }: GapSummaryProps) {
  const text = (idx: number): string => view.sentences.find((s) => s.idx === idx)?.text ?? '';
  const N = view.steps[0]?.support.N ?? 0;
  // Counted over confirmed matches only: while suggestions wait, a count can still change (BL-01 7883510337).
  const provisional = gaps.pending.length > 0;
  return (
    <div className="sop-gaps">
      <h3 className="sop-h3">{t('sop.gaps.title')}</h3>
      <p className="muted">{t('sop.gaps.help')}</p>
      {provisional && <Notice tone="information"><p>{t('sop.gap.pending', { count: gaps.pending.length })}</p></Notice>}
      <Group id="sop-gap-practised" title={t('sop.gap.practised.title')} body={t('sop.gap.practised.body')} count={gaps.practisedNotWritten.length} provisional={provisional}>
        {gaps.practisedNotWritten.map((s) => (
          <li key={s.key} className="sop-gap-item">
            <span>{stepLabel(s, view, s.key)}</span>
            <EvidenceButton api={api} runId={runId} runN={N} badge={badge(s.support.n, s.support.N, { stepKey: s.key }, 'evidence.title')} />
          </li>
        ))}
      </Group>
      <Group id="sop-gap-written" title={t('sop.gap.written.title')} body={t('sop.gap.written.body')} count={gaps.writtenNeverPractised.length} provisional={provisional}>
        {gaps.writtenNeverPractised.map((w) => {
          const mapping = view.sentences.find((s) => s.idx === w.idx)?.mapping;
          return (
            <li key={w.idx} className="sop-gap-item sop-gap-written">
              <span className="sop-sentence">{text(w.idx)}</span>
              {mapping !== undefined && mapping !== null && <span className="muted">{mappingText(mapping, view)}</span>}
              <Badge family="warning" icon="warning">{t('sop.match.count', { k: 0, n: w.n })}</Badge>
            </li>
          );
        })}
      </Group>
      <Group id="sop-gap-unmatched" title={t('sop.gap.unmatched.title')} body={t('sop.gap.unmatched.body')} count={gaps.couldntMatch.length} provisional={provisional}>
        {gaps.couldntMatch.map((idx) => (
          <li key={idx} className="sop-gap-item">
            <span className="sop-sentence">{text(idx)}</span>
          </li>
        ))}
      </Group>
    </div>
  );
}
