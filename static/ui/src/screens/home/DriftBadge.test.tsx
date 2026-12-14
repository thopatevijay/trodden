// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';
import type { Api, ListWorkTypes } from '../../api';
import { t } from '../../i18n/t';
import { ProjectPage } from '../../pages/ProjectPage';
import type { BadgeView } from '../procedure/drift/driftApi';
import { DriftBadge, type DriftCounts } from './DriftBadge';

afterEach(cleanup);

async function expectAccessible(container: HTMLElement): Promise<void> {
  const result = await axe.run(container, { resultTypes: ['violations'] });
  expect(result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}
const never = <T,>() => new Promise<T>(() => undefined);
const ready = (m: Record<string, number>): DriftCounts => ({ kind: 'ready', byIssueType: new Map(Object.entries(m)) });

describe('DriftBadge', () => {
  it('populated: "Drift: n open alerts" for a work type with open alerts', async () => {
    const { container } = render(<DriftBadge counts={ready({ '10206': 1 })} issueTypeId="10206" />);
    expect(screen.getByText(t('status.driftOpen', { count: 1 }))).toBeTruthy();
    expect(t('status.driftOpen', { count: 2 })).toBe('Drift: 2 open alerts');
    await expectAccessible(container);
  });
  it('empty, loading, or a work type with no procedure: nothing', () => {
    expect(render(<DriftBadge counts={{ kind: 'failed' }} issueTypeId="10005" hasProcedure={false} />).container.innerHTML).toBe('');
    expect(render(<DriftBadge counts={ready({})} issueTypeId="10206" />).container.innerHTML).toBe('');
    expect(render(<DriftBadge counts={{ kind: 'loading' }} issueTypeId="10206" />).container.innerHTML).toBe('');
  });
  it('error: a neutral "Drift unknown" badge (home.md, Partial)', async () => {
    const { container } = render(<DriftBadge counts={{ kind: 'failed' }} issueTypeId="10206" />);
    expect(screen.getByText(t('home.partial.drift'))).toBeTruthy();
    await expectAccessible(container);
  });
});

describe('on the project page work-type list', () => {
  const rows: ListWorkTypes = { state: 'ready', canStart: true, workTypes: [{ id: '10206', name: 'Refund over policy limit', run: { runId: 'r1', state: 'drafted' }, current: null }, { id: '10002', name: 'Task', run: { runId: 'r2', state: 'drafted' }, current: null }] };
  function api(badge: () => Promise<BadgeView>): Api {
    return { listWorkTypes: () => Promise.resolve(rows), driftBadge: badge, startDiscovery: never, status: never, draft: never, evidence: never, openIssue: () => undefined, procedure: never, preview: never, approve: never, versions: never, searchUsers: never, assignOwner: never };
  }
  it('shows the badge only on the context project\'s work types with open alerts', async () => {
    const badge: BadgeView = { ok: true, projectId: '10300', total: 3, procedures: [{ procedureId: 'p1', projectId: '10300', issueTypeId: '10206', versionN: 1, open: 1 }, { procedureId: 'p2', projectId: '10999', issueTypeId: '10002', versionN: 1, open: 2 }] };
    const { container } = render(<ProjectPage api={api(() => Promise.resolve(badge))} />);
    await act(() => Promise.resolve());
    await act(() => Promise.resolve());
    expect(screen.getAllByText(t('status.driftOpen', { count: 1 }))).toHaveLength(1);
    expect(screen.queryByText(t('status.driftOpen', { count: 2 }))).toBeNull();
    await expectAccessible(container);
  });
  it('a failed badge call shows the partial message with Try again; "Drift unknown" only on work types with a procedure', async () => {
    let fail = true;
    const badge: BadgeView = { ok: true, projectId: '10300', total: 0, procedures: [] };
    const { container } = render(<ProjectPage api={api(() => (fail ? Promise.reject(new Error('down')) : Promise.resolve(badge)))} />);
    await act(() => Promise.resolve());
    await act(() => Promise.resolve());
    expect(screen.getByText(t('home.partial.title'))).toBeTruthy();
    expect(screen.getAllByText(t('home.partial.drift'))).toHaveLength(2);
    await expectAccessible(container);
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: t('common.retry') }));
    await act(() => Promise.resolve());
    await act(() => Promise.resolve());
    expect(screen.queryByText(t('home.partial.title'))).toBeNull();
    expect(screen.queryByText(t('home.partial.drift'))).toBeNull();
    expect(screen.getAllByRole('button', { name: t('home.row.review') }).length).toBeGreaterThan(0);
  });
});
