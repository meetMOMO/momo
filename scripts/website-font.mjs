// Makes the small files of the website's handwriting font. The whole font has 7 MB, and the pages use some hundred
// characters of it. Run it after writing new text for the website. The site's tests say when it was forgotten.
//   pnpm build-packages && node scripts/website-font.mjs
// Needs uv, which keeps the font tools to itself.
import { execFileSync } from 'node:child_process';
import { globSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const site = resolve(import.meta.dirname, '../apps/website');
const font = join(site, 'node_modules/@fontsource/lxgw-wenkai');
const whole = 'files/lxgw-wenkai-latin-700-normal.woff2';
const small = 'lxgw-wenkai.woff2';
const forNames = ['names-1.woff2', 'names-2.woff2'];

/** Every character that the website itself can show, also what is not handwritten today. */
export async function characters() {
  // The installer is a page of its own without this font.
  const files = globSync('src/**/*.{ts,tsx}', { cwd: site }).filter(file => !/^src[\\/]install[\\/]/.test(file));
  // The offer of help is written elsewhere.
  const { support } = await import('../apps/website/src/chat/lines.ts');
  const text = files.map(file => readFileSync(join(site, file), 'utf8')).join('') + support.text;
  const latin = Array.from({ length: 0x7f - 0x20 }, (_, i) => 0x20 + i);
  return [...new Set([...latin, ...Array.from(text, sign => sign.codePointAt(0))])]
    .filter(code => code >= 0x20)
    .sort((a, b) => a - b);
}

/** What most names are written with: the 3755 common characters of the standard GB 2312, and its 3008 others. */
export const levels = [
  [0xb0, 0xd7],
  [0xd8, 0xf7]
].map(([first, last]) => {
  const bytes = [];
  for (let row = first; row <= last; row++) for (let cell = 0xa1; cell <= 0xfe; cell++) bytes.push(row, cell);
  const text = new TextDecoder('gbk').decode(Uint8Array.from(bytes));
  // The standard leaves five places empty. They come out as characters for private use.
  return Array.from(text, sign => sign.codePointAt(0))
    .filter(code => code < 0xe000)
    .sort((a, b) => a - b);
});

/** As CSS writes it: U+20-7E, U+4E00. */
export function rangeOf(codes) {
  const runs = [];
  for (const code of codes)
    if (runs.at(-1)?.[1] === code - 1) runs.at(-1)[1] = code;
    else runs.push([code, code]);
  const hex = code => code.toString(16).toUpperCase();
  return runs.map(([from, to]) => `U+${hex(from)}${to > from ? `-${hex(to)}` : ''}`).join(', ');
}

const face = (file, range = '') => `@font-face {
  font-family: 'LXGW WenKai';
  font-weight: 700;
  font-display: swap;
  src: url('${file}') format('woff2');
  ${range && `unicode-range: ${range};`}
}`;

const folder = join(site, 'src/hand');
function subset(codes, file) {
  execFileSync(
    'uvx',
    [
      ...['--from', 'fonttools==4.69.1', '--with', 'brotli==1.2.1', 'pyftsubset', join(font, whole)],
      `--unicodes=${rangeOf(codes).replaceAll(' ', '')}`,
      // A character that the font does not have would load the whole of it, for nothing.
      '--no-ignore-missing-unicodes',
      // Who made it and its licence stay readable in the file.
      '--name-IDs=*',
      // These speak of characters by a number that is another one now.
      '--drop-tables+=FFTM,bsln,feat,morx,prop',
      '--flavor=woff2',
      `--output-file=${join(folder, file)}`
    ],
    { stdio: 'inherit' }
  );
  console.log(`${file}: ${statSync(join(folder, file)).size} bytes`);
}
async function style(file, rules) {
  const { format, resolveConfig } = await import('prettier');
  const css = join(folder, file);
  writeFileSync(css, await format(rules, { ...(await resolveConfig(css)), filepath: css }));
}

if (import.meta.main) {
  const own = await characters();
  mkdirSync(folder, { recursive: true });
  subset(own, small);
  await style(
    'hand.css',
    `/* Made by scripts/website-font.mjs. The last rule is looked at first: the pages' own text needs only the small file.
   The whole font comes when somebody types a name with a character that names.css does not have either. */
${face(`@fontsource/lxgw-wenkai/${whole}`)}
${face(`./${small}`, rangeOf(own))}`
  );
  // The files have their level in full, so that they stay as they are when the pages' text changes.
  levels.forEach((level, i) => subset(level, forNames[i]));
  await style(
    'names.css',
    `/* Made by scripts/website-font.mjs, for the page where somebody types a name: the characters of everyday Chinese that
   the pages' own text does not have. */
${levels.map((level, i) => face(`./${forNames[i]}`, rangeOf(level.filter(code => !own.includes(code))))).join('\n')}`
  );
  // Git keeps text with plain line ends.
  writeFileSync(join(folder, 'LICENSE'), readFileSync(join(font, 'LICENSE'), 'utf8').replaceAll('\r\n', '\n'));
}
