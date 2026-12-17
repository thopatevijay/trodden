import { useCallback, useEffect, useState } from 'react';
import { t } from '../i18n/t';
import { Glyph } from './Icon';

/** A flag stays this long unless dismissed first (it is also announced politely when it appears). */
export const FLAG_MS = 8_000;

export interface FlagContent {
  readonly title: string;
  readonly body?: string;
  readonly action?: { readonly label: string; readonly onClick: () => void };
}

/**
 * The success flag (`@atlaskit/flag` pattern, approve.md, admin.md, drift.md): bottom-left, the
 * `check-circle` icon, a title, an optional line and action, and a Dismiss button. The live region
 * is always in the DOM so the flag is announced when it appears (WCAG 4.1.3).
 */
export function FlagHost({ flag, onDismiss }: { flag: FlagContent | null; onDismiss: () => void }) {
  return (
    <div className="flags" role="status" aria-live="polite">
      {flag !== null && (
        <div className="flag">
          <Glyph name="check-circle" size="medium" />
          <div className="flag-content">
            <p className="flag-title">{flag.title}</p>
            {flag.body !== undefined && <p className="flag-body">{flag.body}</p>}
            {flag.action !== undefined && (
              <p className="flag-actions"><button type="button" className="link-button" onClick={flag.action.onClick}>{flag.action.label}</button></p>
            )}
          </div>
          <button type="button" className="flag-dismiss" aria-label={t('common.dismiss')} onClick={onDismiss}>
            <Glyph name="cross" />
          </button>
        </div>
      )}
    </div>
  );
}

/** One flag at a time: `show` replaces the current one; it clears itself after FLAG_MS. */
export function useFlag(): { flag: FlagContent | null; show: (f: FlagContent) => void; dismiss: () => void } {
  const [flag, setFlag] = useState<FlagContent | null>(null);
  useEffect(() => {
    if (flag === null) return undefined;
    const timer = setTimeout(() => setFlag(null), FLAG_MS);
    return () => clearTimeout(timer);
  }, [flag]);
  const dismiss = useCallback(() => setFlag(null), []);
  return { flag, show: setFlag, dismiss };
}
