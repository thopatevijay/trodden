import { useEffect, useState } from 'react';
import { t } from '../../i18n/t';

/** The right rail shows from `md` (1024 px) up (home.md); below it, a collapsed section under the list. */
export const WIDE = '(min-width: 1024px)';

/** True while the media query matches; true where matchMedia is missing (the rail is the default). */
export function useMedia(query: string): boolean {
  const has = typeof window !== 'undefined' && typeof window.matchMedia === 'function';
  const [matches, setMatches] = useState(() => (has ? window.matchMedia(query).matches : true));
  useEffect(() => {
    if (!has) return undefined;
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    onChange();
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [has, query]);
  return matches;
}

function Steps() {
  return (
    <ol>
      <li>{t('home.how.1')}</li>
      <li>{t('home.how.2')}</li>
      <li>{t('home.how.3')}</li>
    </ol>
  );
}

/** "How it works" (home.md): a real sequence, so it is numbered. One copy in the DOM at any width. */
export function HowItWorks() {
  const wide = useMedia(WIDE);
  if (!wide) {
    return (
      <details className="how-compact">
        <summary>{t('home.how.toggle')}</summary>
        <Steps />
      </details>
    );
  }
  return (
    <aside className="rail" aria-labelledby="how">
      <h2 id="how">{t('home.how.title')}</h2>
      <Steps />
    </aside>
  );
}
