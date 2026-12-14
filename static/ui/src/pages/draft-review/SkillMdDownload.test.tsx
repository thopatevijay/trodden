// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NotFound } from '../../api';
import { t } from '../../i18n/t';
import { McpSetup } from './McpSetup';
import type { SkillMdView } from './procedureTypes';
import { SkillMdDownload } from './SkillMdDownload';

afterEach(cleanup);

async function expectAccessible(container: HTMLElement): Promise<void> {
  const result = await axe.run(container, { resultTypes: ['violations'] });
  expect(result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}
const never = <T,>() => new Promise<T>(() => undefined);
const READY: SkillMdView = { ok: true, status: 'ok', fileName: 'refund-over-policy-limit-v1.skill.md', text: '---\nname: refund-over-policy-limit\n---\n\n1. Received · 50 of 50\n', version: 1 };
const mount = (answer: () => Promise<SkillMdView | NotFound>) => {
  const skillMd = vi.fn(answer);
  return { skillMd, ...render(<SkillMdDownload api={{ skillMd }} procedureId="proc-1" version={1} />) };
};
const click = (name: string) => act(() => Promise.resolve(void fireEvent.click(screen.getByRole('button', { name }))));

describe('SkillMdDownload (M2-11)', () => {
  it('idle: one button, named with the version; nothing is fetched (or audited) until it is pressed', async () => {
    const { skillMd, container } = mount(() => Promise.resolve(READY));
    expect(screen.getByRole('button', { name: t('skill.downloadAria', { version: 1 }) }).textContent).toBe(t('skill.download'));
    expect(skillMd).not.toHaveBeenCalled();
    await expectAccessible(container);
  });

  it('loading: the button is busy and disabled', async () => {
    mount(never);
    await click(t('skill.downloadAria', { version: 1 }));
    const button = screen.getByRole('button', { name: t('skill.preparing') });
    expect([button.hasAttribute('disabled'), button.getAttribute('aria-busy')]).toEqual([true, 'true']);
  });

  it('success: saves <slug>-v<N>.skill.md through a Blob and offers the same text to copy', async () => {
    const created = vi.fn(() => 'blob:x');
    Object.assign(URL, { createObjectURL: created, revokeObjectURL: vi.fn() });
    const clicked = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const { skillMd, container } = mount(() => Promise.resolve(READY));
    await click(t('skill.downloadAria', { version: 1 }));
    expect(skillMd).toHaveBeenCalledWith('proc-1');
    expect(created).toHaveBeenCalledTimes(1);
    expect(clicked).toHaveBeenCalledTimes(1);
    expect(screen.getByText(t('skill.downloaded', { fileName: READY.fileName, version: 1 }))).toBeTruthy();
    await click(t('skill.showCopy'));
    expect(screen.getByLabelText<HTMLTextAreaElement>(t('skill.copyLabel', { version: 1 })).value).toBe(READY.status === 'ok' ? READY.text : '');
    Object.assign(navigator, { clipboard: { writeText: vi.fn(() => Promise.reject(new Error('blocked'))) } });
    await click(t('skill.copy'));
    expect(screen.getByText(t('skill.copyFailed'))).toBeTruthy();
    await expectAccessible(container);
    clicked.mockRestore();
  });

  it('error: a message with Try again, which asks again', async () => {
    const { skillMd, container } = mount(() => Promise.reject(new Error('jira')));
    await click(t('skill.downloadAria', { version: 1 }));
    expect(screen.getByRole('alert').textContent).toContain(t('skill.error.title'));
    await click(t('common.retry'));
    expect(skillMd).toHaveBeenCalledTimes(2);
    await expectAccessible(container);
  });

  it('empty (no approved version any more, or not found) and paused say so', async () => {
    mount(() => Promise.resolve({ ok: true, status: 'none' }));
    await click(t('skill.downloadAria', { version: 1 }));
    expect(screen.getByText(t('skill.none'))).toBeTruthy();
    cleanup();
    mount(() => Promise.resolve({ ok: false, error: 'not_found' }));
    await click(t('skill.downloadAria', { version: 1 }));
    expect(screen.getByText(t('skill.none'))).toBeTruthy();
    cleanup();
    mount(() => Promise.resolve({ ok: true, status: 'paused' }));
    await click(t('skill.downloadAria', { version: 1 }));
    expect(screen.getByText(t('skill.paused'))).toBeTruthy();
  });
});

describe('McpSetup (M2-11)', () => {
  const URL_ = 'https://mcp.atlassian.com/forge/00000000-0000-4000-8000-000000000000';
  it('shows the server URL to copy and the admin step (Expose tools) before the client step', async () => {
    const { container } = render(<McpSetup url={URL_} />);
    expect(screen.getByLabelText<HTMLInputElement>(t('mcp.urlLabel')).value).toBe(URL_);
    expect([...container.querySelectorAll('li')].map((li) => li.textContent)).toEqual([t('mcp.adminNote'), t('mcp.clientNote')]);
    expect(t('mcp.adminNote')).toContain("'Expose tools'");
    Object.assign(navigator, { clipboard: { writeText: vi.fn(() => Promise.resolve()) } });
    await click(t('mcp.copyUrl'));
    expect(screen.getByText(t('mcp.copied'))).toBeTruthy();
    await expectAccessible(container);
  });
  it('without a URL: says it is unavailable, still lists the steps', async () => {
    const { container } = render(<McpSetup url={null} />);
    expect(screen.getByText(t('mcp.unavailable'))).toBeTruthy();
    expect(container.querySelectorAll('li')).toHaveLength(2);
    await expectAccessible(container);
  });
});
