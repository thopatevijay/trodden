import Toggle from '@atlaskit/toggle';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { FlagHost, useFlag } from '../../components/Flag';
import { Badge } from '../../components/Icon';
import { Message } from '../../components/Message';
import { ModalConfirm } from '../../components/ModalConfirm';
import { Skeleton } from '../../components/Skeleton';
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

function useKillSwitch(api: KillSwitchApi, onSaved: () => void = () => undefined) {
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
      (r) => {
        if (r.ok) onSaved();
        setState((s) => (s.kind !== 'ready' ? s : r.ok ? { ...s, on: r.killSwitch, saving: false, saved: true } : { ...s, saving: false, saveError: true, failed: on }));
      },
      () => setState((s) => (s.kind === 'ready' ? { ...s, saving: false, saveError: true, failed: on } : s)),
    );
  };
  const setConfirming = (confirming: boolean) => setState((s) => (s.kind === 'ready' ? { ...s, confirming, saved: false } : s));
  return { state, load, save, setConfirming };
}

/** Asks before pausing (components.md §12): a modal; focus returns to the toggle on cancel or confirm. */
function ConfirmPause({ onConfirm, onCancel, returnTo }: { onConfirm: () => void; onCancel: () => void; returnTo: () => HTMLElement | null | undefined }) {
  return <ModalConfirm title={t('admin.kill.confirm.title')} body={t('admin.kill.confirm.body')} primary={{ label: t('admin.kill.confirm.action'), onClick: onConfirm, danger: true }} onCancel={onCancel} returnTo={returnTo} />;
}

export function KillSwitchSection({ api = bridgeKillSwitchApi, onState }: { api?: KillSwitchApi; /** The saved state, for the page's global banner (M4-07). */ onState?: (on: boolean) => void }) {
  const id = useId();
  const helpId = `${id}-help`;
  const { flag, show, dismiss } = useFlag();
  const { state, load, save, setConfirming } = useKillSwitch(api, () => show({ title: t('admin.settings.saved') }));
  const toggleWrap = useRef<HTMLSpanElement>(null);
  const savedOn = state.kind === 'ready' && state.on;
  useEffect(() => onState?.(savedOn), [savedOn, onState]);
  const input = (): HTMLInputElement | null | undefined => toggleWrap.current?.querySelector('input');
  // The visible text names the toggle through aria-labelledby (Atlaskit's Toggle has no prop for it).
  useEffect(() => input()?.setAttribute('aria-labelledby', `${id}-label`));
  if (state.kind === 'hidden') return null;

  let body;
  if (state.kind === 'loading') {
    body = (
      <div aria-busy="true">
        <Skeleton shape="row" lines={[100]} />
        <Skeleton shape="line" lines={[70]} />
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
    const cancel = () => setConfirming(false);
    body = (
      <div className="setting">
        <div className="setting-row">
          {/* One accessible name: the Toggle's own aria-labelledby (its wrapping <label> is empty), so the
              visible text is not a second <label> (axe form-field-multiple-labels; 7667560783 item 1). */}
          <span id={`${id}-label`} className="setting-label">
            {t('admin.kill.label')}
          </span>
          <span ref={toggleWrap} className="setting-toggle">
            <Toggle id={id} size="large" isChecked={state.on} onChange={onChange} descriptionId={helpId} />
          </span>
        </div>
        <div id={helpId}>
          {state.on && (
            <p className="setting-status">
              <Badge family="danger" icon="power-plug">{t('status.killSwitchOn')}</Badge>
            </p>
          )}
          <p className="muted">{state.on ? t('admin.kill.onBody') : t('admin.kill.help')}</p>
        </div>
        {state.confirming && <ConfirmPause onConfirm={() => save(true)} onCancel={cancel} returnTo={input} />}
        <div aria-live="polite">
          {state.saveError ? (
            <Message level={3} tone="danger" title={t(state.failed === true ? 'admin.kill.saveErrorOn' : 'admin.kill.saveErrorOff')} body={t('admin.kill.saveErrorBody')} action={{ label: t('common.retry'), onClick: () => save(state.failed === true) }} />
          ) : state.saving ? (
            <p className="muted">{t('admin.kill.saving')}</p>
          ) : null}
        </div>
        <FlagHost flag={flag} onDismiss={dismiss} />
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
