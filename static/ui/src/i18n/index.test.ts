import { describe, expect, it } from 'vitest';
import { formatAmount, formatDateTime, formatNumber, t } from '.';

describe('t(): ICU-style plurals built from keys', () => {
  it('0, 1 and many', () => {
    expect(t('evidence.badgeLong', { n: 0, total: 0 })).toBe('0 of 0 cases');
    expect(t('evidence.badgeLong', { n: 1, total: 1 })).toBe('1 of 1 case');
    expect(t('evidence.badgeLong', { n: 9, total: 9 })).toBe('9 of 9 cases');
    expect(t('evidence.badgeLong', { n: 1200, total: 1200 })).toBe('1,200 of 1,200 cases');
  });

  it('numbers and plain arguments', () => {
    expect(t('draft.meta.found', { count: 1200 })).toBe('Found from 1,200 resolved cases');
    expect(t('home.row.findAria', { workType: 'Task' })).toBe('Find the procedure for Task');
  });
});

describe('formatNumber', () => {
  it('uses the locale’s grouping', () => {
    expect(formatNumber(1234567, { locale: 'en' })).toBe('1,234,567');
    expect(formatNumber(1234567, { locale: 'de' })).toBe('1.234.567');
  });
});

describe('formatDateTime: the viewer’s time zone', () => {
  const at = Date.UTC(2026, 11, 12, 23, 30); // 12 Dec 2026 23:30 UTC
  it('the same instant in two time zones', () => {
    expect(formatDateTime(at, { locale: 'en-GB', timeZone: 'Europe/Berlin', style: 'dateTime' })).toBe('13 Dec 2026, 00:30');
    expect(formatDateTime(at, { locale: 'en-GB', timeZone: 'Africa/Lagos', style: 'dateTime' })).toBe('13 Dec 2026, 00:30');
    expect(formatDateTime(at, { locale: 'en-GB', timeZone: 'Asia/Jakarta', style: 'dateTime' })).toBe('13 Dec 2026, 06:30');
    expect(formatDateTime(at, { locale: 'en-US', timeZone: 'America/Los_Angeles', style: 'date' })).toBe('Dec 12, 2026');
  });

  it('an unknown zone falls back to the browser’s rather than throwing', () => {
    expect(() => formatDateTime(at, { timeZone: 'Not/AZone' })).not.toThrow();
  });
});

describe('formatAmount: a plain number, currency only when set', () => {
  it('without a currency', () => {
    expect(formatAmount(500, null, { locale: 'en' })).toBe('500');
    expect(formatAmount(1500.5, undefined, { locale: 'de' })).toBe('1.500,5');
  });

  it('with a currency', () => {
    expect(formatAmount(500, 'USD', { locale: 'en-US' })).toBe('$500.00');
    expect(formatAmount(500, 'EUR', { locale: 'de-DE' })).toBe('500,00 €');
    expect(formatAmount(500, 'NGN', { locale: 'en-NG' })).toBe('₦500.00');
  });

  it('an invalid currency code still shows the number and the code', () => {
    expect(formatAmount(500, 'not-a-code', { locale: 'en' })).toBe('500 not-a-code');
  });
});
