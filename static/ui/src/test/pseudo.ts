/**
 * The pseudo-locale (M3-09): generated at test time from `en.json`, never shipped. Every letter of
 * literal text gets an accent, and each message grows by 40% and is bracketed, so truncation and
 * string concatenation show up. ICU syntax (`{name}`, `{n, plural, one {…} other {…}}`, `#`) is kept.
 */
const ACCENTS: Readonly<Record<string, string>> = {
  a: 'à', b: 'ƀ', c: 'ç', d: 'ð', e: 'é', f: 'ƒ', g: 'ĝ', h: 'ĥ', i: 'î', j: 'ĵ', k: 'ķ', l: 'ļ', m: 'ɱ',
  n: 'ñ', o: 'ö', p: 'þ', q: 'ǫ', r: 'ŕ', s: 'š', t: 'ţ', u: 'û', v: 'ṽ', w: 'ŵ', x: 'ẋ', y: 'ý', z: 'ž',
  A: 'À', B: 'Ɓ', C: 'Ç', D: 'Ð', E: 'É', F: 'Ƒ', G: 'Ĝ', H: 'Ĥ', I: 'Î', J: 'Ĵ', K: 'Ķ', L: 'Ļ', M: 'Ṁ',
  N: 'Ñ', O: 'Ö', P: 'Þ', Q: 'Ǫ', R: 'Ŕ', S: 'Š', T: 'Ţ', U: 'Û', V: 'Ṽ', W: 'Ŵ', X: 'Ẋ', Y: 'Ý', Z: 'Ž',
};

/** Accents literal text only: inside an argument (`{name, plural, …}`) only the case bodies are text. */
export function pseudoMessage(message: string): string {
  const stack: ('text' | 'arg')[] = ['text'];
  let out = '';
  let letters = 0;
  for (const ch of message) {
    const top = stack[stack.length - 1];
    if (ch === '{') stack.push(top === 'text' ? 'arg' : 'text');
    else if (ch === '}') stack.pop();
    else if (top === 'text' && ACCENTS[ch] !== undefined) {
      out += ACCENTS[ch];
      letters++;
      continue;
    }
    out += ch;
  }
  return `[${out}${'~'.repeat(Math.ceil(letters * 0.4))}]`;
}

export function pseudoLocalize<T extends Record<string, string>>(catalogue: T): T {
  return Object.fromEntries(Object.entries(catalogue).map(([k, v]) => [k, pseudoMessage(v)])) as T;
}
