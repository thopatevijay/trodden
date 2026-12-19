// Throwaway M0-04 spike. `push` web trigger queues a probe (name only); the consumer (900 s) runs it
// and stores the raw chat()/list() response or the thrown error in KVS; `result` returns it. The
// admin page runs L9 from a resolver (25 s). A hard guard refuses calls past 40 or $0.45. Not product code.
import Resolver from '@forge/resolver';
import { Queue } from '@forge/events';
import { kvs } from '@forge/kvs';
import { chat, list, type Prompt } from '@forge/llm';
import { PROBES } from './probes';

const queue = new Queue({ key: 'probes' });
const PRICE = { in: 0.5 / 1e6, out: 2.5 / 1e6 }; // Haiku 5.5, docs/evidence/llm-cost.md; L0 returns the listed pricing
const CAP = { calls: 40, usd: 0.45 };
type Spend = { calls: number; input: number; output: number; usd: number };
type Web = { statusCode: number; headers: Record<string, string[]>; body: string };
const json = (o: unknown): Web => ({ statusCode: 200, headers: { 'Content-Type': ['application/json'] }, body: JSON.stringify(o) });

function errorShape(e: unknown): Record<string, unknown> {
  if (!(e instanceof Error)) return { class: typeof e, message: String(e) };
  return { class: e.constructor.name, message: e.message, ...Object.fromEntries(Object.entries(e)) };
}

async function runProbe(probe: string, where: 'consumer' | 'resolver'): Promise<Record<string, unknown>> {
  // M3-01/M3-08: a recording probe ("m301-…", "m308-…") replays the exact product prompt stored by `push`.
  const stored = /^m30[18]-/.test(probe) ? ((await kvs.get(`request:${probe}`)) as Prompt | undefined) : undefined;
  const make = PROBES[probe] ?? (stored === undefined ? undefined : () => stored);
  if (!make) throw new Error(`unknown probe ${probe}`);
  const spend: Spend = ((await kvs.get('spend')) as Spend | undefined) ?? { calls: 0, input: 0, output: 0, usd: 0 };
  const request = make();
  const record: Record<string, unknown> = { probe, where, at: new Date().toISOString(), request };
  if (request !== 'list') {
    if (spend.calls >= CAP.calls || spend.usd >= CAP.usd) {
      record.error = { class: 'SpikeCapReached', message: `spike cap reached: ${JSON.stringify(spend)}` };
      await kvs.set(`result:${probe}`, record);
      return record;
    }
    spend.calls += 1;
  }
  const t = Date.now();
  try {
    const response = request === 'list' ? await list() : await chat(request as Prompt);
    record.response = response;
    const u = (response as { usage?: { input_tokens?: number; output_tokens?: number } }).usage;
    if (u) {
      spend.input += u.input_tokens ?? 0; spend.output += u.output_tokens ?? 0;
      spend.usd += (u.input_tokens ?? 0) * PRICE.in + (u.output_tokens ?? 0) * PRICE.out;
    }
  } catch (e) {
    record.error = errorShape(e);
  }
  record.ms = Date.now() - t;
  record.spendAfter = { ...spend };
  await kvs.set('spend', spend);
  await kvs.set(`result:${probe}`, record);
  return record;
}

export async function push(request: { body?: string }): Promise<Web> {
  const { probe, request: prompt } = JSON.parse(request.body || '{}') as { probe?: string; request?: Prompt };
  // M3-01 recordings: the caller sends the product's exact prompt (built from src/domain/sop/prompt.ts).
  if (probe !== undefined && /^m30[18]-/.test(probe) && prompt !== undefined) await kvs.set(`request:${probe}`, prompt);
  else if (!probe || !PROBES[probe]) return json({ error: 'unknown probe' });
  await kvs.delete(`result:${probe}`);
  try {
    const res = await queue.push({ body: { probe } });
    return json({ queued: probe, jobId: res.jobId });
  } catch (e) {
    return json({ pushError: errorShape(e) });
  }
}

export async function result(request: { queryParameters?: Record<string, string[]> }): Promise<Web> {
  const probe = request.queryParameters?.probe?.[0] ?? '';
  return json(probe === 'spend' ? (await kvs.get('spend')) ?? null : (await kvs.get(`result:${probe}`)) ?? null);
}

export async function consumerHandler(event: { body?: { probe?: string } }): Promise<void> {
  await runProbe(String(event.body?.probe), 'consumer');
}

const resolver = new Resolver();
resolver.define('L9', async () => {
  const r = await runProbe('L9', 'resolver');
  return { ms: r.ms, error: r.error ? String((r.error as { message?: string }).message) : undefined };
});
resolver.define('push', async ({ payload }) => {
  try {
    const res = await queue.push({ body: { probe: String((payload as { probe: string }).probe) } });
    return { jobId: res.jobId };
  } catch (e) {
    return { error: errorShape(e) };
  }
});
export const handler = resolver.getDefinitions();
