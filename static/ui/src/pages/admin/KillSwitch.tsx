import Toggle from '@atlaskit/toggle';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Message } from '../../components/Message';
import { trapKeys } from '../../components/focus';
import { t } from '../../i18n/t';

/**
 * The admin page's Settings section (docs/design/screens/admin.md, ADR-0013, M2-06): "Pause LLM and
 * agents". Turning it on asks first; turning it off does not. Site admins only: the server answers
 * anyone else with 403, and the section then renders nothing (the page shows not found).
 */

export type KillSwitchResponse =
  | { ok: true; killSwitch: boolean; cap: number; used: number }
  | { ok: false; error: 'forbidden' | 'bad_request' | 'not_found'; status?: number };

export interface KillSwitchApi {
  get(): Promise<KillSwitchResponse>;
  set(on: boolean): Promise<KillSwitchResponse>;
}

/** The live API through the Forge bridge, loaded lazily so tests never touch it. */
export const bridgeKillSwitchApi: KillSwitchApi = {
  get: async () => (await import('@forge/bridge')).invoke<KillSwitchResponse>('settings.killSwitch', {}) as Promise<KillSwitchResponse>,
  set: async (on) => (await import('@forge/bridge')).invoke<KillSwitchResponse>('settings.killSwitch', { killSwitch: on }) as Promise<KillSwitchResponse>,
};

type State =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'hidden' }
  | { kind: 'ready'; on: boolean; confirming: boolean; saving: boolean; saved: boolean; saveError: boolean; failed: boolean | null };

function useKillSwitch(api: KillSwitchApi) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const load = useCallback(() => {
    setState({ kind: 'loading' });
    api.get().then(
      (r) => setState(r.ok ? { kind: 'ready', on: r.killSwitch, confirming: false, saving: false, saved: false, saveError: false, failed: null } : r.error === 'bad_request' ? { kind: 'error' } : { kind: 'hidden' }),
      () => setState({ kind: 'error' }),
    );
  }, [api]);
  useEffect(load, [load]);
  const save = (on: boolean) => {
    setState((s) => (s.kind === 'ready' ? { ...s, confirming: false, saving: true, saved: false, saveError: false } : s));
    api.set(on).then(
      (r) => setState((s) => (s.kind !== 'ready' ? s : r.ok ? { ...s, on: r.killSwitch, saving: false, saved: true } : { ...s, saving: false, saveError: true, failed: on })),
      () => setState((s) => (s.kind === 'ready' ? { ...s, saving: false, saveError: true, failed: on } : s)),
    );
  };
  const setConfirming = (confirming: boolean) => setState((s) => (s.kind === 'ready' ? { ...s, confirming, saved: false } : s));
  return { state, load, save, setConfirming };
}

/** Asks before pausing; focus moves to it and returns to the toggle on cancel. */
function ConfirmPause({ onConfirm, onCancel }: { onConfirm: () => void; onCancel: () => void }) {
  const titleId = useId();
  const bodyId = useId();
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div className="message message-warning confirm" role="alertdialog" aria-labelledby={titleId} aria-describedby={bodyId} onKeyDown={(e) => trapKeys(e, onCancel)}>
      <h3 id={titleId} ref={ref} tabIndex={-1}>
        {t('admin.kill.confirm.title')}
      </h3>
      <p id={bodyId}>{t('admin.kill.confirm.body')}</p>
      <p className="actions">
        <button type="button" className="button button-danger" onClick={onConfirm}>
          {t('admin.kill.confirm.action')}
        </button>
        <button type="button" className="button" onClick={onCancel}>
          {t('common.cancel')}
        </button>
      </p>
    </div>
  );
}

export function KillSwitchSection({ api = bridgeKillSwitchApi }: { api?: KillSwitchApi }) {
  const id = useId();
  const helpId = `${id}-help`;
  const { state, load, save, setConfirming } = useKillSwitch(api);
  const toggleWrap = useRef<HTMLSpanElement>(null);
  if (state.kind === 'hidden') return null;

  let body;
  if (state.kind === 'loading') {
    body = (
      <div aria-busy="true">
        <div className="skeleton" />
        <div className="skeleton" />
      </div>
    );
  } else if (state.kind === 'error') {
    body = <Message level={3} tone="danger" title={t('admin.kill.loadError')} body={t('admin.kill.loadErrorBody')} action={{ label: t('common.retry'), onClick: load }} />;
  } else {
    const onChange = () => {
      if (state.saving) return;
      if (state.on) save(false);
      else setConfirming(true);
    };
    const cancel = () => {
      setConfirming(false);
      toggleWrap.current?.querySelector('input')?.focus();
    };
    body = (
      <div className="setting">
        <div className="setting-row">
          <label htmlFor={id} className="setting-label">
            {t('admin.kill.label')}
          </label>
          <span ref={toggleWrap} className="setting-toggle">
            <Toggle id={id} size="large" isChecked={state.on} onChange={onChange} descriptionId={helpId} />
          </span>
        </div>
        <div id={helpId}>
          {state.on && (
            <p className="setting-status">
              <span className="badge badge-danger">
                <span className="badge-icon" aria-hidden="true" />
                {t('status.killSwitchOn')}
              </span>
            </p>
          )}
          <p className="muted">{state.on ? t('admin.kill.onBody') : t('admin.kill.help')}</p>
        </div>
        {state.confirming && <ConfirmPause onConfirm={() => save(true)} onCancel={cancel} />}
        <div aria-live="polite">
          {state.saveError ? (
            <Message level={3} tone="danger" title={t(state.failed === true ? 'admin.kill.saveErrorOn' : 'admin.kill.saveErrorOff')} body={t('admin.kill.saveErrorBody')} action={{ label: t('common.retry'), onClick: () => save(state.failed === true) }} />
          ) : state.saving ? (
            <p className="muted">{t('admin.kill.saving')}</p>
          ) : state.saved ? (
            <p className="setting-saved">{t('admin.settings.saved')}</p>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <section className="settings-section" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="section-heading">
        {t('admin.settings.title')}
      </h2>
      {body}
    </section>
  );
}
