import type { ReactNode } from 'react';
import { t } from '../i18n/t';
import { Glyph, type GlyphName } from './Icon';

/** A message block's appearance (components.md §11). Neutral is the empty state: no icon. */
export type Tone = 'neutral' | 'danger' | 'information' | 'warning' | 'success';

const TONE_ICON: Readonly<Record<Tone, GlyphName | null>> = {
  neutral: null,
  danger: 'status-error',
  information: 'status-information',
  warning: 'status-warning',
  success: 'status-success',
};

export interface Action {
  readonly label: string;
  readonly onClick: () => void;
}

/**
 * The shared section-message shape (components.md §11): the appearance's icon, then the content.
 * Every message block on every screen renders through this, so each appearance carries its icon.
 */
export function Notice({ tone, children, className = '', role, id }: { tone: Tone; children: ReactNode; className?: string; role?: 'status' | 'alert'; id?: string }) {
  const icon = TONE_ICON[tone];
  return (
    <div className={`message message-${tone}${icon === null ? '' : ' message-icon'}${className === '' ? '' : ` ${className}`}`} {...(role === undefined ? {} : { role })} {...(id === undefined ? {} : { id })}>
      {icon !== null && <Glyph name={icon} size="medium" />}
      <div className="message-content">{children}</div>
    </div>
  );
}

/** A message block (any appearance) with a heading and optional actions; shared by every page. */
export function Message({ tone, title, body, meta, action, secondary, level = 2, role, className }: { tone: Tone; title: string; body?: string; meta?: string; action?: Action; secondary?: Action; level?: 1 | 2 | 3; role?: 'status' | 'alert'; className?: string }) {
  const Heading = level === 3 ? 'h3' : level === 1 ? 'h1' : 'h2';
  return (
    <Notice tone={tone} {...(role === undefined ? {} : { role })} {...(className === undefined ? {} : { className })}>
      <Heading>{title}</Heading>
      {body !== undefined && <p>{body}</p>}
      {meta !== undefined && <p className="muted">{meta}</p>}
      {(action !== undefined || secondary !== undefined) && (
        <p className="actions">
          {action !== undefined && <button type="button" className="button button-primary" onClick={action.onClick}>{action.label}</button>}
          {secondary !== undefined && <button type="button" className="button" onClick={secondary.onClick}>{secondary.label}</button>}
        </p>
      )}
    </Notice>
  );
}

/** A whole page with nothing to show: its message title is the page's one h1 (WCAG 1.3.1, 2.4.6). */
export function NotFoundPage() {
  return (
    <main className="page">
      <Message tone="neutral" level={1} title={t('common.notFound.title')} body={t('common.notFound.body')} />
    </main>
  );
}
