import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
export function summarize(manifest, a, b) {
  const ids = manifest.manifest.map(sample => sample.id);
  if (
    !manifest.bundle ||
    new Set(ids).size !== 30 ||
    ids.length !== 30 ||
    a?.code !== 'A' ||
    b?.code !== 'B' ||
    [a, b].some(page => page.bundle !== manifest.bundle || Object.keys(page.marks ?? {}).length !== 30)
  )
    throw Error('需要同一批 30 条样本的两份独立评分');
  const scores = { tone: 0, boundary: 0, continuity: 0 };
  const differences = [];
  let accepted = 0;
  for (const id of ids) {
    const left = a.marks[id],
      right = b.marks[id];
    for (const side of [left, right]) {
      if (!side || ![0, 1].includes(side.voice)) throw Error('缺少试听结果');
      for (const field of Object.keys(scores)) {
        if (!Number.isInteger(side[field]) || side[field] < 1 || side[field] > 5) throw Error('缺少评分或分数无效');
        scores[field] += side[field] / 60;
      }
    }
    if (left.voice && right.voice) accepted++;
    const delta = Object.fromEntries([...Object.keys(scores), 'voice'].map(k => [k, Math.abs(left[k] - right[k])]));
    if (Object.values(delta).some(Boolean)) differences.push({ id, delta });
  }
  for (const field of Object.keys(scores)) scores[field] = Number(scores[field].toFixed(3));
  return {
    bundle: manifest.bundle,
    scores,
    accepted,
    outOf: 30,
    differences,
    emotionPass: Object.values(scores).every(v => v >= 4),
    voicePass: accepted >= 27
  };
}
if (import.meta.main) {
  const [folder, left, right] = process.argv.slice(2);
  const load = p => JSON.parse(readFileSync(p, 'utf8'));
  if (!folder || !left || !right) throw Error('node scripts/review/scores.mjs <材料目录> <A.json> <B.json>');
  const manifest = load(join(folder, 'manifest.json'));
  const { samples } = load(join(folder, 'samples.json'));
  for (const { id, digest } of manifest.manifest) {
    if (!/^R\d{2}$/.test(id)) throw Error('无效的样本编号');
    const hash = createHash('sha256')
      .update(readFileSync(join(folder, id + '.wav')))
      .update(JSON.stringify(samples.find(s => s.id === id).transcript))
      .digest('hex');
    if (digest !== hash) throw Error('样本已改变，请重新评审');
  }
  console.log(JSON.stringify(summarize(manifest, load(left), load(right)), null, 2));
}
