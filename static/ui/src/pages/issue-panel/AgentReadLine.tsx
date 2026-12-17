import { formatDateTime } from '../../i18n/format';
import { t, type MessageKey } from '../../i18n/t';
import type { AgentRead, ReadSurface } from './types';

const SURFACE: Readonly<Record<ReadSurface, MessageKey>> = {
  action: 'history.reads.surface.rovo',
  mcp: 'history.reads.surface.mcp',
  skill_md: 'history.reads.surface.skill',
};

const dayOf = (at: number, timeZone: string | undefined): string => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);

/**
 * "Rovo agent read v1 at 10:42" (ADR-0013: every agent read is shown on the issue panel). The time is in
 * the viewer's time zone, with the date when it isn't today. Who asked is shown only when the payload
 * carries `onBehalf`, which the server sends only with "Show names" on (ADR-0026).
 */
export function AgentReadLine({ read, timeZone, now = Date.now() }: { read: AgentRead | null; timeZone?: string | undefined; now?: number }) {
  if (read === null) return <p className="ip-muted">{t('issuePanel.reads.none')}</p>;
  const surface = t(SURFACE[read.surface]);
  const time = formatDateTime(read.at, { timeZone, style: 'time' });
  const today = dayOf(read.at, timeZone) === dayOf(now, timeZone);
  const date = formatDateTime(read.at, { timeZone, style: 'date' });
  // The date and the time stay together on one line ("… on 10 Dec 2026 at 10:42"): no break inside them or before the time.
  const nb = (s: string): string => s.replace(/ /g, '\u00a0');
  const raw = today ? t('issuePanel.reads.item', { surface, version: read.versionN, time: nb(time) }) : t('issuePanel.reads.itemDate', { surface, version: read.versionN, date: nb(date), time: nb(time) });
  const text = raw.replace(/ (?=[^ ]+$)/, '\u00a0');
  return (
    <p className="ip-read">
      <time dateTime={new Date(read.at).toISOString()}>{text}</time>
      {read.onBehalf !== undefined && <span className="ip-read-who"> {t('issuePanel.reads.onBehalf', { name: read.onBehalf })}</span>}
    </p>
  );
}
