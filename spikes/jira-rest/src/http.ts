// Throwaway M0-03 spike: a recording Jira client (asUser or asApp) that keeps every header.
import { asApp, asUser, assumeTrustedRoute } from '@forge/api';

export type Mode = 'asUser' | 'asApp';
export interface Call {
  request: { method: string; path: string; body?: unknown };
  status: number;
  ms: number;
  headers: Record<string, string>;
  body: unknown;
}

export class Rec {
  calls: Call[] = [];
  constructor(readonly mode: Mode, readonly deadline = Date.now() + 22000) {}

  async req(method: string, path: string, body?: unknown, keep = true): Promise<{ status: number; body: any; headers: Record<string, string> }> {
    if (Date.now() > this.deadline) throw new Error('spike deadline (22 s) reached');
    const client = this.mode === 'asUser' ? asUser() : asApp();
    const init: Record<string, unknown> = { method, headers: { Accept: 'application/json', 'Content-Type': 'application/json' } };
    if (body !== undefined) init.body = JSON.stringify(body);
    const t = Date.now();
    const timeout = new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout 15s')), 15000));
    const res = await Promise.race([client.requestJira(assumeTrustedRoute(path), init), timeout]);
    const text = await res.text();
    let parsed: unknown = text;
    try { parsed = text ? JSON.parse(text) : null; } catch { /* keep text */ }
    const headers: Record<string, string> = {};
    res.headers.forEach((v: string, k: string) => { headers[k] = v; });
    const call: Call = { request: { method, path, ...(body !== undefined ? { body } : {}) }, status: res.status, ms: Date.now() - t, headers, body: parsed };
    if (keep) this.calls.push(call);
    return { status: res.status, body: parsed as any, headers };
  }

  async ok(method: string, path: string, body?: unknown): Promise<any> {
    const r = await this.req(method, path, body);
    if (r.status < 200 || r.status > 299) throw new Error(`${method} ${path} -> ${r.status}: ${JSON.stringify(r.body).slice(0, 300)}`);
    return r.body;
  }
}
