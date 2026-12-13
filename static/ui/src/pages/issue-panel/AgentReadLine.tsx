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
  const time = new Intl.DateTimeFormat(undefined, { timeStyle: 'short', timeZone }).format(read.at);
  const today = dayOf(read.at, timeZone) === dayOf(now, timeZone);
  const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone }).format(read.at);
  const text = today ? t('issuePanel.reads.item', { surface, version: read.versionN, time }) : t('issuePanel.reads.itemDate', { surface, version: read.versionN, date, time });
  return (
    <p className="ip-read">
      <time dateTime={new Date(read.at).toISOString()}>{text}</time>
      {read.onBehalf !== undefined && <span className="ip-read-who"> {t('issuePanel.reads.onBehalf', { name: read.onBehalf })}</span>}
    </p>
  );
}
