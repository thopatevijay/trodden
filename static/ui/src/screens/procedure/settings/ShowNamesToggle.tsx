import Button from '@atlaskit/button/new';
import SectionMessage from '@atlaskit/section-message';
import Toggle from '@atlaskit/toggle';
import { FlagHost, useFlag } from '../../../components/Flag';
import { Skeleton } from '../../../components/Skeleton';
import { token } from '@atlaskit/tokens';
import { useCallback, useEffect, useId, useState } from 'react';
import en from '../../../i18n/en.json';

/**
 * "Show people's names" for one procedure (ADR-0026). Off by default; the owner or a project admin
 * can change it, everyone else sees the current value read-only. The server re-checks who may
 * change it (`settings.setShowNames`), so `canEdit` only shapes the UI.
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
  | { kind: 'ready'; showNames: boolean; saving: boolean; saveError: boolean; saved: boolean; confirmed: boolean };

export interface ShowNamesToggleProps {
  readonly procedureId: string;
  readonly canEdit: boolean;
  readonly api?: ShowNamesApi;
}

/** Targets are ≥ 44 px; below 480 px of container width, buttons span the row (docs/design README §3.9). */
const CSS = `
.trodden-names{container-type:inline-size;max-width:760px}
.trodden-names .trodden-names-action button{min-height:44px}
@container (max-width:480px){.trodden-names .trodden-names-action button{width:100%}}
`;

const small = { font: token('font.body.small', 'normal 400 12px/16px sans-serif'), color: token('color.text.subtle', '#505258'), margin: 0 };

export function ShowNamesToggle({ procedureId, canEdit, api = bridgeApi }: ShowNamesToggleProps) {
  const id = useId();
  const helpId = `${id}-help`;
  const [state, setState] = useState<State>({ kind: 'loading' });

  const load = useCallback(() => {
    setState({ kind: 'loading' });
    api.get(procedureId).then(
      (r) => setState(r.ok ? { kind: 'ready', showNames: r.showNames, confirmed: r.showNames, saving: false, saveError: false, saved: false } : { kind: 'error' }),
      () => setState({ kind: 'error' }),
    );
  }, [api, procedureId]);

  useEffect(load, [load]);

  const { flag, show, dismiss } = useFlag();
  let body: JSX.Element;
  if (state.kind === 'loading') {
    // Skeleton lines at the loaded height (the toggle row, then the two help lines), so nothing jumps.
    body = (
      <div aria-busy="true">
        <p className="visually-hidden" role="status">{en['procedure.settings.names.loading']}</p>
        <Skeleton shape="row" lines={[55]} />
        <Skeleton shape="line" lines={[70, 100]} />
      </div>
    );
  } else if (state.kind === 'error') {
    body = (
      <SectionMessage appearance="error" title={en['procedure.settings.names.loadError']}>
        <div className="trodden-names-action" style={{ marginTop: token('space.100', '8px') }}>
          <Button onClick={load}>{en['common.retry']}</Button>
        </div>
      </SectionMessage>
    );
  } else {
    const onChange = () => {
      // The toggle stays focusable while saving (keyboard focus never drops to the body); repeat presses are ignored.
      if (state.saving) return;
      const next = !state.showNames;
      setState({ ...state, showNames: next, saving: true, saveError: false, saved: false });
      api.set(procedureId, next).then(
        (r) => {
          if (r.ok) show({ title: en['procedure.settings.names.saved'] });
          setState(r.ok ? { kind: 'ready', showNames: r.showNames, confirmed: r.showNames, saving: false, saveError: false, saved: true } : { ...state, saving: false, saveError: true, saved: false });
        },
        () => setState({ ...state, saving: false, saveError: true, saved: false }),
      );
    };
    body = (
      <div style={{ display: 'grid', gap: token('space.050', '4px') }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: token('space.200', '16px'), minHeight: '44px' }}>
          <label htmlFor={id} style={{ font: token('font.body', 'normal 400 14px/20px sans-serif'), color: token('color.text', '#172B4D'), cursor: canEdit ? 'pointer' : 'default', flex: '0 1 auto', padding: `${token('space.150', '12px')} 0` }}>
            {en['procedure.settings.names.label']}
          </label>
          <Toggle id={id} size="large" isChecked={state.showNames} isDisabled={!canEdit} onChange={onChange} descriptionId={helpId} />
        </div>
        <div id={helpId} style={{ display: 'grid', gap: token('space.050', '4px') }}>
          <p style={{ ...small, color: token('color.text', '#172B4D') }}>
            {state.confirmed ? en['procedure.settings.names.currentOn'] : en['procedure.settings.names.currentOff']}
          </p>
          <p style={small}>{en['procedure.settings.names.help']}</p>
          {canEdit ? null : <p style={small}>{en['procedure.settings.names.readOnly']}</p>}
        </div>
        <div aria-live="polite">
          {state.saveError ? (
            <SectionMessage appearance="error">
              {/* The title sits at the setting label's size, not above it (7655421545 item 4). */}
              <p style={{ margin: 0, fontWeight: 600 }}>{en['procedure.settings.names.saveError']}</p>
              <p style={{ margin: 0 }}>{en['procedure.settings.names.saveErrorBody']}</p>
            </SectionMessage>
          ) : state.saving ? (
            <p style={small}>{en['procedure.settings.names.saving']}</p>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="trodden-names">
      <style>{CSS}</style>
      {body}
      <FlagHost flag={flag} onDismiss={dismiss} />
    </div>
  );
}
