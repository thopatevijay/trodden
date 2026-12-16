// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { t } from '../../i18n/t';
import { expectNoAxeViolations } from '../../test/axe';
import { TeamFieldSetting } from './TeamFieldSetting';
import type { TeamFieldApi, TeamFieldBad, TeamFieldView } from './teamFieldApi';
import type { NotFound } from '../../api';

afterEach(cleanup);

const FIELDS = [
  { id: 'customfield_10148', name: 'Kudos Type' },
  { id: 'customfield_10888', name: 'TRODJR Team' },
];
const VIEW: TeamFieldView = { ok: true, fieldId: null, source: 'none', defaultFieldId: null, canChange: true };

function apiWith(view: TeamFieldView | NotFound, fields = FIELDS) {
  const sets: (string | null)[] = [];
  const optionCalls: number[] = [];
  let answer: (v: TeamFieldView | TeamFieldBad | NotFound) => void = () => undefined;
  let fail: (e: Error) => void = () => undefined;
  const api: TeamFieldApi = {
    get: () => Promise.resolve(view),
    options: () => (optionCalls.push(1), Promise.resolve({ ok: true, fields })),
    set: (fieldId) => {
      sets.push(fieldId);
      return new Promise((resolve, reject) => {
        answer = resolve;
        fail = reject;
      });
    },
  };
  return { api, sets, optionCalls, answer: (v: TeamFieldView | TeamFieldBad | NotFound) => act(() => (answer(v), Promise.resolve())), fail: () => act(() => (fail(new Error('down')), Promise.resolve())) };
}

const flush = () => act(() => Promise.resolve());
const select = () => screen.getByLabelText<HTMLSelectElement>(t('teamField.label'));
const save = () => screen.getByRole<HTMLButtonElement>('button', { name: t('teamField.save') });
const sectionText = (c: HTMLElement) => c.querySelector('.team-field')?.textContent ?? '';

describe('TeamFieldSetting (ADR-0033)', () => {
  it('a reader who cannot change it sees the state read-only, and the field list is never read', async () => {
    const { api, optionCalls } = apiWith({ ...VIEW, canChange: false });
    const { container } = render(<TeamFieldSetting api={api} />);
    await flush();
    expect(container.textContent).toContain(t('teamField.current.none'));
    expect(container.textContent).toContain(t('teamField.readOnly'));
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(optionCalls).toHaveLength(0);
    await expectNoAxeViolations(container);
  });

  it('choose a field, save: saving, then saved with the next-run note; the select keeps the choice', async () => {
    const h = apiWith(VIEW);
    const { container } = render(<TeamFieldSetting api={h.api} />);
    await flush();
    await flush();
    expect(save().disabled).toBe(true);
    fireEvent.change(select(), { target: { value: 'customfield_10888' } });
    fireEvent.click(save());
    expect(h.sets).toEqual(['customfield_10888']);
    expect(container.textContent).toContain(t('teamField.saving'));
    expect(select().disabled).toBe(true);
    await expectNoAxeViolations(container);
    await h.answer({ ...VIEW, fieldId: 'customfield_10888', source: 'setting' });
    await flush();
    expect(container.textContent).toContain(t('teamField.saved'));
    expect(select().value).toBe('customfield_10888');
    await expectNoAxeViolations(container);
  });

  it('a refused field type says why; a failed save says the setting is unchanged', async () => {
    const h = apiWith(VIEW);
    const { container } = render(<TeamFieldSetting api={h.api} />);
    await flush();
    await flush();
    fireEvent.change(select(), { target: { value: 'customfield_10148' } });
    fireEvent.click(save());
    await h.answer({ ok: false, error: 'bad_request', reason: 'bad_field_type' });
    expect(container.textContent).toContain(t('teamField.refused'));
    await expectNoAxeViolations(container);
    fireEvent.click(save());
    await h.fail();
    expect(container.textContent).toContain(t('teamField.saveError'));
    await expectNoAxeViolations(container);
  });

  it('clearing sends null; on the sample the empty choice names the sample default', async () => {
    const h = apiWith({ ...VIEW, fieldId: 'customfield_10888', source: 'setting', defaultFieldId: 'customfield_10885' }, [...FIELDS, { id: 'customfield_10885', name: 'Team' }]);
    render(<TeamFieldSetting api={h.api} />);
    await flush();
    await flush();
    expect(select().value).toBe('customfield_10888');
    expect(screen.getByRole('option', { name: t('teamField.option.sampleDefault', { name: 'Team' }) })).toBeTruthy();
    fireEvent.change(select(), { target: { value: '' } });
    fireEvent.click(save());
    expect(h.sets).toEqual([null]);
  });

  it('clearing with no sample default says steps will show "Team not recorded", not "uses this field"', async () => {
    const h = apiWith({ ...VIEW, fieldId: 'customfield_10888', source: 'setting' });
    const { container } = render(<TeamFieldSetting api={h.api} />);
    await flush();
    await flush();
    fireEvent.change(select(), { target: { value: '' } });
    fireEvent.click(save());
    await h.answer({ ...VIEW });
    expect(sectionText(container)).toContain(t('teamField.savedNone'));
    expect(sectionText(container)).not.toContain(t('teamField.saved'));
    expect(sectionText(container)).toContain(t('teamField.current.none'));
    await expectNoAxeViolations(container);
  });

  it('field names are untrusted text: markup shows as text, and duplicate names show their IDs', async () => {
    const evil = '<img src=x onerror=alert(1)>Team';
    const h = apiWith(VIEW, [{ id: 'customfield_1', name: evil }, { id: 'customfield_2', name: 'Ops' }, { id: 'customfield_3', name: 'Ops' }]);
    const { container } = render(<TeamFieldSetting api={h.api} />);
    await flush();
    await flush();
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByRole('option', { name: evil })).toBeTruthy();
    expect(screen.getByRole('option', { name: t('teamField.option.withId', { name: 'Ops', id: 'customfield_2' }) })).toBeTruthy();
  });

  it('a stored field no longer listed shows as unavailable, with an explainer until another is chosen', async () => {
    const h = apiWith({ ...VIEW, fieldId: 'customfield_10999', source: 'setting' });
    const { container } = render(<TeamFieldSetting api={h.api} />);
    await flush();
    await flush();
    expect(select().value).toBe('customfield_10999');
    expect(container.textContent).toContain(t('teamField.unavailableNote'));
    expect(container.textContent).toContain(t('teamField.current.unavailable'));
    expect(container.textContent).not.toContain(t('teamField.current.setting'));
    fireEvent.change(select(), { target: { value: 'customfield_10888' } });
    expect(container.textContent).not.toContain(t('teamField.unavailableNote'));
    await expectNoAxeViolations(container);
  });

  it('the current-state line stays visible while the fields load and when they fail, with Try again', async () => {
    let rejectOptions: (e: Error) => void = () => undefined;
    const api: TeamFieldApi = { get: () => Promise.resolve(VIEW), options: () => new Promise((_, reject) => (rejectOptions = reject)), set: () => new Promise(() => undefined) };
    const { container } = render(<TeamFieldSetting api={api} />);
    await flush();
    expect(container.textContent).toContain(t('teamField.optionsLoading'));
    expect(container.textContent).toContain(t('teamField.current.none'));
    await act(() => (rejectOptions(new Error('down')), Promise.resolve()));
    expect(container.textContent).toContain(t('teamField.optionsError'));
    expect(container.textContent).toContain(t('teamField.current.none'));
    expect(screen.getByRole('button', { name: t('common.retry') })).toBeTruthy();
    await expectNoAxeViolations(container);
  });

  it('not found (no access) renders nothing', async () => {
    const { api } = apiWith({ ok: false, error: 'not_found' });
    const { container } = render(<TeamFieldSetting api={api} />);
    await flush();
    expect(container.textContent).toBe('');
  });
});
