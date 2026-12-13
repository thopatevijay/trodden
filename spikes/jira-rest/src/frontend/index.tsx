// Throwaway M0-03 spike project page: one button per asUser op, results listed below.
import React, { useState } from 'react';
import ForgeReconciler, { Button, Heading, Inline, Stack, Text } from '@forge/react';
import { invoke } from '@forge/bridge';

const OPS = ['setup', 'noBrowse', 'p5granted', 'p5denied', 'p5limit', 'p6', 'p7', 'teardownNoBrowse', 'evidence', 'usersearch'];

const App = () => {
  const [busy, setBusy] = useState(false);
  const [lines, setLines] = useState<string[]>([]);
  const go = async (op: string) => {
    setBusy(true);
    try {
      type Res = { error?: string; result: unknown; statuses: number[] };
      const res = (await invoke<Res>('op', { op, label: 'm208' })) as Res; // no metadata arg, so the body is T
      setLines((l) => [...l, `${op} | ${res.error ? `ERROR ${res.error}` : 'OK'} | [${res.statuses.join(',')}] | ${JSON.stringify(res.result)}`]);
    } catch (e) {
      setLines((l) => [...l, `${op} | INVOKE ERROR ${String(e)}`]);
    }
    setBusy(false);
  };
  return (
    <Stack space="space.200">
      <Heading as="h2">Trodden spike: Jira REST (M0-03)</Heading>
      <Text>{`busy: ${busy ? 'yes' : 'no'}`}</Text>
      <Inline space="space.100">{OPS.map((o) => <Button key={o} onClick={() => go(o)} isDisabled={busy}>{o}</Button>)}</Inline>
      <Stack space="space.050">{lines.map((l, i) => <Text key={i}>{l}</Text>)}</Stack>
    </Stack>
  );
};
ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
