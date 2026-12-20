import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { isNotFound, type Api } from '../../api';
import { Glyph } from '../../components/Icon';
import { t } from '../../i18n/t';
import { actorText } from './dialog';
import type { ActorDisplay, UserOption } from './procedureTypes';

/**
 * The procedure owner in the header, and for project admins a person picker (M2-08). The picker is
 * an accessible combobox on token styles (no Atlaskit emotion under the Forge CSP, BL 7655543339):
 * typing searches the project's people (`procedure.searchUsers`), arrows move, Enter picks, Esc
 * closes. Names appear only in the picker, because it assigns a person (docs/design/README.md).
 */
export const SEARCH_DEBOUNCE_MS = 300;

type Search = { kind: 'idle' } | { kind: 'searching' } | { kind: 'error' } | { kind: 'ok'; users: UserOption[] };

/** The search state, and the last results kept on screen while a newer search runs (no flicker). */
function useUserSearch(api: Api, query: string, open: boolean): { search: Search; users: UserOption[] } {
  const [search, setSearch] = useState<Search>({ kind: 'idle' });
  const [users, setUsers] = useState<UserOption[]>([]);
  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    setSearch({ kind: 'searching' });
    const timer = setTimeout(() => {
      api.searchUsers(query).then(
        (r) => {
          if (!live) return;
          const next: Search = isNotFound(r) ? { kind: 'error' } : { kind: 'ok', users: r.users };
          setSearch(next);
          setUsers(next.kind === 'ok' ? next.users : []);
        },
        () => {
          if (!live) return;
          setSearch({ kind: 'error' });
          setUsers([]);
        },
      );
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [api, query, open]);
  return { search, users };
}

/** What the status line says: searching, or how many people were found (BL-01 7883510083). */
function statusText(search: Search): string {
  if (search.kind === 'searching') return t('owner.searching');
  if (search.kind === 'ok' && search.users.length > 0) return t('owner.results', { count: search.users.length });
  return '';
}

/**
 * ARIA 1.2 combobox with list autocomplete (APG): the input owns `aria-expanded`, `aria-controls` and
 * `aria-activedescendant`; no option is active until the user presses an arrow key or points at one.
 */
function Combobox({ api, onPick, onClose }: { api: Api; onPick: (u: UserOption) => void; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(-1);
  const { search, users } = useUserSearch(api, query, true);
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const expanded = users.length > 0;
  const optionId = (i: number): string => `${listId}-${String(i)}`;
  const onKey = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Escape') onClose();
    else if (e.key === 'ArrowDown' && expanded) setActive((i) => Math.min(i + 1, users.length - 1));
    else if (e.key === 'ArrowUp' && expanded) setActive((i) => Math.max(i - 1, 0));
    else if (e.key === 'Enter' && users[active] !== undefined) onPick(users[active]);
    else return;
    e.preventDefault();
  };
  const status = statusText(search);
  return (
    <div className="owner-combobox">
      <label className="field-label" htmlFor={`${listId}-input`}>{t('owner.searchLabel')}</label>
      <input
        id={`${listId}-input`}
        ref={input}
        className="text-input"
        role="combobox"
        aria-expanded={expanded}
        aria-controls={expanded ? listId : undefined}
        aria-autocomplete="list"
        aria-activedescendant={expanded && users[active] !== undefined ? optionId(active) : undefined}
        aria-describedby={`${listId}-help`}
        value={query}
        maxLength={64}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(-1);
        }}
        onKeyDown={onKey}
      />
      <p id={`${listId}-help`} className="muted">{t('admin.owner.personHelp')}</p>
      <p className={search.kind === 'searching' ? 'muted' : 'visually-hidden'} role="status">{status}</p>
      {search.kind === 'error' && <p className="field-error"><Glyph name="status-error" />{t('owner.searchError')}</p>}
      {search.kind === 'ok' && users.length === 0 && <p className="muted">{t('owner.searchEmpty')}</p>}
      {expanded && (
        <ul id={listId} role="listbox" aria-label={t('admin.owner.person')} className="owner-options">
          {users.map((u, i) => (
            <li key={u.accountId} id={optionId(i)} role="option" aria-selected={i === active} className={i === active ? 'owner-option owner-option-active' : 'owner-option'} onMouseEnter={() => setActive(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(u)}>
              <span dir="auto">{u.displayName}</span>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="button" onClick={onClose}>{t('common.cancel')}</button>
    </div>
  );
}

export function OwnerPicker({ api, procedureId, owner, canAssign, onSaved }: { api: Api; procedureId: string; owner: ActorDisplay | null; canAssign: boolean; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const trigger = useRef<HTMLButtonElement>(null);
  const close = (): void => {
    setOpen(false);
    trigger.current?.focus();
  };
  const pick = (u: UserOption): void => {
    setStatus('saving');
    api.assignOwner(procedureId, u.accountId).then(
      (r) => {
        if ('ok' in r && r.ok) {
          setStatus('saved');
          close();
          onSaved();
        } else setStatus('error');
      },
      () => setStatus('error'),
    );
  };
  return (
    <div className="owner">
      {/* With names off the owner is a role: say "Owner assigned" (admin.md), not "Owner: the procedure owner". */}
      <p className="owner-label">{owner === null ? t('owner.none') : owner.kind === 'role' ? t('home.owner.assigned') : t('owner.label', { owner: actorText(owner) })}</p>
      {canAssign && !open && (
        <button ref={trigger} type="button" className="button" onClick={() => setOpen(true)}>
          {owner === null ? t('admin.owners.assign') : t('admin.owners.change')}
        </button>
      )}
      {canAssign && open && <Combobox api={api} onPick={pick} onClose={close} />}
      <p className="visually-hidden" role="status">{status === 'saved' ? t('admin.owner.saved') : ''}</p>
      {status === 'error' && <p className="field-error" role="alert"><Glyph name="status-error" />{t('owner.saveError')}</p>}
    </div>
  );
}
