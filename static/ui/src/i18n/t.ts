import en from './en.json';

/**
 * Every user-facing string comes from `en.json` (keys from docs/design/copy.md). A small ICU subset:
 * `{name}`, `{name, number}` and `{name, plural, one {…} other {…}}` with `#`.
 */
export type MessageKey = keyof typeof en;
export type Vars = Readonly<Record<string, string | number>>;

const nf = new Intl.NumberFormat('en');
const plural = new Intl.PluralRules('en');

function fmtNumber(v: string | number | undefined): string {
  return typeof v === 'number' ? nf.format(v) : String(v ?? '');
}

/** Finds the matching close brace of the `{` at `start`. */
function closeOf(s: string, start: number): number {
  let depth = 0;
  for (let i = start; i < s.length; i++) {
    if (s[i] === '{') depth++;
    if (s[i] === '}' && --depth === 0) return i;
  }
  return s.length;
}

function format(message: string, vars: Vars): string {
  let out = '';
  let i = 0;
  while (i < message.length) {
    const open = message.indexOf('{', i);
    if (open < 0) return out + message.slice(i);
    out += message.slice(i, open);
    const close = closeOf(message, open);
    const inner = message.slice(open + 1, close);
    const [name = '', kind = '', ...rest] = inner.split(',').map((p) => p.trim());
    const value = vars[name];
    if (kind === 'plural') {
      const body = inner.slice(inner.indexOf('plural') + 'plural'.length + 1);
      const cases = new Map<string, string>();
      for (const m of body.matchAll(/(\w+)\s*\{/g)) {
        const at = (m.index ?? 0) + m[0].length - 1;
        cases.set(m[1] ?? '', body.slice(at + 1, closeOf(body, at)));
      }
      const n = typeof value === 'number' ? value : Number(value);
      const chosen = cases.get(plural.select(n)) ?? cases.get('other') ?? '';
      out += format(chosen.split('#').join(fmtNumber(n)), vars);
    } else if (kind === 'number') {
      out += fmtNumber(value);
    } else {
      void rest;
      out += value === undefined ? `{${name}}` : String(value);
    }
    i = close + 1;
  }
  return out;
}

export function t(key: MessageKey, vars: Vars = {}): string {
  return format(en[key], vars);
}
