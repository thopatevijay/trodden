// Throwaway M0-03 spike: a web trigger runs seeding and probes asApp and returns the raw calls as
// JSON (captured with curl, scrubbed locally); the project page runs setup and P5-P7 asUser and
// logs them as chunked `TSPKLOG|…` lines read back with `forge logs`. Not product code.
import Resolver from '@forge/resolver';
import { Rec } from './http';
import { APP_OPS, USER_OPS } from './ops';

const CHUNK = 3000;

export async function run(request: { body?: string }): Promise<{ statusCode: number; headers: Record<string, string[]>; body: string }> {
  const input = JSON.parse(request.body || '{}') as Record<string, unknown>;
  const op = APP_OPS[String(input.op)];
  const r = new Rec('asApp');
  let result: unknown = null;
  let error: string | undefined;
  if (!op) error = `unknown op ${String(input.op)}`;
  else {
    try { result = await op(r, input); } catch (e) { error = e instanceof Error ? e.message : String(e); }
  }
  return { statusCode: 200, headers: { 'Content-Type': ['application/json'] }, body: JSON.stringify({ op: input.op, mode: 'asApp', error, result, calls: r.calls }) };
}

const resolver = new Resolver();
resolver.define('op', async ({ payload, context }) => {
  const { op: name, label } = payload as { op: string; label: string };
  const r = new Rec('asUser');
  const params = { accountId: context.accountId, contextProjectId: (context.extension as { project?: { id?: string } }).project?.id };
  let result: unknown = null;
  let error: string | undefined;
  try { result = await USER_OPS[name]!(r, params); } catch (e) { error = e instanceof Error ? e.message : String(e); }
  const text = JSON.stringify({ op: name, label, mode: 'asUser', error, result, calls: r.calls });
  const id = `${name}.${label}.${Date.now()}`;
  const n = Math.ceil(text.length / CHUNK);
  for (let i = 0; i < n; i++) console.log(`TSPKLOG|${id}|${i + 1}/${n}|${text.slice(i * CHUNK, (i + 1) * CHUNK)}`);
  return { error, result, statuses: r.calls.map((c) => c.status) };
});
export const handler = resolver.getDefinitions();
