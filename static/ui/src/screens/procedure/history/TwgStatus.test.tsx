// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';
import type { Api } from '../../../api';
import en from '../../../i18n/en.json';
import type { TwgView, VersionsView } from '../../../pages/draft-review/procedureTypes';
import { VersionHistory } from '../../../pages/draft-review/VersionHistory';
import { TwgChip, TwgStatus } from './TwgStatus';

afterEach(cleanup);

async function expectAccessible(container: HTMLElement): Promise<void> {
  const result = await axe.run(container, { resultTypes: ['violations'] });
  expect(result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

const STATES: [string, TwgView, string, string][] = [
  ['Published', { status: 'done' }, 'badge-success', 'link'],
  ['Publishing', { status: 'pending' }, 'badge-information', 'refresh'],
  ['Not connected', { status: 'not_connected' }, 'badge-neutral', 'link-broken'],
  ["Couldn't publish", { status: 'failed' }, 'badge-danger', 'error'],
  ['Not published: the procedure is retired', { status: 'retired' }, 'badge-neutral', 'cross-circle'],
  ['Not published: the project uses issue security, so some cases are hidden from some people', { status: 'unpublishable', reason: 'issue_security' }, 'badge-neutral', 'cross-circle'],
  ['Not published: the project is open to anyone, so it can\'t be limited to people who can browse it', { status: 'unpublishable', reason: 'anyone' }, 'badge-neutral', 'cross-circle'],
  ['Not published: some people can only see work items they reported or are assigned', { status: 'unpublishable', reason: 'role_on_issue' }, 'badge-neutral', 'cross-circle'],
  ["Not published: Teamwork Graph can't match this project's permissions exactly", { status: 'unpublishable', reason: 'unknown_holder' }, 'badge-neutral', 'cross-circle'],
  ['Not published: more than 500 people can browse the project', { status: 'unpublishable', reason: 'too_many_users' }, 'badge-neutral', 'cross-circle'],
];

describe('TwgChip: every status as icon + label + colour family', () => {
  it.each(STATES)('%s', async (label, twg, family, glyph) => {
    const { container } = render(<TwgChip twg={twg} />);
    const chip = screen.getByText(label).closest('.badge') as HTMLElement;
    expect(chip.className).toContain(family);
    // The tokens.md §4 core icon, decorative beside the visible label.
    expect(chip.querySelector(`[data-glyph="${glyph}"] [aria-hidden="true"]`)).not.toBeNull();
    await expectAccessible(container);
  });
  it('the short form (versions list) drops the reason', () => {
    render(<TwgChip twg={{ status: 'unpublishable', reason: 'anyone' }} short />);
    expect(screen.getByText(en['history.twg.notPublishedShort'])).toBeTruthy();
  });
});

describe('TwgStatus: help and Retry', () => {
  it('Not connected shows "Not connected: how to connect" with the steps, and Retry for the owner', async () => {
    const { container } = render(<TwgStatus twg={{ status: 'not_connected' }} canRetry onRetry={() => Promise.resolve({ status: 'pending' })} />);
    expect(screen.getByText(en['history.twg.howTo'])).toBeTruthy();
    expect(screen.getByText(en['history.twg.howTo.step2'])).toBeTruthy();
    expect(screen.getByRole('button', { name: en['history.twg.retry'] })).toBeTruthy();
    await expectAccessible(container);
  });

  const quiet: [string, TwgView][] = [
    ['done', { status: 'done' }],
    ['pending', { status: 'pending' }],
    ['retired', { status: 'retired' }],
  ];
  it.each(quiet)('no Retry when %s', (_s, twg) => {
    render(<TwgStatus twg={twg} canRetry onRetry={() => Promise.resolve(null)} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByText(en['history.twg.howTo'])).toBeNull();
  });

  it('no Retry for a viewer who is neither the owner nor an admin', () => {
    render(<TwgStatus twg={{ status: 'failed' }} canRetry={false} onRetry={() => Promise.resolve(null)} />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('a failed Retry shows an alert and keeps the button', async () => {
    const { container } = render(<TwgStatus twg={{ status: 'failed' }} canRetry onRetry={() => Promise.resolve(null)} />);
    fireEvent.click(screen.getByRole('button', { name: en['history.twg.retry'] }));
    expect((await screen.findByRole('alert')).textContent).toBe(en['history.twg.retryError']);
    expect(screen.getByRole('button', { name: en['history.twg.retry'] })).toBeTruthy();
    await expectAccessible(container);
  });
});

describe('on version history', () => {
  const VERSIONS: VersionsView = {
    versions: [
      { n: 2, approvedAt: Date.UTC(2026, 11, 12, 15, 4), fromCases: 56, approver: { kind: 'role', role: 'owner' }, current: true, twg: { status: 'not_connected' } },
      { n: 1, approvedAt: Date.UTC(2026, 11, 11, 9, 0), fromCases: 50, approver: { kind: 'role', role: 'admin' }, current: false, twg: null },
    ],
    canRetry: true,
    diff: null,
  };
  const api = (retried: string[]): Api =>
    ({
      versions: () => Promise.resolve(VERSIONS),
      twgRetry: (id: string) => {
        retried.push(id);
        return Promise.resolve({ ok: true, twg: { status: 'pending' } });
      },
    }) as unknown as Api;

  it('the chip sits on the current version row only; Retry calls twg.retry and both show Publishing', async () => {
    const retried: string[] = [];
    const { container } = render(<VersionHistory workType="Refund over policy limit" api={api(retried)} procedureId="proc-1" retired={false} onBack={() => undefined} timeZone="UTC" locale="en-GB" />);
    await screen.findByText(en['history.twg.label']);
    const list = container.querySelector('.history-list') as HTMLElement;
    const [v2, v1] = within(list).getAllByRole('listitem');
    expect(within(v2!).getByText(en['status.notConnected'])).toBeTruthy();
    expect(within(v1!).queryByText(en['status.notConnected'])).toBeNull();
    expect(screen.getByText(en['history.twg.label'])).toBeTruthy();
    await expectAccessible(container);
    fireEvent.click(screen.getByRole('button', { name: en['history.twg.retry'] }));
    await waitFor(() => expect(screen.getAllByText(en['history.twg.pending']).length).toBe(2));
    expect(retried).toEqual(['proc-1']);
    expect(screen.queryByRole('button', { name: en['history.twg.retry'] })).toBeNull();
  });
});
