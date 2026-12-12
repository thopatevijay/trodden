// Throwaway M0-04 spike admin page: runs L9 (the L1 call) inside a resolver, timed.
import React, { useState } from 'react';
import ForgeReconciler, { Button, Heading, Stack, Text } from '@forge/react';
import { invoke } from '@forge/bridge';

const App = () => {
  const [out, setOut] = useState('not run');
  const run = async () => {
    setOut('running…');
    const t = Date.now();
    try {
      type Res = { ms?: number; error?: string };
      const r = (await invoke<Res>('L9')) as Res; // no metadata arg, so the body is T
      setOut(`resolver returned after ${Date.now() - t} ms (chat ${r.ms} ms)${r.error ? ` error: ${r.error}` : ''}`);
    } catch (e) {
      setOut(`invoke failed after ${Date.now() - t} ms: ${String(e)}`);
    }
  };
  return (
    <Stack space="space.200">
      <Heading as="h2">Trodden spike: Forge LLM (M0-04)</Heading>
      <Button appearance="primary" onClick={run}>Run L9 in a resolver</Button>
      <Button onClick={async () => setOut(JSON.stringify(await invoke('push', { probe: 'L0' })))}>Push L0 from a resolver</Button>
      <Text>{out}</Text>
    </Stack>
  );
};
ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
