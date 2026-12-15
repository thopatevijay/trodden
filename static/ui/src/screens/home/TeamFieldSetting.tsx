import { useCallback, useEffect, useId, useState } from 'react';
import { isNotFound } from '../../api';
import { Message } from '../../components/Message';
import { t } from '../../i18n/t';
import { isTeamFieldView, type TeamFieldApi, type TeamFieldOption, type TeamFieldView } from './teamFieldApi';

/**
 * "Team field" on the project page (ADR-0033, docs/design/screens/home.md "Team field setting"). Everyone
 * who can browse sees which kind of field is in effect; a project admin or a procedure owner can choose a
 * single-select or radio field. The field list is read only for them (`teamField.options`), and the
 * server re-checks who may change it. Field names are untrusted text, rendered as text (ADR-0012).
 */

type Loaded = 'loading' | 'failed' | 'hidden' | TeamFieldView;
type Status = null | 'saving' | 'saved' | 'error' | 'refused';

function currentKey(v: TeamFieldView) {
  return v.source === 'setting' ? 'teamField.current.setting' : v.source === 'sample' ? 'teamField.current.sample' : 'teamField.current.none';
}

function ReadOnly({ view }: { view: TeamFieldView }) {
  return (
    <>
      <p className="team-field-current">{t(currentKey(view))}</p>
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

function StatusLine({ status }: { status: Status }) {
  if (status === 'saving') return <p className="muted">{t('teamField.saving')}</p>;
  if (status === 'saved') return <p className="setting-saved">{t('teamField.saved')}</p>;
  if (status === 'refused') return <p className="error-text">{t('teamField.refused')}</p>;
  if (status === 'error') return <p className="error-text">{t('teamField.saveError')}</p>;
  return null;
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
      <select id={id} className="select team-field-select" value={choice} disabled={saving} aria-describedby={`${id}-help`} onChange={(e) => setChoice(e.target.value)}>
        <option value="">{fallback}</option>
        {missing && <option value={stored}>{t('teamField.option.unavailable', { id: stored })}</option>}
        {fields.map((f) => <option key={f.id} value={f.id}>{labels.get(f.id)}</option>)}
      </select>
      <div id={`${id}-help`}>
        <p className="muted">{t('teamField.help')}</p>
        <p className="muted">{t('teamField.nextRun')}</p>
      </div>
      <p className="actions">
        <button type="button" className="button button-primary" disabled={saving || choice === stored} onClick={() => onSave(choice === '' ? null : choice)}>{t('teamField.save')}</button>
      </p>
      <div aria-live="polite"><StatusLine status={status} /></div>
    </>
  );
}

function Editor({ api, view, onSaved }: { api: TeamFieldApi; view: TeamFieldView; onSaved: (v: TeamFieldView) => void }) {
  const [fields, setFields] = useState<'loading' | 'failed' | readonly TeamFieldOption[]>('loading');
  const [status, setStatus] = useState<Status>(null);
  const load = useCallback(() => {
    setFields('loading');
    api.options().then((r) => setFields(isNotFound(r) ? 'failed' : r.fields), () => setFields('failed'));
  }, [api]);
  useEffect(load, [load]);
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
  if (fields === 'loading') return <p className="muted" aria-busy="true">{t('teamField.optionsLoading')}</p>;
  if (fields === 'failed') return <Message tone="danger" level={3} title={t('teamField.optionsError')} action={{ label: t('common.retry'), onClick: load }} />;
  if (fields.length === 0 && view.source !== 'setting') {
    return (
      <>
        <p className="team-field-current">{t(currentKey(view))}</p>
        <Message tone="neutral" level={3} title={t('teamField.empty.title')} body={t('teamField.empty.body')} />
      </>
    );
  }
  return <Picker view={view} fields={fields} status={status} onSave={save} />;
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
  else if (view === 'failed') body = <Message tone="danger" level={3} title={t('teamField.error')} action={{ label: t('common.retry'), onClick: load }} />;
  else if (!view.canChange) body = <ReadOnly view={view} />;
  else body = <Editor api={api} view={view} onSaved={setView} />;
  return (
    <section className="team-field" aria-labelledby={headingId}>
      <h2 id={headingId} className="group-title">{t('teamField.title')}</h2>
      {body}
    </section>
  );
}
