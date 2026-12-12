// Throwaway M0-02 spike (ADR-0021): one resolver runs a step asUser, then asApp, and logs each
// result as chunked JSON lines (`TSPKLOG|<id>|<i>/<n>|<chunk>`) that scripts read back with
// `forge logs`. Site host, cloud ID and account ID are scrubbed before logging. Not product code.
import Resolver from '@forge/resolver';
import { Call, Ctx, Mode, Rec, STEP_FNS, State, StepFail, Variant } from './steps';
import { TEARDOWN, verify } from './teardown';

interface Payload { step: string; run: string; state?: State; appState?: State }
interface Outcome {
  step: string; mode: Mode; run: string; ok: boolean; error?: string; wallMs: number; callCount: number;
  statuses: number[]; calls: Call[]; update: State;
}

const CHUNK = 3000;
const ALL: Record<string, (r: Rec, c: Ctx, s: State, v: Variant) => Promise<State>> = {
  ...STEP_FNS,
  ...Object.fromEntries(Object.entries(TEARDOWN).map(([k, f]) => [k, (r: Rec, _c: Ctx, s: State) => f(r, s)])),
  V: (r, _c, s) => verify(r, s),
};

function scrub(text: string, c: Ctx): string {
  let out = text;
  for (const [needle, repl] of [[c.cloudId, 'REDACTED-CLOUD-ID'], [c.siteHost, 'example.atlassian.net'], [c.accountId, 'REDACTED-ACCOUNT-ID']]) {
    if (needle) out = out.split(needle).join(repl);
  }
  return out;
}

function emit(o: Outcome, c: Ctx): void {
  const id = `${o.step}.${o.mode}.${o.run}.${Date.now()}`;
  const text = scrub(JSON.stringify(o), c);
  const n = Math.ceil(text.length / CHUNK);
  for (let i = 0; i < n; i++) console.log(`TSPKLOG|${id}|${i + 1}/${n}|${text.slice(i * CHUNK, (i + 1) * CHUNK)}`);
}

async function runMode(step: string, mode: Mode, run: string, c: Ctx, s: State, deadline: number): Promise<Outcome> {
  const r = new Rec(mode, deadline);
  const t = Date.now();
  let update: State = {};
  let error: string | undefined;
  try {
    update = await ALL[step](r, c, s, { mode, sfx: mode === 'asApp' ? ' app' : '' });
  } catch (e) {
    error = e instanceof StepFail || e instanceof Error ? e.message : String(e);
  }
  const ok = !error && r.calls.filter((x) => !x.probe).every((x) => x.status >= 200 && x.status < 400);
  return { step, mode, run, ok, error, wallMs: Date.now() - t, callCount: r.calls.length,
    statuses: r.calls.map((x) => x.status), calls: r.calls, update };
}

// asApp works on its own objects where it managed to create them, else on the asUser objects.
function appView(user: State, app: State): State {
  if (app.projectId) return { ...user, ...app };
  const { schemeId: _ignored, ...rest } = app;
  return { ...user, ...rest };
}

const brief = (o: Outcome) => ({ ok: o.ok, error: o.error, wallMs: o.wallMs, callCount: o.callCount, statuses: o.statuses });

const resolver = new Resolver();
resolver.define('step', async ({ payload, context }) => {
  const { step, run, state = {}, appState = {} } = payload as Payload;
  const c: Ctx = { accountId: context.accountId as string, cloudId: context.cloudId as string,
    siteHost: new URL(context.siteUrl as string).host };
  const deadline = Date.now() + 22000;
  const user = await runMode(step, 'asUser', run, c, state, deadline);
  emit(user, c);
  const nextState = { ...state, ...user.update };
  if (step === 'V') return { state: nextState, appState, asUser: brief(user) };
  const app = await runMode(step, 'asApp', run, c, appView(nextState, appState), deadline);
  emit(app, c);
  return { state: nextState, appState: { ...appState, ...app.update }, asUser: brief(user), asApp: brief(app) };
});

export const handler = resolver.getDefinitions();
