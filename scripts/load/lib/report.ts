/**
 * The points report (M3-11, ADR-0020): turns `forge logs` output into points per flow, the latency
 * SLO timings and the scaling arithmetic, and checks that ADR-0020's Measured section reproduces
 * from the JSON. Pure: the CLI (`points-report.mjs`) does the file I/O.
 *
 * Input lines are the app's allow-listed JSON log lines (`src/adapters/log`), wherever they sit in a
 * `forge logs` line: `jira_call` (one per Jira call, `src/adapters/jira/points.ts`), `collect` (cases),
 * `label` (`wallMs`: run created → drafted), `conformance` (`lagMs`: resolved → verdict) and
 * `reconcile` (`enqueued`, `procedures`; per sweep). Since M3-06 the hourly run also carries the Teamwork Graph sweep
 * under the same runId: its calls (those after the conformance sweep's `reconcile` line) are split into a run of their
 * own, `<runId>#teamwork-graph`, and reported as their own row. Points are derived (no points header exists, M0-03) in two
 * readings: `lean` and `authors` (embedded user objects at 2 points). The headline is `authors`.
 */

export type Reading = 'lean' | 'authors';
export const READINGS: readonly Reading[] = ['lean', 'authors'];

export const FLOW_NAMES = ['discovery50', 'discovery500Off', 'discovery500On', 'conformance', 'reconciler0', 'reconciler20', 'twgSweep', 'twgRelist', 'agentRead'] as const;
export type FlowName = (typeof FLOW_NAMES)[number];
/** Flows the JSON must have for a complete run; `discovery500On` may equal Off when no comments are fetched. */
export const REQUIRED_FLOWS: readonly FlowName[] = ['discovery50', 'discovery500Off', 'conformance', 'reconciler0', 'reconciler20', 'agentRead'];

export interface Call {
  readonly ts: string;
  readonly runId: string;
  readonly flow: string;
  readonly endpoint: string;
  readonly httpStatus: number;
  readonly objects: number;
  readonly lean: number;
  readonly authors: number;
  readonly pointsHeader: boolean;
}

type Event = Readonly<Record<string, unknown>>;

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

/** Every JSON log line in the text, wherever it starts in its line; other lines are skipped. */
export function parseLog(text: string): { calls: Call[]; events: Event[] } {
  const calls: Call[] = [];
  const events: Event[] = [];
  for (const line of text.split('\n')) {
    const at = line.indexOf('{');
    if (at < 0) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line.slice(at));
    } catch {
      continue;
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) continue;
    const e = parsed as Event;
    if (str(e.event) === null) continue;
    if (e.event !== 'jira_call') {
      events.push(e);
      continue;
    }
    const runId = str(e.runId);
    const flow = str(e.flow);
    const lean = num(e.points);
    const authors = num(e.pointsAuthors);
    if (runId === null || flow === null || lean === null || authors === null) continue;
    calls.push({ ts: str(e.ts) ?? '', runId, flow, endpoint: str(e.endpoint) ?? 'other', httpStatus: num(e.httpStatus) ?? 0, objects: num(e.objects) ?? 0, lean, authors, pointsHeader: e.pointsHeader === true });
  }
  return { calls, events };
}

export interface RunTotals {
  readonly runId: string;
  readonly flow: string;
  readonly calls: number;
  readonly objects: number;
  readonly points: Readonly<Record<Reading, number>>;
  readonly byEndpoint: Readonly<Record<string, { calls: number; objects: number; lean: number; authors: number }>>;
  readonly commentCalls: number;
  readonly permissionCalls: number;
  readonly cases: number | null;
  readonly wallMs: number | null;
  readonly lagMs: number | null;
  readonly enqueued: number | null;
  readonly procedures: number | null;
  /** Teamwork Graph sweep only: versions seen and audiences re-listed. */
  readonly versions?: number;
  readonly relisted?: number;
  /** Teamwork Graph sweep since ADR-0034: access signals read and versions skipped. */
  readonly signalled?: number;
  readonly skipped?: number;
  readonly outcome: string | null;
}

/** The suffix of the Teamwork Graph part of an hourly reconciler run. */
export const TWG_SUFFIX = '#teamwork-graph';

/**
 * Splits an hourly run that logged both sweeps: calls after the conformance sweep's `reconcile` line belong to the
 * Teamwork Graph sweep (the sweeps run in order, M3-06). A run without a Teamwork Graph line is left whole (M3-11).
 */
function splitSweeps(calls: readonly Call[], events: readonly Event[]): Call[] {
  const cut = new Map<string, string>();
  for (const e of events) {
    if (e.event !== 'reconcile' || e.sweep !== 'conformance' || str(e.runId) === null || str(e.ts) === null) continue;
    const twg = events.some((t) => t.event === 'reconcile' && t.sweep === 'teamwork-graph' && t.runId === e.runId);
    if (twg) cut.set(e.runId as string, e.ts as string);
  }
  return calls.map((c) => {
    const at = cut.get(c.runId);
    return at !== undefined && c.ts > at ? { ...c, runId: `${c.runId}${TWG_SUFFIX}`, flow: 'twg' } : c;
  });
}

/** Totals per runId, joined with that run's own events (cases, wall time, lag, reconciler counts). */
export function runTotals(rawCalls: readonly Call[], events: readonly Event[]): RunTotals[] {
  const byRun = new Map<string, Call[]>();
  for (const c of splitSweeps(rawCalls, events)) byRun.set(c.runId, [...(byRun.get(c.runId) ?? []), c]);
  const base = (runId: string): string => (runId.endsWith(TWG_SUFFIX) ? runId.slice(0, -TWG_SUFFIX.length) : runId);
  const eventsOf = (runId: string, name: string): Event[] => events.filter((e) => e.runId === base(runId) && e.event === name);
  return [...byRun].map(([runId, cs]) => {
    const byEndpoint: Record<string, { calls: number; objects: number; lean: number; authors: number }> = {};
    for (const c of cs) {
      const e = (byEndpoint[c.endpoint] ??= { calls: 0, objects: 0, lean: 0, authors: 0 });
      e.calls++;
      e.objects += c.objects;
      e.lean += c.lean;
      e.authors += c.authors;
    }
    const collect = eventsOf(runId, 'collect').find((e) => num(e.cases) !== null);
    const drafted = eventsOf(runId, 'label').find((e) => e.outcome === 'drafted');
    const check = eventsOf(runId, 'conformance').at(-1);
    const reconcile = eventsOf(runId, 'reconcile').find((e) => e.sweep === 'conformance');
    const twg = runId.endsWith(TWG_SUFFIX) ? eventsOf(runId, 'reconcile').find((e) => e.sweep === 'teamwork-graph') : undefined;
    return {
      runId,
      flow: cs[0]?.flow ?? 'other',
      calls: cs.length,
      objects: cs.reduce((n, c) => n + c.objects, 0),
      points: { lean: cs.reduce((n, c) => n + c.lean, 0), authors: cs.reduce((n, c) => n + c.authors, 0) },
      byEndpoint,
      commentCalls: cs.filter((c) => c.endpoint === 'search_comments' || c.endpoint === 'comments' || c.endpoint === 'comment').length,
      permissionCalls: cs.filter((c) => c.endpoint === 'permissions_check').length,
      cases: num(collect?.cases),
      wallMs: num(drafted?.wallMs),
      lagMs: num(check?.lagMs),
      enqueued: twg === undefined ? num(reconcile?.enqueued) : num(twg.enqueued),
      procedures: num(reconcile?.procedures),
      ...(twg === undefined ? {} : { versions: num(twg.versions) ?? 0, relisted: num(twg.relisted) ?? 0 }),
      ...(twg === undefined || num(twg.signalled) === null ? {} : { signalled: num(twg.signalled) ?? 0, skipped: num(twg.skipped) ?? 0 }),
      outcome: str(check?.outcome) ?? str(drafted?.outcome) ?? null,
    };
  });
}

/** Which run measures which flow: explicit `labels` first, then by shape. */
export function classify(runs: readonly RunTotals[], labels: Readonly<Partial<Record<FlowName, string>>> = {}): Partial<Record<FlowName, RunTotals>> {
  const out: Partial<Record<FlowName, RunTotals>> = {};
  const last = (pred: (r: RunTotals) => boolean): RunTotals | undefined => runs.filter(pred).at(-1);
  const discovery = (r: RunTotals) => r.flow === 'discovery' && r.cases !== null;
  const pick: Record<FlowName, () => RunTotals | undefined> = {
    discovery50: () => last((r) => discovery(r) && (r.cases ?? 0) <= 100),
    discovery500Off: () => last((r) => discovery(r) && (r.cases ?? 0) >= 400 && r.commentCalls === 0),
    discovery500On: () => last((r) => discovery(r) && (r.cases ?? 0) >= 400 && r.commentCalls > 0),
    conformance: () => last((r) => r.flow === 'conformance' && r.outcome === 'checked'),
    // The pass that read nothing new; before the watermark (M3-11) every pass read, so any 0-enqueued pass.
    reconciler0: () => last((r) => r.flow === 'reconciler' && r.enqueued === 0 && r.objects === 0) ?? last((r) => r.flow === 'reconciler' && r.enqueued === 0),
    // The pass after ~20 resolutions: by enqueued count, else (the resolve trigger checked them first, as on every
    // live run so far) by the resolutions it read.
    reconciler20: () =>
      runs
        .filter((r) => r.flow === 'reconciler' && (r.enqueued ?? 0) > 0)
        .sort((a, b) => Math.abs((a.enqueued ?? 0) - 20) - Math.abs((b.enqueued ?? 0) - 20))
        .at(0) ??
      runs
        .filter((r) => r.flow === 'reconciler' && r.objects >= 10)
        .sort((a, b) => Math.abs(a.objects - 20) - Math.abs(b.objects - 20))
        .at(0),
    agentRead: () => last((r) => r.flow === 'agent' && r.permissionCalls > 0) ?? last((r) => r.flow === 'agent'),
    // ADR-0034: the latest pass that read signals and re-listed nothing; before it, the Teamwork Graph part of the
    // 0-missing pass, measured in the same hourly run.
    twgSweep: () =>
      last((r) => r.signalled !== undefined && r.signalled > 0 && r.relisted === 0) ??
      (out.reconciler0 === undefined ? undefined : runs.find((r) => r.runId === `${out.reconciler0?.runId ?? ''}${TWG_SUFFIX}`)),
    // ADR-0034: the latest pass that re-listed (an access change, a missing signal or the backstop).
    twgRelist: () => last((r) => r.signalled !== undefined && (r.relisted ?? 0) > 0),
  };
  for (const name of FLOW_NAMES) {
    const id = labels[name];
    const run = id === undefined ? pick[name]() : runs.find((r) => r.runId === id);
    if (run !== undefined) out[name] = run;
  }
  return out;
}

export interface FlowPoints {
  readonly runId: string;
  readonly calls: number;
  readonly objects: number;
  readonly lean: number;
  readonly authors: number;
  readonly cases?: number;
  readonly enqueued?: number;
  readonly procedures?: number;
  readonly versions?: number;
  readonly relisted?: number;
  readonly signalled?: number;
  readonly skipped?: number;
  readonly commentCalls: number;
  readonly permissionCalls: number;
  readonly byEndpoint: RunTotals['byEndpoint'];
}

export interface Assumptions {
  readonly budgetPerHour: number;
  readonly proceduresPerSite: number;
  readonly rediscoveriesPerProcedurePerMonth: number;
  readonly daysPerMonth: number;
  readonly checksPerSitePerDay: number;
  readonly agentReadsPerSitePerDay: number;
  readonly reconcilerPassesPerDay: number;
  readonly peakFactor: number;
  /** ADR-0034: a full Teamwork Graph re-list at least this often per version (the backstop). Absent before M4-11. */
  readonly twgRelistEveryHours?: number;
}

/** Architecture §1 load (≤ 20 procedures, monthly re-discovery, ≤ 1,000 agent reads) and M0-03's medium check rate. */
export const DEFAULT_ASSUMPTIONS: Assumptions = {
  budgetPerHour: 65_000,
  proceduresPerSite: 20,
  rediscoveriesPerProcedurePerMonth: 1,
  daysPerMonth: 30,
  checksPerSitePerDay: 240,
  agentReadsPerSitePerDay: 1_000,
  reconcilerPassesPerDay: 24,
  peakFactor: 5,
  twgRelistEveryHours: 24,
};

export interface ReadingArithmetic {
  readonly discoveryPerDay: number;
  readonly checksPerDay: number;
  readonly reconcilerPerDay: number;
  /** The Teamwork Graph sweep in the hourly run (M3-06); absent when not measured (M3-11). */
  readonly twgSweepPerDay?: number;
  readonly agentReadsPerDay: number;
  readonly perSitePerDay: number;
  readonly perSitePerHour: number;
  readonly sitesEvenSpread: number;
  readonly sitesPeakHour: number;
  /** Active sites at which the per-tenant points tier is needed: the peak-hour figure. */
  readonly tierNeededAt: number;
}

export type Arithmetic = Readonly<Record<Reading, ReadingArithmetic>>;

type Flows = Partial<Record<FlowName, FlowPoints>>;

const round1 = (n: number): number => Math.round(n * 10) / 10;

/** Points per site per day and sites supported, from the measured flows. Deterministic (rounded once). */
export function arithmetic(flows: Flows, a: Assumptions): Arithmetic {
  const discovery = flows.discovery500On ?? flows.discovery500Off;
  const need = (f: FlowPoints | undefined, name: string): FlowPoints => {
    if (f === undefined) throw new Error(`arithmetic needs the ${name} flow`);
    return f;
  };
  const d = need(discovery, 'discovery500');
  const c = need(flows.conformance, 'conformance');
  const r = need(flows.reconciler0, 'reconciler0');
  const g = need(flows.agentRead, 'agentRead');
  const t = flows.twgSweep;
  const hourly = (f: FlowPoints, reading: Reading): number => Math.round(a.reconcilerPassesPerDay * a.proceduresPerSite * (f[reading] / Math.max(1, f.procedures ?? 1)));
  const twgDay = (f: FlowPoints, reading: Reading): number => {
    const relist = flows.twgRelist;
    // Before ADR-0034 (no signal counts): every pass re-listed, scaled per procedure as measured (M3-06).
    if (f.signalled === undefined || relist?.signalled === undefined || a.twgRelistEveryHours === undefined) return hourly(f, reading);
    // ADR-0034: every pass reads the signal of every version; each version is also re-listed every N hours (the
    // backstop), at the measured re-list pass's extra cost per re-listed version. Never assumes zero re-lists.
    const skip = f[reading] / Math.max(1, f.signalled);
    const extra = Math.max(0, relist[reading] - skip * relist.signalled) / Math.max(1, relist.relisted ?? 1);
    return Math.round(a.proceduresPerSite * (a.reconcilerPassesPerDay * skip + (24 / a.twgRelistEveryHours) * extra));
  };
  const per = (reading: Reading): ReadingArithmetic => {
    const discoveryPerDay = Math.round(((a.proceduresPerSite * a.rediscoveriesPerProcedurePerMonth) / a.daysPerMonth) * d[reading]);
    const checksPerDay = Math.round(a.checksPerSitePerDay * c[reading]);
    const reconcilerPerDay = hourly(r, reading);
    const twgSweepPerDay = t === undefined ? undefined : twgDay(t, reading);
    const agentReadsPerDay = Math.round(a.agentReadsPerSitePerDay * g[reading]);
    const perSitePerDay = discoveryPerDay + checksPerDay + reconcilerPerDay + (twgSweepPerDay ?? 0) + agentReadsPerDay;
    const perSitePerHour = round1(perSitePerDay / 24);
    const sitesEvenSpread = Math.floor(a.budgetPerHour / (perSitePerDay / 24));
    const sitesPeakHour = Math.floor(a.budgetPerHour / ((perSitePerDay / 24) * a.peakFactor));
    return { discoveryPerDay, checksPerDay, reconcilerPerDay, ...(twgSweepPerDay === undefined ? {} : { twgSweepPerDay }), agentReadsPerDay, perSitePerDay, perSitePerHour, sitesEvenSpread, sitesPeakHour, tierNeededAt: sitesPeakHour };
  };
  return { lean: per('lean'), authors: per('authors') };
}

export interface Timings {
  readonly discovery50Ms: number | null;
  readonly discovery500Ms: number | null;
  readonly resolveToVerdictMs: number | null;
}

export const SLO = { discovery500Ms: 5 * 60_000, resolveToVerdictMs: 2 * 60_000 } as const;

export interface Report {
  readonly v: 1;
  readonly date: string;
  readonly appVersion: string;
  readonly pointsSource: 'derived' | 'header-seen';
  readonly flows: Flows;
  readonly timings: Timings;
  readonly slo: { readonly discovery500: boolean | null; readonly resolveToVerdict: boolean | null };
  readonly assumptions: Assumptions;
  readonly arithmetic: Arithmetic;
  readonly notes: readonly string[];
}

function flowPoints(r: RunTotals): FlowPoints {
  return {
    runId: r.runId,
    calls: r.calls,
    objects: r.objects,
    lean: r.points.lean,
    authors: r.points.authors,
    ...(r.cases === null ? {} : { cases: r.cases }),
    ...(r.enqueued === null ? {} : { enqueued: r.enqueued }),
    ...(r.procedures === null ? {} : { procedures: r.procedures }),
    ...(r.versions === undefined ? {} : { versions: r.versions, relisted: r.relisted ?? 0 }),
    ...(r.signalled === undefined ? {} : { signalled: r.signalled, skipped: r.skipped ?? 0 }),
    commentCalls: r.commentCalls,
    permissionCalls: r.permissionCalls,
    byEndpoint: r.byEndpoint,
  };
}

/** Builds the report, or the list of what the logs are missing for a complete run. */
export function buildReport(text: string, opts: { appVersion: string; labels?: Partial<Record<FlowName, string>>; assumptions?: Assumptions }): { report: Report } | { missing: string[] } {
  const { calls, events } = parseLog(text);
  const picked = classify(runTotals(calls, events), opts.labels);
  const missing: string[] = REQUIRED_FLOWS.filter((f) => picked[f] === undefined).map((f) => `flow ${f}`);
  const d50 = picked.discovery50?.wallMs ?? null;
  const d500 = picked.discovery500On?.wallMs ?? picked.discovery500Off?.wallMs ?? null;
  const lag = picked.conformance?.lagMs ?? null;
  if (d50 === null) missing.push('timing discovery50 (label drafted wallMs)');
  if (d500 === null) missing.push('timing discovery500 (label drafted wallMs)');
  if (opts.appVersion === '' || opts.appVersion === 'unknown') missing.push('app version (--app-version or TRODDEN_APP_VERSION)');
  if (missing.length > 0) return { missing };
  const flows: Flows = Object.fromEntries(Object.entries(picked).map(([k, r]) => [k, flowPoints(r)]));
  const assumptions = opts.assumptions ?? DEFAULT_ASSUMPTIONS;
  const notes = [
    'Points are derived (1 per call + 1 per object + 2 per user object), not observed: no header reporting the points charged per call is read (M0-03 found none).',
    'Cross-tenant figures are arithmetic from one dev site, not a multi-site measurement.',
    ...(picked.discovery500On === undefined ? ['No discovery fetched comments (suggestions on = off): M3-08 comment sampling had not landed.'] : []),
  ];
  return {
    report: {
      v: 1,
      date: (calls[0]?.ts ?? '').slice(0, 10),
      appVersion: opts.appVersion,
      pointsSource: calls.some((c) => c.pointsHeader) ? 'header-seen' : 'derived',
      flows,
      timings: { discovery50Ms: d50, discovery500Ms: d500, resolveToVerdictMs: lag },
      slo: { discovery500: d500 === null ? null : d500 <= SLO.discovery500Ms, resolveToVerdict: lag === null ? null : lag <= SLO.resolveToVerdictMs },
      assumptions,
      arithmetic: arithmetic(flows, assumptions),
      notes,
    },
  };
}

const fmt = (n: number): string => n.toLocaleString('en-US');
const secs = (ms: number | null): string => (ms === null ? 'n/a' : `${round1(ms / 1000)} s`);

function twgDayLabel(r: Report): string {
  const h = r.assumptions.twgRelistEveryHours;
  if (r.flows.twgSweep?.signalled === undefined || r.flows.twgRelist?.signalled === undefined || h === undefined) return 'Teamwork Graph sweep (hourly audience re-list)';
  return `Teamwork Graph sweep (signal hourly, re-list every ${h} h or on a change)`;
}

/** The ADR-0020 "Measured" tables; `--check` requires every line of it in the ADR, verbatim. */
export function measuredMarkdown(r: Report): string[] {
  const label: Record<FlowName, string> = {
    // The small discovery is the sample's 50 cases; a run on another small project says its own case count.
    discovery50: r.flows.discovery50?.cases === undefined || r.flows.discovery50.cases === 50 ? 'Discovery, 50 sample cases' : `Discovery, ${r.flows.discovery50.cases} cases (small project)`,
    discovery500Off: 'Discovery, 500 load cases, suggestions off',
    discovery500On: 'Discovery, 500 load cases, suggestions on',
    conformance: 'One conformance check',
    reconciler0: 'Reconciler pass, 0 missing checks',
    reconciler20: 'Reconciler pass, after 20 more items resolved',
    twgSweep: r.flows.twgSweep?.signalled === undefined ? 'Teamwork Graph sweep, same hourly run (M3-06)' : 'Teamwork Graph sweep, pass with no access change (signal only, ADR-0034)',
    twgRelist: 'Teamwork Graph sweep, pass that re-listed (access change)',
    agentRead: 'One agent read (with the permission call)',
  };
  const flows = FLOW_NAMES.flatMap((f) => {
    const p = r.flows[f];
    return p === undefined ? [] : [`| ${label[f]} | ${fmt(p.calls)} | ${fmt(p.objects)} | ${fmt(p.lean)} | ${fmt(p.authors)} |`];
  });
  const a = r.arithmetic;
  const row = (name: string, k: keyof ReadingArithmetic) => `| ${name} | ${fmt(a.lean[k] ?? 0)} | ${fmt(a.authors[k] ?? 0)} |`;
  return [
    '| Flow | Jira calls | Objects | Points, lean | Points, with authors |',
    '|---|---|---|---|---|',
    ...flows,
    '',
    '| Per site per day | lean | with authors |',
    '|---|---|---|',
    row('Discovery (re-discovery of each procedure monthly)', 'discoveryPerDay'),
    row('Conformance checks', 'checksPerDay'),
    row('Reconciler passes', 'reconcilerPerDay'),
    ...(a.lean.twgSweepPerDay === undefined ? [] : [row(twgDayLabel(r), 'twgSweepPerDay')]),
    row('Agent reads', 'agentReadsPerDay'),
    row('**Total points per site per day**', 'perSitePerDay'),
    row('Sites inside 65,000 points per hour, even spread', 'sitesEvenSpread'),
    row(`Sites inside 65,000 points per hour, ${r.assumptions.peakFactor}× peak hour`, 'sitesPeakHour'),
    row('Active sites at which the per-tenant tier is needed', 'tierNeededAt'),
    '',
    `| Timing | Measured | SLO |`,
    '|---|---|---|',
    `| Discovery wall time, ${r.flows.discovery50?.cases === undefined || r.flows.discovery50.cases === 50 ? '50' : r.flows.discovery50.cases} cases | ${secs(r.timings.discovery50Ms)} | n/a |`,
    `| Discovery wall time, 500 cases | ${secs(r.timings.discovery500Ms)} | ≤ 300 s |`,
    `| Resolve to verdict | ${secs(r.timings.resolveToVerdictMs)} | ≤ 120 s |`,
  ];
}

/** Recomputes the arithmetic from the JSON's flows and assumptions and checks the ADR carries the tables. */
export function check(json: unknown, adr: string): string[] {
  const problems: string[] = [];
  const r = json as Report;
  if (typeof json !== 'object' || json === null || r.v !== 1) return ['not a v1 points report'];
  for (const f of REQUIRED_FLOWS) if (r.flows?.[f] === undefined) problems.push(`JSON lacks flow ${f}`);
  if (r.timings?.discovery50Ms == null || r.timings?.discovery500Ms == null) problems.push('JSON lacks a discovery timing');
  if (typeof r.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) problems.push('JSON lacks the run date');
  if (typeof r.appVersion !== 'string' || r.appVersion === '' || r.appVersion === 'unknown') problems.push('JSON lacks the app version');
  if (problems.length > 0) return problems;
  const again = arithmetic(r.flows, r.assumptions);
  for (const reading of READINGS) {
    for (const [k, v] of Object.entries(again[reading])) {
      const stored = (r.arithmetic?.[reading] as unknown as Record<string, unknown> | undefined)?.[k];
      if (stored !== v) problems.push(`arithmetic.${reading}.${k}: JSON says ${String(stored)}, recomputed ${v}`);
    }
  }
  // The date must be in the section's heading: an earlier Measured section may mention a later date in its body
  // (M3-11's run ended on 2026-12-15, the date of the re-measure).
  const section = adr.split(/^## /m).find((s) => s.startsWith('Measured') && (s.split('\n')[0] ?? '').includes(r.date));
  if (section === undefined) return [...problems, `ADR has no "## Measured" section dated ${r.date}`];
  for (const line of measuredMarkdown(r)) if (line !== '' && !section.includes(line)) problems.push(`ADR Measured section lacks: ${line}`);
  return problems;
}

export interface CliArgs {
  readonly mode: 'report' | 'check' | 'markdown';
  readonly files: readonly string[];
  readonly out?: string;
  readonly appVersion?: string;
  readonly labels: Partial<Record<FlowName, string>>;
  readonly checksPerDay?: number;
}

export function parseCli(argv: readonly string[]): CliArgs | { error: string } {
  const files: string[] = [];
  const labels: Partial<Record<FlowName, string>> = {};
  let mode: CliArgs['mode'] = 'report';
  let out: string | undefined;
  let appVersion: string | undefined;
  let checksPerDay: number | undefined;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] ?? '';
    if (a === '--check') mode = 'check';
    else if (a === '--markdown') mode = 'markdown';
    else if (a === '--out') out = argv[++i];
    else if (a === '--app-version') appVersion = argv[++i];
    else if (a === '--checks-per-day') checksPerDay = Number(argv[++i]);
    else if (a === '--label') {
      const [name, id] = (argv[++i] ?? '').split('=');
      if (!FLOW_NAMES.includes(name as FlowName) || !id) return { error: `--label takes <flow>=<runId>, flow one of ${FLOW_NAMES.join(', ')}` };
      labels[name as FlowName] = id;
    } else if (a.startsWith('--')) return { error: `unknown option ${a}` };
    else files.push(a);
  }
  const need = mode === 'check' ? 2 : 1;
  if (files.length !== need) return { error: mode === 'check' ? 'usage: --check <points-load-test.json> <adr.md>' : mode === 'markdown' ? 'usage: --markdown <points-load-test.json>' : 'usage: <forge-logs.txt> --out <json> [--app-version v] [--label flow=runId]…' };
  if (checksPerDay !== undefined && (!Number.isFinite(checksPerDay) || checksPerDay < 0)) return { error: '--checks-per-day must be a number ≥ 0' };
  return { mode, files, labels, ...(out === undefined ? {} : { out }), ...(appVersion === undefined ? {} : { appVersion }), ...(checksPerDay === undefined ? {} : { checksPerDay }) };
}
