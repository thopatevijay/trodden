// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';
import { t } from '../../i18n/t';
import { DriftLine } from './DriftLine';
import { APPROVED } from './fixtures';
import { IssuePanel } from './index';

afterEach(cleanup);

describe('DriftLine ("Drift open on vN", M3-04)', () => {
  it('shows while the current version has an open alert, beside the status badge', async () => {
    const { container } = render(<IssuePanel api={{ get: () => Promise.resolve({ ...APPROVED, driftOpen: 1 }) }} />);
    await act(() => Promise.resolve());
    expect(screen.getByText(t('issuePanel.driftOpen', { version: 1 }))).toBeTruthy();
    expect(screen.getByText('Drift open on v1')).toBeTruthy();
    const result = await axe.run(container, { resultTypes: ['violations'] });
    expect(result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
  });
  it('shows nothing with no open alert or no current version', () => {
    expect(render(<DriftLine view={{ versionN: 1, driftOpen: 0 }} />).container.innerHTML).toBe('');
    expect(render(<DriftLine view={{ versionN: null, driftOpen: 2 }} />).container.innerHTML).toBe('');
  });
  it('loading and error states of the panel carry no drift line', async () => {
    render(<IssuePanel api={{ get: () => new Promise(() => undefined) }} />);
    expect(screen.queryByText(/Drift open/)).toBeNull();
    cleanup();
    render(<IssuePanel api={{ get: () => Promise.reject(new Error('down')) }} />);
    await act(() => Promise.resolve());
    expect(screen.queryByText(/Drift open/)).toBeNull();
  });
});
