import { useId, useRef, useState, type ChangeEvent } from 'react';
import { Glyph } from '../../../components/Icon';
import { t, type MessageKey } from '../../../i18n/t';
import { REFUND_SOP, SOP_MAX_CHARS, SOP_MAX_SENTENCES, splitSop } from './shared';

/** Files up to 100 KB, `.md` or `.txt` only, read as text in the browser; nothing else is ever sent. */
export const FILE_MAX_BYTES = 100 * 1024;
const FILE_TYPES = /\.(md|txt)$/i;

export interface SopInputProps {
  /** The sample project only: offer "Use the sample SOP". */
  readonly isSample: boolean;
  readonly busy: boolean;
  readonly onCompare: (text: string) => void;
  readonly onCancel?: (() => void) | undefined;
}

/** What the counters say about the text: the server's caps, measured with the server's splitter. */
function measure(text: string): { chars: number; sentences: number; error: MessageKey | null } {
  const chars = [...text].length;
  if (chars > SOP_MAX_CHARS) return { chars, sentences: 0, error: 'sop.paste.overChars' };
  const split = splitSop(text);
  if (split.ok) return { chars, sentences: split.sentences.length, error: null };
  if (split.error === 'too_many_sentences') return { chars, sentences: split.actual ?? SOP_MAX_SENTENCES + 1, error: 'sop.paste.overSentences' };
  return { chars, sentences: 0, error: null };
}

export function SopInput({ isSample, busy, onCompare, onCancel }: SopInputProps) {
  const [text, setText] = useState('');
  const [fileError, setFileError] = useState<MessageKey | null>(null);
  const [empty, setEmpty] = useState(false);
  const ids = { area: useId(), limit: useId(), counter: useId(), error: useId(), file: useId() };
  const fileRef = useRef<HTMLInputElement>(null);
  const m = measure(text);
  const error = m.error === 'sop.paste.overChars' ? t(m.error, { chars: m.chars, max: SOP_MAX_CHARS }) : m.error === 'sop.paste.overSentences' ? t(m.error, { sentences: m.sentences, max: SOP_MAX_SENTENCES }) : empty ? t('sop.paste.empty') : null;
  const pick = (e: ChangeEvent<HTMLInputElement>): void => {
    const file = e.target.files?.[0];
    e.target.value = '';
    setFileError(null);
    if (file === undefined) return;
    if (!FILE_TYPES.test(file.name)) return setFileError('sop.file.badType');
    if (file.size > FILE_MAX_BYTES) return setFileError('sop.file.tooBig');
    const reader = new FileReader();
    reader.onload = () => setText(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => setFileError('sop.file.unreadable');
    reader.readAsText(file);
  };
  const compare = (): void => {
    if (text.trim() === '') return setEmpty(true);
    if (m.error === null) onCompare(text);
  };
  return (
    <div className="sop-input">
      <label htmlFor={ids.area} className="field-label">{t('sop.paste.label')}</label>
      <textarea
        id={ids.area}
        className="textarea sop-textarea"
        rows={8}
        value={text}
        aria-describedby={`${ids.limit} ${ids.counter}${error === null ? '' : ` ${ids.error}`}`}
        aria-invalid={error !== null}
        onChange={(e) => (setText(e.target.value), setEmpty(false))}
      />
      <p id={ids.limit} className="muted">{t('sop.paste.limit', { max: SOP_MAX_CHARS, maxSentences: SOP_MAX_SENTENCES })}</p>
      <p id={ids.counter} className="muted sop-counter" aria-live="polite">{t('sop.paste.counter', { chars: m.chars, max: SOP_MAX_CHARS, sentences: m.sentences })}</p>
      {error !== null && <p id={ids.error} className="field-error" role="alert"><Glyph name="status-error" />{error}</p>}
      {/* The native file control shows browser text ("No file chosen") outside the catalogue: the input is
          hidden and a catalogue-labelled button opens it (7704107095 item 6). */}
      <p className="sop-file">
        <input id={ids.file} ref={fileRef} className="visually-hidden" type="file" tabIndex={-1} aria-labelledby={`${ids.file}-button`} accept=".md,.txt,text/markdown,text/plain" onChange={pick} />
        <button id={`${ids.file}-button`} type="button" className="button" onClick={() => fileRef.current?.click()}>{t('sop.file.label')}</button>
      </p>
      {fileError !== null && <p className="field-error" role="alert"><Glyph name="status-error" />{t(fileError)}</p>}
      <p className="actions">
        <button type="button" className="button button-primary" disabled={busy || m.error !== null} aria-busy={busy} onClick={compare}>{t('sop.compare')}</button>
        {isSample && <button type="button" className="button" disabled={busy} onClick={() => (setText(REFUND_SOP), setEmpty(false))}>{t('sop.sample')}</button>}
        {onCancel !== undefined && <button type="button" className="button" disabled={busy} onClick={onCancel}>{t('common.cancel')}</button>}
      </p>
      {isSample && <p className="muted">{t('sop.sampleHelp')}</p>}
    </div>
  );
}
