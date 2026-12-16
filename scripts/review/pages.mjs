import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { verifyKit } from './paired.mjs';

export function template(name, data) {
  return readFileSync(join(import.meta.dirname, name), 'utf8').replace(/\/\*PACK\*\/\s*null/, () =>
    JSON.stringify(data).replaceAll('<', '\\u003c')
  );
}

// Reuse the verified samples and their original bundle. The reviewer should see
// only the ordered dialogues (no build, timing, trajectory or expected labels).
export function writeReviewPages(folder, { bundle, channel }, samples) {
  const blind = samples.map(({ id, transcript }) => ({ id, transcript }));
  for (const code of ['A', 'B']) {
    const data = { bundle, channel, code, samples: code === 'A' ? blind : blind.toReversed() };
    writeFileSync(join(folder, `${code}.html`), template('review.html', data), { flag: 'wx', mode: 0o600 });
  }
}

if (import.meta.main) {
  const [source, target, extra] = process.argv.slice(2);
  if (!source || !target || extra !== undefined)
    throw Error('node scripts/review/pages.mjs <已核对材料目录> <新分发目录>');
  const manifest = verifyKit(source);
  const { samples } = JSON.parse(readFileSync(join(source, 'samples.json'), 'utf8'));
  mkdirSync(target, { mode: 0o700 });
  if (manifest.channel !== 'text') {
    for (const { id } of manifest.manifest) copyFileSync(join(source, `${id}.wav`), join(target, `${id}.wav`));
  }
  writeReviewPages(target, manifest, samples);
  console.log(JSON.stringify({ target, bundle: manifest.bundle, channel: manifest.channel ?? 'paired' }));
}
