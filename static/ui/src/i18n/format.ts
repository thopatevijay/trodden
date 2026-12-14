/**
 * Locale formatting (ADR-0018): numbers and dates in the viewer's locale, times in the viewer's time
 * zone (the Forge context's `timezone`, else the browser's), and plain-number amounts that carry a
 * currency only when the optional currency field is set.
 */
export type DateStyle = 'date' | 'time' | 'dateTime';

export interface FormatOptions {
  /** BCP 47 locale; `undefined` uses the browser's. */
  readonly locale?: string | undefined;
}

export interface DateTimeOptions extends FormatOptions {
  /** IANA zone from the Forge context; `undefined` falls back to the browser's zone. */
  readonly timeZone?: string | undefined;
  readonly style?: DateStyle;
}

export function formatNumber(value: number, { locale }: FormatOptions = {}): string {
  return new Intl.NumberFormat(locale).format(value);
}

const STYLES: Readonly<Record<DateStyle, Intl.DateTimeFormatOptions>> = {
  date: { dateStyle: 'medium' },
  time: { timeStyle: 'short' },
  dateTime: { dateStyle: 'medium', timeStyle: 'short' },
};

export function formatDateTime(at: number | Date, { locale, timeZone, style = 'dateTime' }: DateTimeOptions = {}): string {
  const opts: Intl.DateTimeFormatOptions = { ...STYLES[style], ...(timeZone === undefined ? {} : { timeZone }) };
  try {
    return new Intl.DateTimeFormat(locale, opts).format(at);
  } catch {
    // An unknown zone from the context must not blank the screen: fall back to the browser's zone.
    return new Intl.DateTimeFormat(locale, STYLES[style]).format(at);
  }
}

/** A threshold or amount: a plain number, with a currency only when one is configured. */
export function formatAmount(value: number, currency: string | null | undefined, { locale }: FormatOptions = {}): string {
  if (currency === null || currency === undefined || currency === '') return formatNumber(value, { locale });
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(value);
  } catch {
    return `${formatNumber(value, { locale })} ${currency}`;
  }
}
