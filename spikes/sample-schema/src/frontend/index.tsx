// Throwaway M0-02 spike admin page: one button per step, a "run all" per run label, and a results list.
import React, { useState } from 'react';
import ForgeReconciler, { Button, Heading, Inline, Stack, Text } from '@forge/react';
import { invoke } from '@forge/bridge';

type Brief = { ok: boolean; error?: string; wallMs: number; callCount: number; statuses: number[] };
type Result = { state: object; appState: object; asUser: Brief; asApp?: Brief };

const SETUP = ['S1', 'S2', 'S3', 'S4', 'A1', 'A2', 'A3', 'A4', 'A5', 'B1', 'B2', 'R1'];
const T1 = ['T1a', 'T1b', 'T1c', 'T1d'];
const RUNS = ['run1', 'run2', 'rerun-base', 'rerun', 'final', 'run3', 'run4'];

const fmt = (b?: Brief) => (b ? `${b.ok ? 'OK' : 'FAIL'} [${b.statuses.join(',')}] ${b.callCount} calls ${b.wallMs} ms${b.error ? ` (${b.error})` : ''}` : '-');

const App = () => {
  const [run, setRun] = useState('run1');
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<object>({});
  const [appState, setAppState] = useState<object>({});
  const [lines, setLines] = useState<string[]>([]);

  const go = async (steps: string[]) => {
    setBusy(true);
    let s = state;
    let a = appState;
    for (const step of steps) {
      try {
        const res = (await invoke<Result>('step', { step, run, state: s, appState: a })) as Result; // no metadata arg, so the body is T
        s = res.state; a = res.appState;
        setLines((l) => [...l, `${run} ${step} | asUser ${fmt(res.asUser)} | asApp ${fmt(res.asApp)}`]);
      } catch (e) {
        setLines((l) => [...l, `${run} ${step} | INVOKE ERROR ${String(e)}`]);
      }
    }
    setState(s); setAppState(a);
    setLines((l) => [...l, `${run} DONE ${steps.join(' ')}`]);
    setBusy(false);
  };

  return (
    <Stack space="space.200">
      <Heading as="h2">Trodden spike: sample schema (M0-02)</Heading>
      <Text>{`Run label: ${run} · busy: ${busy ? 'yes' : 'no'}`}</Text>
      <Inline space="space.100">{RUNS.map((r) => <Button key={r} onClick={() => setRun(r)} isDisabled={busy}>{`Label ${r}`}</Button>)}</Inline>
      <Inline space="space.100">
        <Button appearance="primary" onClick={() => go(SETUP)} isDisabled={busy}>Run all S1-R1</Button>
        <Button appearance="warning" onClick={() => go(T1)} isDisabled={busy}>Run T1 teardown</Button>
        <Button onClick={() => go(['V'])} isDisabled={busy}>Run T1 verify</Button>
        <Button onClick={() => { setState({}); setAppState({}); }} isDisabled={busy}>Reset state</Button>
      </Inline>
      <Inline space="space.100">{SETUP.map((s) => <Button key={s} onClick={() => go([s])} isDisabled={busy}>{s}</Button>)}</Inline>
      <Text>{`State: ${JSON.stringify(state)}`}</Text>
      <Stack space="space.050">{lines.map((l, i) => <Text key={i}>{l}</Text>)}</Stack>
    </Stack>
  );
};

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
