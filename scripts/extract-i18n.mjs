/**
 * Extracts the `DICT` literal from `web/index.html` and writes it as TypeScript
 * modules under `front/src/i18n/`.
 *
 * One-shot: run once with `node scripts/extract-i18n.mjs`. The output is
 * committed and the source of truth from then on; this script exists so the
 * port is reproducible and reviewable, not because it runs in CI.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const root = join(import.meta.dirname, '..');
const source = readFileSync(join(root, 'web/index.html'), 'utf8');

const start = source.indexOf('const DICT = {');
if (start < 0) throw new Error('no `const DICT = {` in web/index.html');
const end = source.indexOf('\n};', start);
if (end < 0) throw new Error('no closing brace for DICT');
const literal = source.slice(source.indexOf('{', start), end + 2);

// The literal is plain JavaScript object syntax with unquoted language keys
// (`pt: {`), so `JSON.parse` needs one transformation: quote those keys. The
// values are already JSON-compatible strings, which is why this is a two-line
// substitution and not a parser.
const asJson = literal.replace(/^(\s*)([a-z]+):\s*\{/gm, '$1"$2": {').replace(/,(\s*[}\]])/g, '$1');
const DICT = JSON.parse(asJson);

const langs = Object.keys(DICT);
const keys = Object.keys(DICT[langs[0]]);
for (const lang of langs) {
  const own = Object.keys(DICT[lang]);
  const missing = keys.filter((key) => !(key in DICT[lang]));
  const extra = own.filter((key) => !keys.includes(key));
  if (missing.length) throw new Error(`${lang} is missing: ${missing.join(', ')}`);
  if (extra.length) throw new Error(`${lang} has unexpected: ${extra.join(', ')}`);
}

const banner = `// Generated from web/index.html by scripts/extract-i18n.mjs. Edit here from now on.
// biome-ignore-all lint: one key per line keeps a diff readable and a missing key obvious.
`;

const outDir = join(root, 'front/src/i18n');
mkdirSync(outDir, { recursive: true });

const body = (lang) =>
  keys.map((key) => `  ${JSON.stringify(key)}: ${JSON.stringify(DICT[lang][key])},`).join('\n');

for (const lang of langs) {
  writeFileSync(
    join(outDir, `${lang}.ts`),
    `${banner}\nexport const ${lang} = {\n${body(lang)}} as const;\n`,
  );
}

// `Dict` comes from pt: every other language must satisfy it, so a missing key is
// a type error and not a runtime fallback.
writeFileSync(
  join(outDir, 'types.ts'),
  `${banner}
import { pt } from './pt';

export type Dict = { -readonly [K in keyof typeof pt]: string };
export type Lang = ${langs.map((lang) => JSON.stringify(lang)).join(' | ')};
export const LANGS: readonly Lang[] = [${langs.map((lang) => JSON.stringify(lang)).join(', ')}];
`,
);

writeFileSync(
  join(outDir, 'index.ts'),
  `${banner}
import { en } from './en';
import { pt } from './pt';
import { zh } from './zh';
import type { Dict, Lang } from './types';

export type { Dict, Lang };
export { LANGS } from './types';

// \`pt\` and not \`en\`: a key missing from a translation falls back to the original
// language of the panel, which is what the single-file version did.
export const DICT: Record<Lang, Dict> = { pt, en, zh };
export const FALLBACK: Lang = 'pt';
`,
);

// Report what the port looks like, so the PR body can quote a number.
const dir = dirname(join(outDir, 'pt.ts'));
for (const lang of langs) {
  const bytes = readFileSync(join(dir, `${lang}.ts`), 'utf8').length;
  console.log(`${lang}: ${keys.length} keys, ${bytes} bytes`);
}
console.log(`langs: ${langs.join(', ')}`);
