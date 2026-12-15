import Button from '@atlaskit/button/new';
import SectionMessage from '@atlaskit/section-message';
import { useCallback, useEffect, useId, useState } from 'react';
import { isNotFound } from '../../api';
import { t, type MessageKey } from '../../i18n/t';
import { isTeamFieldView, type TeamFieldApi, type TeamFieldOption, type TeamFieldView } from './teamFieldApi';

/**
 * "Team field" on the project page (ADR-0033, docs/design/screens/home.md "Team field setting"). Everyone
 * who can browse sees which kind of field is in effect; a project admin or a procedure owner can choose a
 * single-select or radio field. The field list is read only for them (`teamField.options`), and the
 * server re-checks who may change it. Field names are untrusted text, rendered as text (ADR-0012).
 * Buttons use the default appearance: the page's one primary action is in the work-type list.
 */

type Loaded = 'loading' | 'failed' | 'hidden' | TeamFieldView;
type Status = null | 'saving' | 'saved' | 'error' | 'refused';

function currentKey(v: TeamFieldView): MessageKey {
  return v.source === 'setting' ? 'teamField.current.setting' : v.source === 'sample' ? 'teamField.current.sample' : 'teamField.current.none';
}

const Current = ({ view }: { view: TeamFieldView }) => <p className="team-field-current">{t(currentKey(view))}</p>;

/** An error outcome with a "Try again" button (default appearance). */
function ErrorBlock({ messageKey, retry }: { messageKey: MessageKey; retry: () => void }) {
  return (
    <SectionMessage appearance="error" title={t(messageKey)}>
      <div className="team-field-retry">
        <Button onClick={retry}>{t('common.retry')}</Button>
      </div>
    </SectionMessage>
  );
}

function ReadOnly({ view }: { view: TeamFieldView }) {
  return (
    <>
      <Current view={view} />
      <p className="muted">{t('teamField.help')}</p>
      <p className="muted">{t('teamField.readOnly')}</p>
    </>
  );
}

/** Option text: the name, plus the ID when two fields share a name. */
function labelsOf(fields: readonly TeamFieldOption[]): Map<string, string> {
  const count = new Map<string, number>();
  for (const f of fields) count.set(f.name, (count.get(f.name) ?? 0) + 1);
  return new Map(fields.map((f) => [f.id, (count.get(f.name) ?? 0) > 1 ? t('teamField.option.withId', { name: f.name, id: f.id }) : f.name]));
}

const OUTCOMES: Record<'saved' | 'error' | 'refused', { appearance: 'success' | 'error'; title: MessageKey }> = {
  saved: { appearance: 'success', title: 'teamField.saved' },
  refused: { appearance: 'error', title: 'teamField.refused' },
  error: { appearance: 'error', title: 'teamField.saveError' },
};

function StatusLine({ status }: { status: Status }) {
  if (status === null) return null;
  if (status === 'saving') return <p className="muted">{t('teamField.saving')}</p>;
  const o = OUTCOMES[status];
  return <SectionMessage appearance={o.appearance} title={t(o.title)}>{null}</SectionMessage>;
}

interface PickerProps {
  readonly view: TeamFieldView;
  readonly fields: readonly TeamFieldOption[];
  readonly status: Status;
  readonly onSave: (fieldId: string | null) => void;
}

function Picker({ view, fields, status, onSave }: PickerProps) {
  const id = useId();
  const stored = view.source === 'setting' ? (view.fieldId ?? '') : '';
  const [choice, setChoice] = useState(stored);
  useEffect(() => setChoice(stored), [stored]);
  const labels = labelsOf(fields);
  const missing = stored !== '' && !labels.has(stored);
  const fallback = view.defaultFieldId === null ? t('teamField.option.none') : t('teamField.option.sampleDefault', { name: labels.get(view.defaultFieldId) ?? view.defaultFieldId });
  const saving = status === 'saving';
  return (
    <>
      <label className="team-field-label" htmlFor={id}>{t('teamField.label')}</label>
      <select id={id} className="select team-field-select" dir="auto" value={choice} disabled={saving} aria-describedby={`${id}-help`} onChange={(e) => setChoice(e.target.value)}>
        <option value="">{fallback}</option>
        {missing && <option value={stored}>{t('teamField.option.unavailable', { id: stored })}</option>}
        {fields.map((f) => <option key={f.id} value={f.id} dir="auto">{labels.get(f.id)}</option>)}
      </select>
      <div id={`${id}-help`}>
        {missing && choice === stored && <p className="team-field-note">{t('teamField.unavailableNote')}</p>}
        <p className="muted">{t('teamField.help')}</p>
        <p className="muted">{t('teamField.nextRun')}</p>
      </div>
      <div className="team-field-actions">
        <Button isDisabled={saving || choice === stored} onClick={() => onSave(choice === '' ? null : choice)}>{t('teamField.save')}</Button>
      </div>
      <div aria-live="polite"><StatusLine status={status} /></div>
    </>
  );
}

function useOptions(api: TeamFieldApi) {
  const [fields, setFields] = useState<'loading' | 'failed' | readonly TeamFieldOption[]>('loading');
  const load = useCallback(() => {
    setFields('loading');
    api.options().then((r) => setFields(isNotFound(r) ? 'failed' : r.fields), () => setFields('failed'));
  }, [api]);
  useEffect(load, [load]);
  return [fields, load] as const;
}

function Editor({ api, view, onSaved }: { api: TeamFieldApi; view: TeamFieldView; onSaved: (v: TeamFieldView) => void }) {
  const [fields, load] = useOptions(api);
  const [status, setStatus] = useState<Status>(null);
  const save = (fieldId: string | null) => {
    setStatus('saving');
    api.set(fieldId).then(
      (r) => {
        if (isTeamFieldView(r)) {
          onSaved(r);
          setStatus('saved');
        } else setStatus(!isNotFound(r) && r.reason === 'bad_field_type' ? 'refused' : 'error');
      },
      () => setStatus('error'),
    );
  };
  let body;
  if (fields === 'loading') body = <p className="muted" aria-busy="true">{t('teamField.optionsLoading')}</p>;
  else if (fields === 'failed') body = <ErrorBlock messageKey="teamField.optionsError" retry={load} />;
  else if (fields.length === 0 && view.source !== 'setting') body = <SectionMessage appearance="information" title={t('teamField.empty.title')}><p>{t('teamField.empty.body')}</p></SectionMessage>;
  else body = <Picker view={view} fields={fields} status={status} onSave={save} />;
  return (
    <>
      <Current view={view} />
      {body}
    </>
  );
}

export function TeamFieldSetting({ api }: { api: TeamFieldApi }) {
  const headingId = useId();
  const [view, setView] = useState<Loaded>('loading');
  const load = useCallback(() => {
    setView('loading');
    api.get().then((r) => setView(isNotFound(r) ? 'hidden' : r), () => setView('failed'));
  }, [api]);
  useEffect(load, [load]);
  if (view === 'hidden') return null;
  let body;
  if (view === 'loading') body = <p className="muted" aria-busy="true">{t('teamField.loading')}</p>;
  else if (view === 'failed') body = <ErrorBlock messageKey="teamField.error" retry={load} />;
  else if (!view.canChange) body = <ReadOnly view={view} />;
  else body = <Editor api={api} view={view} onSaved={setView} />;
  return (
    <section className="team-field" aria-labelledby={headingId}>
      <h2 id={headingId} className="group-title">{t('teamField.title')}</h2>
      {body}
    </section>
  );
}
