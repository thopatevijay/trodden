import Toggle from '@atlaskit/toggle';
import { token } from '@atlaskit/tokens';
import { useCallback, useEffect, useId, useState } from 'react';
import en from '../../../i18n/en.json';

/**
 * "Show people's names" for one procedure (ADR-0026). Off by default; the owner or a project admin
 * can change it, everyone else sees it read-only. The server re-checks who may change it
 * (`settings.setShowNames`), so `canEdit` only shapes the UI.
 */

export type ShowNamesResponse = { ok: true; showNames: boolean } | { ok: false; error: string };

export interface ShowNamesApi {
  get(procedureId: string): Promise<ShowNamesResponse>;
  set(procedureId: string, showNames: boolean): Promise<ShowNamesResponse>;
}

/** Calls the guarded resolvers; the bridge is loaded lazily so tests never touch it. */
export const bridgeApi: ShowNamesApi = {
  get: async (procedureId) => (await import('@forge/bridge')).invoke<ShowNamesResponse>('settings.getShowNames', { procedureId }) as Promise<ShowNamesResponse>,
  set: async (procedureId, showNames) =>
    (await import('@forge/bridge')).invoke<ShowNamesResponse>('settings.setShowNames', { procedureId, showNames }) as Promise<ShowNamesResponse>,
};

type State =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'ready'; showNames: boolean; saving: boolean; saveError: boolean; saved: boolean };

export interface ShowNamesToggleProps {
  readonly procedureId: string;
  readonly canEdit: boolean;
  readonly api?: ShowNamesApi;
}

const help = { color: token('color.text.subtle', '#505258'), font: token('font.body.small', 'normal 400 12px/16px sans-serif'), margin: 0 };

export function ShowNamesToggle({ procedureId, canEdit, api = bridgeApi }: ShowNamesToggleProps) {
  const id = useId();
  const helpId = `${id}-help`;
  const [state, setState] = useState<State>({ kind: 'loading' });

  const load = useCallback(() => {
    setState({ kind: 'loading' });
    api.get(procedureId).then(
      (r) => setState(r.ok ? { kind: 'ready', showNames: r.showNames, saving: false, saveError: false, saved: false } : { kind: 'error' }),
      () => setState({ kind: 'error' }),
    );
  }, [api, procedureId]);

  useEffect(load, [load]);

  if (state.kind === 'loading') {
    return (
      <p aria-busy="true" style={help}>
        {en['procedure.settings.names.loading']}
      </p>
    );
  }
  if (state.kind === 'error') {
    return (
      <div role="alert" style={{ display: 'flex', gap: token('space.100', '8px'), alignItems: 'center' }}>
        <p style={{ ...help, color: token('color.text.danger', '#AE2E24') }}>{en['procedure.settings.names.loadError']}</p>
        <button type="button" onClick={load} style={{ minHeight: '44px', padding: `0 ${token('space.150', '12px')}` }}>
          {en['common.retry']}
        </button>
      </div>
    );
  }

  const onChange = () => {
    const next = !state.showNames;
    setState({ ...state, showNames: next, saving: true, saveError: false, saved: false });
    api.set(procedureId, next).then(
      (r) => setState(r.ok ? { kind: 'ready', showNames: r.showNames, saving: false, saveError: false, saved: true } : { ...state, saving: false, saveError: true, saved: false }),
      () => setState({ ...state, saving: false, saveError: true, saved: false }),
    );
  };

  return (
    <div style={{ display: 'grid', gap: token('space.050', '4px') }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: token('space.200', '16px'), minHeight: '44px' }}>
        <label htmlFor={id} style={{ font: token('font.body', 'normal 400 14px/20px sans-serif'), color: token('color.text', '#172B4D') }}>
          {en['procedure.settings.names.label']}
        </label>
        <Toggle id={id} isChecked={state.showNames} isDisabled={!canEdit || state.saving} onChange={onChange} descriptionId={helpId} />
      </div>
      <p id={helpId} style={help}>
        {canEdit ? en['procedure.settings.names.help'] : `${en['procedure.settings.names.help']} ${en['procedure.settings.names.readOnly']}`}
      </p>
      <p aria-live="polite" style={{ ...help, color: state.saveError ? token('color.text.danger', '#AE2E24') : help.color }}>
        {state.saveError ? en['procedure.settings.names.saveError'] : state.saved ? en['procedure.settings.names.saved'] : ''}
      </p>
    </div>
  );
}
