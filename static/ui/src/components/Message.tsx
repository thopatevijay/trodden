import { t } from '../i18n/t';

/** A message block (neutral, danger, information) with optional actions; shared by every page. */
export interface Action {
  readonly label: string;
  readonly onClick: () => void;
}

export function Message({ tone, title, body, meta, action, secondary, level = 2 }: { tone: 'neutral' | 'danger' | 'information'; title: string; body?: string; meta?: string; action?: Action; secondary?: Action; level?: 1 | 2 | 3 }) {
  const Heading = level === 3 ? 'h3' : level === 1 ? 'h1' : 'h2';
  return (
    <div className={`message message-${tone}`}>
      <Heading>{title}</Heading>
      {body !== undefined && <p>{body}</p>}
      {meta !== undefined && <p className="muted">{meta}</p>}
      {(action !== undefined || secondary !== undefined) && (
        <p className="actions">
          {action !== undefined && <button type="button" className="button button-primary" onClick={action.onClick}>{action.label}</button>}
          {secondary !== undefined && <button type="button" className="button" onClick={secondary.onClick}>{secondary.label}</button>}
        </p>
      )}
    </div>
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
