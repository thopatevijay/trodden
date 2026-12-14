import { useEffect, useId, useRef, useState } from 'react';
import { t, type MessageKey } from '../../../i18n/t';
import { opLabel, stepLabel } from './format';
import type { SopMapping, SopOp, SopView } from './sopApi';

/**
 * "Change" for one sentence (M3-01's manual mapping): a step key, an activity with an optional
 * condition, or nothing. Only the IDs the server allows are offered; the server validates again.
 */
const NUMERIC: readonly SopOp[] = ['lt', 'lte', 'gt', 'gte'];
const OPS: readonly SopOp[] = ['eq', 'neq', 'lt', 'lte', 'gt', 'gte', 'in'];

export interface MappingPickerProps {
  readonly n: number;
  readonly view: Pick<SopView, 'steps' | 'allowed'>;
  readonly initial: SopMapping | null;
  readonly busy: boolean;
  readonly onSave: (m: SopMapping) => void;
  readonly onCancel: () => void;
}

export function MappingPicker({ n, view, initial, busy, onSave, onCancel }: MappingPickerProps) {
  const [kind, setKind] = useState<SopMapping['kind']>(initial?.kind ?? 'step');
  const [stepKey, setStepKey] = useState(initial?.kind === 'step' ? initial.stepKey : (view.steps[0]?.key ?? ''));
  const [activityId, setActivityId] = useState(initial?.kind === 'activity' ? initial.activityId : (view.allowed.activities[0]?.id ?? ''));
  const when = initial?.kind === 'activity' ? initial.when : undefined;
  const [fieldId, setFieldId] = useState(when?.fieldId ?? '');
  const [op, setOp] = useState<SopOp>(when?.op ?? 'lt');
  const [value, setValue] = useState(when === undefined ? '' : Array.isArray(when.value) ? when.value.join(', ') : String(when.value));
  const [error, setError] = useState<MessageKey | null>(null);
  const ids = { title: useId(), kind: useId(), step: useId(), activity: useId(), field: useId(), op: useId(), value: useId(), error: useId() };
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const save = (): void => {
    if (kind === 'none') return onSave({ kind: 'none' });
    if (kind === 'step') return onSave({ kind: 'step', stepKey });
    if (fieldId === '') return onSave({ kind: 'activity', activityId });
    const numeric = NUMERIC.includes(op);
    const num = Number(value);
    if (numeric && (value.trim() === '' || !Number.isFinite(num))) return setError('sop.picker.valueNumber');
    if (!numeric && value.trim() === '') return setError('sop.picker.valueText');
    const v = op === 'in' ? value.split(',').map((x) => x.trim()).filter((x) => x !== '') : numeric ? num : value.trim();
    onSave({ kind: 'activity', activityId, when: { fieldId, op, value: v } });
  };
  return (
    <div className="sop-picker" role="group" aria-labelledby={ids.title} onKeyDown={(e) => e.key === 'Escape' && onCancel()}>
      <h4 id={ids.title} ref={heading} tabIndex={-1}>{t('sop.picker.title', { n })}</h4>
      <p className="field">
        <label htmlFor={ids.kind}>{t('sop.picker.kind')}</label>
        <select id={ids.kind} className="select" value={kind} onChange={(e) => setKind(e.target.value as SopMapping['kind'])}>
          <option value="step">{t('sop.picker.kindStep')}</option>
          <option value="activity">{t('sop.picker.kindActivity')}</option>
          <option value="none">{t('sop.picker.kindNone')}</option>
        </select>
      </p>
      {kind === 'step' && (
        <p className="field">
          <label htmlFor={ids.step}>{t('sop.picker.step')}</label>
          <select id={ids.step} className="select" value={stepKey} onChange={(e) => setStepKey(e.target.value)}>
            {view.steps.map((s) => <option key={s.key} value={s.key}>{stepLabel(s, view, s.key)}</option>)}
          </select>
        </p>
      )}
      {kind === 'activity' && (
        <>
          <p className="field">
            <label htmlFor={ids.activity}>{t('sop.picker.activity')}</label>
            <select id={ids.activity} className="select" value={activityId} onChange={(e) => setActivityId(e.target.value)}>
              {view.allowed.activities.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </p>
          <p className="field">
            <label htmlFor={ids.field}>{t('sop.picker.field')}</label>
            <select id={ids.field} className="select" value={fieldId} onChange={(e) => setFieldId(e.target.value)}>
              <option value="">{t('sop.picker.fieldNone')}</option>
              {view.allowed.fields.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </p>
          {fieldId !== '' && (
            <div className="sop-condition">
              <p className="field">
                <label htmlFor={ids.op}>{t('sop.picker.op')}</label>
                <select id={ids.op} className="select" value={op} onChange={(e) => setOp(e.target.value as SopOp)}>
                  {OPS.map((o) => <option key={o} value={o}>{opLabel(o)}</option>)}
                </select>
              </p>
              <p className="field">
                <label htmlFor={ids.value}>{t('sop.picker.value')}</label>
                <input id={ids.value} className="textfield" inputMode={NUMERIC.includes(op) ? 'decimal' : 'text'} value={value} aria-invalid={error !== null} aria-describedby={error === null ? undefined : ids.error} onChange={(e) => (setValue(e.target.value), setError(null))} />
              </p>
            </div>
          )}
        </>
      )}
      {error !== null && <p id={ids.error} className="field-error" role="alert">{t(error)}</p>}
      <p className="actions">
        <button type="button" className="button button-primary" disabled={busy} aria-busy={busy} onClick={save}>{t('sop.picker.save')}</button>
        <button type="button" className="button" disabled={busy} onClick={onCancel}>{t('common.cancel')}</button>
      </p>
    </div>
  );
}
