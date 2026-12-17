import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { isNotFound, type Api } from '../../api';
import { t } from '../../i18n/t';
import { trapKeys } from './dialog';
import { Glyph } from '../../components/Icon';
import { Notice } from '../../components/Message';
import { Skeleton } from '../../components/Skeleton';
import type { Badge } from './model';
import type { Evidence, EvidencePage, IssueRef } from './types';

/**
 * "n of N" as a button that opens the cases behind the count (M2-07). The cases come from
 * `draft.evidence`, as the viewer: issues they cannot see, or that were deleted, are counted and never
 * listed, and the count itself never changes. Keyboard: Enter opens, Tab stays inside, Esc closes and
 * returns focus to the badge. Summaries are untrusted Jira text, rendered as text only.
 */
export function EvidenceButton({ api, runId, badge, runN }: { api: Api; runId: string; badge: Badge; runN: number }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    trigger.current?.focus();
  }, []);
  return (
    <>
      <button ref={trigger} type="button" className="evidence-badge" aria-label={badge.aria} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        <Glyph name="chart-bar" />
        <span className="badge-short">{badge.text}</span>
        <span className="badge-long">{badge.long}</span>
      </button>
      {open && <EvidencePopover api={api} runId={runId} badge={badge} runN={runN} onClose={close} />}
    </>
  );
}

type Load = { kind: 'loading' } | { kind: 'error' } | { kind: 'ok'; data: Evidence };

function useEvidence(api: Api, runId: string, badge: Badge, page: number): { load: Load; reload: () => void } {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setLoad({ kind: 'loading' });
    api.evidence(runId, badge.target, page).then(
      (r) => live && setLoad(isNotFound(r) ? { kind: 'error' } : { kind: 'ok', data: r }),
      () => live && setLoad({ kind: 'error' }),
    );
    return () => {
      live = false;
    };
  }, [api, runId, badge.target, page, tick]);
  return { load, reload: () => setTick((n) => n + 1) };
}

function IssueList({ api, items }: { api: Api; items: readonly IssueRef[] }) {
  if (items.length === 0) return null;
  return (
    <ul className="evidence-list">
      {items.map((i) => (
        <li key={i.id}>
          <a
            href={`/browse/${encodeURIComponent(i.key)}`}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => {
              e.preventDefault();
              api.openIssue(i.key);
            }}
          >
            <span className="evidence-key">{i.key}</span>{' '}
            <span className="evidence-summary" dir="auto">{i.summary}</span>
            <span className="visually-hidden">{t('common.newTab')}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

function NotListed({ page }: { page: EvidencePage }) {
  if (page.hidden === 0 && page.deleted === 0) return null;
  return (
    <p className="muted evidence-unlisted">
      {page.hidden > 0 && <span>{t('evidence.notVisible', { count: page.hidden })}</span>}
      {page.deleted > 0 && <span>{t('evidence.deleted', { count: page.deleted })}</span>}
      <span>{t('evidence.stillCounted')}</span>
    </p>
  );
}

function Pager({ data, setPage }: { data: Evidence; setPage: (p: number) => void }) {
  if (data.pages <= 1) return null;
  return (
    <div className="evidence-pager">
      <button type="button" className="button" disabled={data.page === 0} onClick={() => setPage(data.page - 1)}>{t('evidence.prev')}</button>
      <span aria-live="polite">{t('evidence.page', { page: data.page + 1, pages: data.pages })}</span>
      <button type="button" className="button" disabled={data.page >= data.pages - 1} onClick={() => setPage(data.page + 1)}>{t('evidence.next')}</button>
    </div>
  );
}

function Counter({ api, data }: { api: Api; data: Evidence }) {
  const c = data.counter;
  if (c === null || c.matchedSkipped.total + c.tookUnmatched.total === 0) return null;
  return (
    <section className="evidence-counter">
      <h3>{t('evidence.counterTitle')}</h3>
      {c.matchedSkipped.total > 0 && <p>{t('evidence.matchedSkipped', { count: c.matchedSkipped.total })}</p>}
      <IssueList api={api} items={c.matchedSkipped.items} />
      <NotListed page={c.matchedSkipped} />
      {c.tookUnmatched.total > 0 && <p>{t('evidence.tookUnmatched', { count: c.tookUnmatched.total })}</p>}
      <IssueList api={api} items={c.tookUnmatched.items} />
      <NotListed page={c.tookUnmatched} />
    </section>
  );
}

function Body({ api, load, reload, setPage }: { api: Api; load: Load; reload: () => void; setPage: (p: number) => void }) {
  if (load.kind === 'loading') {
    return (
      <div aria-busy="true">
        <p className="muted" role="status">{t('evidence.loading')}</p>
        <Skeleton shape="line" lines={[70, 55, 70]} />
      </div>
    );
  }
  if (load.kind === 'error') {
    return (
      <Notice tone="danger">
        <p>{t('evidence.error')}</p>
        <p className="actions"><button type="button" className="button button-primary" onClick={reload}>{t('common.retry')}</button></p>
      </Notice>
    );
  }
  const d = load.data;
  return (
    <>
      {d.n === 0 && <p>{t('evidence.zero')}</p>}
      <IssueList api={api} items={d.items} />
      <NotListed page={d} />
      <Pager data={d} setPage={setPage} />
      <Counter api={api} data={d} />
    </>
  );
}

export function EvidencePopover({ api, runId, badge, runN, onClose }: { api: Api; runId: string; badge: Badge; runN: number; onClose: () => void }) {
  const titleId = useId();
  const [page, setPage] = useState(0);
  const { load, reload } = useEvidence(api, runId, badge, page);
  // Focus moves to the header (components.md §1); Close is next in the Tab order, as it is on screen.
  const headRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => headRef.current?.focus(), []);
  return (
    <div className="evidence-layer">
      <div className="evidence-backdrop" aria-hidden="true" onClick={onClose} />
      <div className="evidence-popover" role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={(e) => trapKeys(e, onClose)}>
        <div className="evidence-head">
          <h2 id={titleId} ref={headRef} tabIndex={-1}>{badge.title}</h2>
          <button type="button" className="button evidence-close" onClick={onClose}>{t('common.close')}</button>
        </div>
        <p className="muted">{t('evidence.source', { total: runN })}</p>
        <Body api={api} load={load} reload={reload} setPage={setPage} />
      </div>
    </div>
  );
}
