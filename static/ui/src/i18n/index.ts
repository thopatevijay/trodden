/**
 * The UI's one i18n entry point (ADR-0010, ADR-0018). Every user-facing string is `t(key, params)`
 * from `en.json`, with ICU-style plurals (`Intl.PluralRules`); numbers, dates and amounts go through
 * the formatters. `scripts/check-i18n.mjs` (in `npm run lint`) enforces it.
 */
export { t, type MessageKey, type Vars } from './t';
export { formatAmount, formatDateTime, formatNumber, type DateStyle, type DateTimeOptions, type FormatOptions } from './format';
