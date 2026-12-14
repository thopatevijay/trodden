import { useEffect, useId, useRef, useState } from 'react';
import { t } from '../../i18n/t';

/** ADR-0012: owner wording is one line of plain text, up to 80 characters. */
export const WORDING_MAX = 80;

/** The owner's review edits for one step (M2-08): reword it, or leave it out of this version. */
export interface StepEdit {
  readonly stepKey: string;
  readonly number: number | null;
  /** The label shown now (owner, else LLM, else Jira name). */
  readonly label: string;
  readonly rejected: boolean;
  readonly onWording: (stepKey: string, wording: string | null) => void;
  readonly onToggle: (stepKey: string) => void;
}

const isControl = (ch: string): boolean => {
  const c = ch.codePointAt(0) ?? 0;
  return c < 0x20 || (c >= 0x7f && c <= 0x9f) || c === 0x2028 || c === 0x2029;
};

/** Trimmed, one line, 1–80 characters, no control characters; `null` when it can't be saved. */
export function cleanWording(raw: string): string | null {
  const s = raw.trim();
  return s === '' || [...s].length > WORDING_MAX || [...s].some(isControl) ? null : s;
}

function Editor({ edit, onDone }: { edit: StepEdit; onDone: () => void }) {
  const [value, setValue] = useState(edit.label);
  const [invalid, setInvalid] = useState(false);
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.select(), []);
  const save = (): void => {
    const clean = cleanWording(value);
    if (clean === null) return setInvalid(true);
    edit.onWording(edit.stepKey, clean);
    return onDone();
  };
  return (
    <div className="wording-editor">
      <label className="field-label" htmlFor={id}>{t('path.wordingAria', { label: edit.label })}</label>
      <input
        id={id}
        ref={input}
        className="text-input"
        value={value}
        maxLength={WORDING_MAX}
        aria-invalid={invalid}
        aria-describedby={`${id}-help`}
        dir="auto"
        onChange={(e) => {
          setValue(e.target.value);
          setInvalid(false);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            save();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            onDone();
          }
        }}
      />
      <p id={`${id}-help`} className={invalid ? 'field-error' : 'muted'}>{invalid ? t('path.wordingError') : t('path.wordingLimit')}</p>
      <p className="actions">
        <button type="button" className="button button-primary" onClick={save}>{t('path.wordingSave')}</button>
        <button type="button" className="button" onClick={onDone}>{t('common.cancel')}</button>
      </p>
    </div>
  );
}

/** Row actions: an "Actions" disclosure (44 px targets at 375; Esc closes it and returns focus); shown only to the owner or a project admin. */
export function StepEditor({ edit }: { edit: StepEdit }) {
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const done = (): void => {
    setEditing(false);
    setTimeout(() => trigger.current?.focus(), 0);
  };
  if (editing) return <Editor edit={edit} onDone={done} />;
  return (
    <div className="step-actions" onBlur={(e) => open && !e.currentTarget.contains(e.relatedTarget) && setOpen(false)} onKeyDown={(e) => open && e.key === 'Escape' && (e.stopPropagation(), setOpen(false), trigger.current?.focus())}>
      <button ref={trigger} type="button" className="button actions-trigger" aria-expanded={open} aria-controls={menuId} aria-label={edit.number === null ? t('path.actionsAriaBranch', { label: edit.label }) : t('path.actionsAria', { number: edit.number, label: edit.label })} onClick={() => setOpen((o) => !o)}>
        {t('path.actions')}
      </button>
      {open && (
        <ul id={menuId} className="actions-menu">
          {!edit.rejected && (
            <li>
              <button type="button" className="actions-item" onClick={() => (setOpen(false), setEditing(true))}>{t('path.action.editWording')}</button>
            </li>
          )}
          <li>
            <button type="button" className="actions-item" onClick={() => (setOpen(false), edit.onToggle(edit.stepKey), trigger.current?.focus())}>
              {edit.rejected ? t('path.action.include') : t('path.action.exclude')}
            </button>
          </li>
        </ul>
      )}
    </div>
  );
}
