import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SAMPLE_ACTIVITIES } from '../../../src/domain/sample/refund-ground-truth';
import { TRANSITION_IDS, type SampleProperty, type SampleSchema } from '../../../src/domain/sample/schema';
import { dryRun, LOAD_PROPERTY, LOAD_TAG, loadCase, loadPlan, loadProjectName, parseArgs, readEnv, redactor, REMOVE_DEADLINE_MS, REMOVE_POLL_MS, removeLoad, seed, type Fetch, type SeedDeps, type SeedEnv } from './seed';

const ENV: SeedEnv = { site: 'trodden-dev.atlassian.net', email: 'canary@example.com', token: 'canary-value-123' };
const BASIC = Buffer.from(`${ENV.email}:${ENV.token}`).toString('base64');

/** The sample's `trodden.sample` project property as recorded live (M2-04): the wrapper, schema inside. */
const RECORDED_PROPERTY = (JSON.parse(readFileSync('fixtures/sample-schema/M2-04-project-property.json', 'utf8')) as { body: { value: SampleProperty } }).body.value;
const SAMPLE = RECORDED_PROPERTY.schema as SampleSchema;
const SAMPLE_ID = RECORDED_PROPERTY.projectId;
const SAMPLE_KEY = RECORDED_PROPERTY.projectKey;

interface FakeIssue {
  projectId: string;
  labels: string[];
  props: Record<string, unknown>;
  status: string;
  statusChanges: number;
}

/** An in-memory Jira answering exactly the calls the seeder makes. `failOn` throws a network error. */
function fakeJira(opts: { failOnTransition?: number; taskStuck?: boolean; taskFails?: boolean } = {}) {
  const projects = new Map<string, { key: string; name: string; properties: Record<string, unknown> }>([
    [SAMPLE_ID, { key: SAMPLE_KEY, name: `Trodden sample: refunds (${SAMPLE_KEY})`, properties: { 'trodden.sample': RECORDED_PROPERTY } }],
  ]);
  const issues = new Map<string, FakeIssue>();
  const roleActors: Record<string, string[]> = {};
  const calls: { method: string; path: string; auth: string | undefined; url: string }[] = [];
  const toStatus = Object.fromEntries(SAMPLE_ACTIVITIES.map((a) => [TRANSITION_IDS[a], SAMPLE.statusIds[a]]));
  let nextId = 70000;
  let transitions = 0;
  /** Async delete tasks: task ID → project ID and polls so far. It runs 0% → 50% → done. */
  const tasks = new Map<string, { projectId: string; polls: number }>();
  const json = (status: number, body: unknown = null) => Promise.resolve({ status, headers: { get: () => null }, text: () => Promise.resolve(body === null ? '' : JSON.stringify(body)) });

  const fetch: Fetch = (url, init) => {
    const u = new URL(url);
    const path = u.pathname;
    const body = init.body === undefined ? {} : (JSON.parse(init.body) as Record<string, unknown>);
    calls.push({ method: init.method, path, auth: init.headers.Authorization, url });
    const m = init.method;
    let r: RegExpExecArray | null;
    if (m === 'GET' && path === '/rest/api/3/project/search') {
      const query = (u.searchParams.get('query') ?? '').toLowerCase();
      const values = [...projects].filter(([, p]) => p.name.toLowerCase().includes(query)).map(([id, p]) => ({ id, key: p.key, name: p.name, properties: p.properties }));
      return json(200, { values });
    }
    if (m === 'GET' && (r = /^\/rest\/api\/3\/project\/([A-Z0-9]+)$/.exec(path))) return [...projects.values()].some((p) => p.key === r?.[1]) ? json(200, {}) : json(404, { errorMessages: ['nope'] });
    if (m === 'GET' && path === '/rest/api/3/myself') return json(200, { accountId: 'acc-owner' });
    if (m === 'GET' && /^\/rest\/api\/3\/project\/\d+\/permissionscheme$/.test(path))
      return json(200, { permissions: [{ permission: 'ADMINISTER_PROJECTS', holder: { type: 'projectRole', value: '10002' } }, { permission: 'BROWSE_PROJECTS', holder: { type: 'projectRole', value: '10019' } }] });
    if (m === 'GET' && /^\/rest\/api\/3\/project\/\d+\/roledetails$/.test(path)) return json(200, [{ id: 10002, type: 'NORMAL' }, { id: 10019, type: 'NORMAL' }, { id: 10151, type: 'GUEST_ROLE' }]);
    if ((r = /^\/rest\/api\/3\/project\/(\d+)\/role\/10002$/.exec(path))) {
      const admins = (roleActors[r[1] ?? ''] ??= []);
      if (m === 'POST') admins.push(...(body.user as string[]));
      return json(200, { actors: admins.map((accountId) => ({ actorUser: { accountId } })) });
    }
    if (m === 'POST' && path === '/rest/api/3/project') {
      const id = String(nextId++);
      projects.set(id, { key: body.key as string, name: body.name as string, properties: {} });
      return json(201, { id, key: body.key });
    }
    if (m === 'PUT' && (r = /^\/rest\/api\/3\/project\/(\d+)\/properties\/(.+)$/.exec(path))) {
      const p = projects.get(r[1] ?? '');
      if (p) p.properties[decodeURIComponent(r[2] ?? '')] = body;
      return json(200, {});
    }
    if (m === 'GET' && path === '/rest/api/3/issuetypescheme/project') return json(200, { values: [{ issueTypeScheme: { id: '900' } }] });
    if (m === 'GET' && path === '/rest/api/3/issuetypescheme/mapping') return json(200, { values: [{ issueTypeId: '10002' }] });
    if (m === 'PUT' && /^\/rest\/api\/3\/issuetypescheme\/900\/issuetype$/.test(path)) return json(204);
    if (m === 'GET' && path === '/rest/api/3/issuetypescreenscheme/project') return json(200, { values: [{ issueTypeScreenScheme: { id: '901' } }] });
    if (m === 'PUT' && (path === '/rest/api/3/issuetypescreenscheme/project' || path === '/rest/api/3/workflowscheme/project')) return json(204);
    if (m === 'POST' && path === '/rest/api/3/search/jql') {
      const pid = /project = (\d+)/.exec(body.jql as string)?.[1];
      const all = [...issues].filter(([, i]) => i.projectId === pid && i.labels.includes(LOAD_TAG));
      const start = body.nextPageToken === undefined ? 0 : Number(body.nextPageToken);
      const page = all.slice(start, start + 100);
      const more = start + 100 < all.length;
      return json(200, { issues: page.map(([id, i]) => ({ id, properties: { [LOAD_PROPERTY]: i.props[LOAD_PROPERTY] } })), ...(more ? { nextPageToken: String(start + 100) } : { isLast: true }) });
    }
    if (m === 'POST' && path === '/rest/api/3/issue') {
      const id = String(nextId++);
      const fields = body.fields as Record<string, { id: string }>;
      const props = Object.fromEntries((body.properties as { key: string; value: unknown }[]).map((p) => [p.key, p.value]));
      issues.set(id, { projectId: fields.project?.id ?? '', labels: (body.fields as { labels: string[] }).labels, props, status: SAMPLE.statusIds.received, statusChanges: 0 });
      return json(201, { id });
    }
    if (m === 'PUT' && (r = /^\/rest\/api\/3\/issue\/(\d+)\/properties\/(.+)$/.exec(path))) {
      const i = issues.get(r[1] ?? '');
      if (i) i.props[decodeURIComponent(r[2] ?? '')] = body;
      return json(200, {});
    }
    if (m === 'PUT' && /^\/rest\/api\/3\/issue\/\d+$/.test(path)) return json(204);
    if (m === 'POST' && (r = /^\/rest\/api\/3\/issue\/(\d+)\/transitions$/.exec(path))) {
      transitions++;
      if (opts.failOnTransition !== undefined && transitions === opts.failOnTransition) return Promise.reject(new Error(`boom ${init.headers.Authorization}`));
      const i = issues.get(r[1] ?? '');
      const to = toStatus[(body.transition as { id: string }).id];
      if (!i || to === undefined || to === i.status) return json(400, { errorMessages: ['bad transition'] });
      i.status = to;
      i.statusChanges++;
      return json(204);
    }
    if (m === 'GET' && (r = /^\/rest\/api\/3\/issue\/(\d+)\/changelog$/.exec(path))) {
      const i = issues.get(r[1] ?? '');
      const values = Array.from({ length: i?.statusChanges ?? 0 }, () => ({ items: [{ fieldId: 'status' }, { fieldId: 'customfield_10502' }] }));
      return json(200, { values, isLast: true });
    }
    if (m === 'POST' && (r = /^\/rest\/api\/3\/project\/(\d+)\/delete$/.exec(path))) {
      if (!projects.has(r[1] ?? '')) return json(404, { errorMessages: ['No project could be found'] });
      const id = String(10000 + tasks.size);
      tasks.set(id, { projectId: r[1] ?? '', polls: 0 });
      return json(303, { self: `https://trodden-dev.atlassian.net/rest/api/3/task/${id}`, id, status: 'ENQUEUED', progress: 0 });
    }
    if (m === 'GET' && (r = /^\/rest\/api\/3\/task\/(\d+)$/.exec(path))) {
      const t = tasks.get(r[1] ?? '');
      if (t === undefined) return json(404, {});
      t.polls++;
      if (opts.taskFails === true) return json(200, { id: r[1], status: 'FAILED', progress: 10 });
      if (opts.taskStuck === true || t.polls < 3) return json(200, { id: r[1], status: 'RUNNING', progress: opts.taskStuck === true ? 50 : (t.polls - 1) * 50 });
      projects.delete(t.projectId);
      for (const [id, i] of issues) if (i.projectId === t.projectId) issues.delete(id);
      return json(200, { id: r[1], status: 'COMPLETE', progress: 100 });
    }
    // An unknown call answers 401 and echoes the auth header, as a hostile body would.
    return json(401, { message: `unexpected ${m} ${path} ${init.headers.Authorization}` });
  };
  return { fetch, projects, issues, calls, roleActors, tasks };
}

function deps(fetch: Fetch): SeedDeps & { lines: string[]; slept: number[] } {
  const lines: string[] = [];
  const slept: number[] = [];
  const redact = redactor([ENV.email, ENV.token]);
  // The clock advances only by the sleeps, so the removal deadline is reached deterministically.
  return { fetch, out: (l) => lines.push(redact(l)), sleep: (ms) => Promise.resolve(void slept.push(ms)), now: () => slept.reduce((n, ms) => n + ms, 0), concurrency: 4, lines, slept };
}

const loadIssues = (jira: ReturnType<typeof fakeJira>) => [...jira.issues.values()].filter((i) => i.projectId !== SAMPLE_ID);

describe('load cases', () => {
  it('are the M2-04 ground truth with seeded noise: deterministic, resolved, no self-transitions', () => {
    const plan = loadPlan(500);
    expect(plan).toEqual(loadPlan(500));
    expect(plan.every((c) => c.steps[0]?.activity === 'received' && c.steps.at(-1)?.activity === 'done')).toBe(true);
    expect(plan.every((c) => c.steps.every((s, i) => i === 0 || c.steps[i - 1]?.activity !== s.activity))).toBe(true);
    const noisy = plan.filter((c) => c.noise !== 'none').length;
    expect(noisy).toBeGreaterThan(25);
    expect(noisy).toBeLessThan(80);
    expect(loadCase(50).amount).toBe(loadCase(0).amount);
  });
});

describe('seed-load-project against a fake Jira', () => {
  it('creates 500 resolved, tagged cases in a new TRODLOAD project wired to the sample workflow', async () => {
    const jira = fakeJira();
    const d = deps(jira.fetch);
    const s = await seed(500, ENV, d);
    expect(s).toEqual({ projectKey: 'TRODLOAD', created: 500, resumed: 0, skipped: 0, duplicates: 0 });
    const made = loadIssues(jira);
    expect(made).toHaveLength(500);
    expect(new Set(made.map((i) => (i.props[LOAD_PROPERTY] as { index: number }).index)).size).toBe(500);
    expect(made.every((i) => i.status === SAMPLE.statusIds.done && (i.props[LOAD_PROPERTY] as { complete?: boolean }).complete === true)).toBe(true);
    const load = [...jira.projects.values()].find((p) => p.key === 'TRODLOAD');
    expect(load?.name).toBe(loadProjectName('TRODLOAD'));
    expect(load?.properties[LOAD_PROPERTY]).toMatchObject({ tag: LOAD_TAG, sampleProjectId: SAMPLE_ID });
    expect(jira.calls.some((c) => c.path === '/rest/api/3/workflowscheme/project')).toBe(true);
    // The runner is made project admin (Administrators: the role granting ADMINISTER_PROJECTS), once.
    const loadId = [...jira.projects].find(([, p]) => p.key === 'TRODLOAD')?.[0] ?? '';
    expect(jira.roleActors[loadId]).toEqual(['acc-owner']);
    await seed(500, ENV, deps(jira.fetch));
    expect(jira.roleActors[loadId]).toEqual(['acc-owner']);
  });

  it('resumes after an interruption without duplicates, finishing the interrupted case from its changelog', async () => {
    const jira = fakeJira({ failOnTransition: 700 });
    const first = deps(jira.fetch);
    await expect(seed(500, ENV, first)).rejects.toThrow(/POST \/rest\/api\/3\/issue\/\d+\/transitions failed/);
    const partial = loadIssues(jira);
    expect(partial.length).toBeGreaterThan(0);
    expect(partial.length).toBeLessThan(500);
    const second = deps(jira.fetch);
    const s = await seed(500, ENV, second);
    expect(s.duplicates).toBe(0);
    expect(s.created + s.resumed + s.skipped).toBe(500);
    expect(s.resumed).toBeGreaterThan(0);
    expect(second.lines[0]).toMatch(/^resuming load project TRODLOAD/);
    const all = loadIssues(jira);
    expect(all).toHaveLength(500);
    expect(new Set(all.map((i) => (i.props[LOAD_PROPERTY] as { index: number }).index)).size).toBe(500);
    // Every case took exactly its planned path: no step repeated or lost by the resume.
    for (const i of all) {
      const index = (i.props[LOAD_PROPERTY] as { index: number }).index;
      expect(i.statusChanges).toBe(loadCase(index).steps.length - 1);
      expect(i.status).toBe(SAMPLE.statusIds.done);
    }
    // A third run finds everything complete and makes no issue.
    const third = await seed(500, ENV, deps(jira.fetch));
    expect(third).toMatchObject({ created: 0, resumed: 0, skipped: 500 });
  });

  it('--remove deletes only the tagged load project and leaves the sample project untouched', async () => {
    const jira = fakeJira();
    await seed(20, ENV, deps(jira.fetch));
    jira.projects.set('10999', { key: 'TRODLOAD9', name: loadProjectName('TRODLOAD9'), properties: {} }); // untagged look-alike
    jira.projects.set('10998', { key: 'TRODLOAD8', name: loadProjectName('TRODLOAD8'), properties: { [LOAD_PROPERTY]: { tag: LOAD_TAG }, 'trodden.sample': RECORDED_PROPERTY } });
    const sampleBefore = JSON.stringify(jira.projects.get(SAMPLE_ID));
    const d = deps(jira.fetch);
    expect(await removeLoad(ENV, d)).toEqual(['TRODLOAD']);
    expect([...jira.projects.values()].map((p) => p.key).sort()).toEqual(['TRODLOAD8', 'TRODLOAD9', SAMPLE_KEY].sort());
    expect(JSON.stringify(jira.projects.get(SAMPLE_ID))).toBe(sampleBefore);
    expect(loadIssues(jira).filter((i) => i.projectId !== '10999' && i.projectId !== '10998')).toHaveLength(0);
    expect(jira.calls.filter((c) => c.method === 'DELETE')).toEqual([]);
    expect(jira.calls.filter((c) => c.path.endsWith('/delete')).map((c) => [c.method, c.path])).toEqual([['POST', `/rest/api/3/project/${[...jira.tasks.values()][0]?.projectId}/delete`]]);
    expect(await removeLoad(ENV, deps(jira.fetch))).toEqual([]);
  });

  it('--remove uses the async delete and polls its task, printing progress, until it completes (BL-01: the sync DELETE timed out on 521 issues)', async () => {
    const jira = fakeJira();
    await seed(20, ENV, deps(jira.fetch));
    const d = deps(jira.fetch);
    expect(await removeLoad(ENV, d)).toEqual(['TRODLOAD']);
    expect(d.lines.filter((l) => l.startsWith('remov'))).toEqual(['removing load project TRODLOAD (70000): task 10000', 'removing TRODLOAD: 0%', 'removing TRODLOAD: 50%', 'removed load project TRODLOAD (70000)']);
    expect(jira.calls.filter((c) => c.path === '/rest/api/3/task/10000')).toHaveLength(3);
    expect(d.slept).toEqual([REMOVE_POLL_MS, REMOVE_POLL_MS]);
    expect(loadIssues(jira)).toHaveLength(0);
  });

  it('--remove stops at the deadline with a clear error, and a failed task is an error', async () => {
    const stuck = fakeJira({ taskStuck: true });
    await seed(5, ENV, deps(stuck.fetch));
    const d = deps(stuck.fetch);
    await expect(removeLoad(ENV, d)).rejects.toThrow(`removing TRODLOAD: delete task 10000 still RUNNING after ${REMOVE_DEADLINE_MS / 1000} s; rerun --remove to check`);
    expect(d.slept).toHaveLength(REMOVE_DEADLINE_MS / REMOVE_POLL_MS);
    expect(d.lines.filter((l) => l === 'removing TRODLOAD: 50%')).toHaveLength(1);
    const failing = fakeJira({ taskFails: true });
    await seed(5, ENV, deps(failing.fetch));
    await expect(removeLoad(ENV, deps(failing.fetch))).rejects.toThrow('removing TRODLOAD: delete task 10000 ended FAILED');
  });

  it('reads the sample schema from the recorded property wrapper, and refuses a property of another project', async () => {
    const jira = fakeJira();
    const sample = jira.projects.get(SAMPLE_ID);
    if (sample === undefined) throw new Error('fake has no sample');
    sample.properties['trodden.sample'] = { ...RECORDED_PROPERTY, projectId: '99999', schema: { ...SAMPLE, projectId: '99999' } };
    await expect(seed(1, ENV, deps(jira.fetch))).rejects.toThrow(/no sample workspace/);
    sample.properties['trodden.sample'] = SAMPLE; // a bare schema is not the property's shape
    await expect(seed(1, ENV, deps(jira.fetch))).rejects.toThrow(/no sample workspace/);
  });

  it('calls only FORGE_DEV_SITE, with basic auth', async () => {
    const jira = fakeJira();
    await seed(3, ENV, deps(jira.fetch));
    expect(jira.calls.every((c) => c.url.startsWith('https://trodden-dev.atlassian.net/rest/api/3/'))).toBe(true);
    expect(jira.calls.every((c) => c.auth === `Basic ${BASIC}`)).toBe(true);
  });

  it('never prints a credential: progress, errors with hostile bodies and network errors all stay clean', async () => {
    const lines: string[] = [];
    const jira = fakeJira({ failOnTransition: 5 });
    const d = deps(jira.fetch);
    const err = await seed(10, ENV, d).catch((e: unknown) => e);
    const hostile: Fetch = (_url, init) => Promise.resolve({ status: 401, headers: { get: () => null }, text: () => Promise.resolve(JSON.stringify({ echo: init.headers.Authorization })) });
    const err2 = await removeLoad(ENV, deps(hostile)).catch((e: unknown) => e);
    lines.push(...d.lines, String(err), String(err2), String((err as Error).stack), String((err2 as Error).stack));
    const out = lines.join('\n');
    expect(String(err2)).toMatch(/returned 401/);
    for (const secret of [ENV.token, ENV.email, BASIC]) expect(out).not.toContain(secret);
  });
});

describe('environment and arguments', () => {
  it('accepts only an atlassian.net dev site and names missing variables without values', () => {
    expect(readEnv({ FORGE_DEV_SITE: 'https://trodden-dev.atlassian.net/', FORGE_EMAIL: 'a@b.c', FORGE_API_TOKEN: 't' })).toEqual({ ok: { site: 'trodden-dev.atlassian.net', email: 'a@b.c', token: 't' } });
    expect(readEnv({ FORGE_DEV_SITE: 'evil.example.com', FORGE_EMAIL: 'a@b.c', FORGE_API_TOKEN: 'secret-xyz' })).toEqual({ problems: ['FORGE_DEV_SITE is not an *.atlassian.net host'] });
    expect(JSON.stringify(readEnv({ FORGE_API_TOKEN: 'secret-xyz' }))).not.toContain('secret-xyz');
  });

  it('refuses any argument that could point it elsewhere, without echoing it', () => {
    expect(parseArgs(['--count', '500'])).toEqual({ mode: 'seed', count: 500 });
    expect(parseArgs(['--remove'])).toEqual({ mode: 'remove', count: 500 });
    expect(parseArgs(['--count', '0'])).toHaveProperty('error');
    const bad = parseArgs(['--site', 'other.atlassian.net']);
    expect(bad).toHaveProperty('error');
    expect(JSON.stringify(bad)).not.toContain('other.atlassian.net');
  });

  it('a dry run makes no call and prints which variables are set, never their values', () => {
    const lines = dryRun(500, { FORGE_DEV_SITE: 'trodden-dev.atlassian.net', FORGE_EMAIL: ENV.email, FORGE_API_TOKEN: ENV.token }).join('\n');
    expect(lines).toMatch(/would seed 500 resolved cases/);
    for (const secret of [ENV.token, ENV.email, 'trodden-dev']) expect(lines).not.toContain(secret);
  });

  // Four Node child processes: their start-up crossed vitest's 5 s default under the full suite's
  // parallel load (BL-01 7763554163). The timeout covers process start-up, not slower logic.
  it('the CLI canary: a fake token never reaches stdout or stderr (dry run, missing env, refused argument)', { timeout: 30_000 }, () => {
    const run = (args: string[]) => {
      try {
        return execFileSync(process.execPath, ['scripts/load/seed-load-project.mjs', ...args], {
          env: { PATH: process.env.PATH ?? '', FORGE_API_TOKEN: 'canary-value-123', FORGE_EMAIL: 'canary@example.com' },
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
        });
      } catch (e) {
        const x = e as { stdout?: string; stderr?: string };
        return `${x.stdout ?? ''}${x.stderr ?? ''}`;
      }
    };
    const out = [run(['--dry-run']), run(['--count', '5']), run(['--remove']), run(['canary-value-123'])].join('\n');
    expect(out).toMatch(/dry run: no Jira calls/);
    expect(out).toMatch(/FORGE_DEV_SITE is not set/);
    expect(out).not.toContain('canary-value-123');
    expect(out).not.toContain('canary@example.com');
  });
});
