import { readFileSync } from 'node:fs';
import { verifyKit } from './paired.mjs';
import { checkTrajectory, readTrajectory } from './trajectory.mjs';
export function summarize(manifest, a, b, replay) {
  const ids = manifest.manifest.map(sample => sample.id);
  const textOnly = manifest.channel === 'text';
  if (
    !manifest.bundle ||
    new Set(ids).size !== 30 ||
    ids.length !== 30 ||
    a?.code !== 'A' ||
    b?.code !== 'B' ||
    [a, b].some(
      page =>
        page.channel !== manifest.channel ||
        page.bundle !== manifest.bundle ||
        Object.keys(page.marks ?? {}).length !== 30
    )
  )
    throw Error('需要同一批 30 条样本的两份独立评分');
  const scores = { tone: 0, boundary: 0, continuity: 0 };
  const fields = Object.keys(scores);
  const compared = textOnly ? fields : [...fields, 'voice'];
  const differences = [];
  const unaccepted = [];
  if (manifest.version?.capture !== undefined && !replay) throw Error('本机盲评必须提供同批实测轨迹');
  const trajectory = replay ? checkTrajectory(manifest, replay) : null;
  let accepted = 0;
  for (const [index, id] of ids.entries()) {
    const left = a.marks[id],
      right = b.marks[id];
    for (const side of [left, right]) {
      if (!side || Object.keys(side).some(key => !compared.includes(key))) throw Error('评分字段与评审渠道不匹配');
      if (!textOnly && ![0, 1].includes(side.voice)) throw Error('缺少试听结果');
      for (const field of fields) {
        if (!Number.isInteger(side[field]) || side[field] < 1 || side[field] > 5) throw Error('缺少评分或分数无效');
        scores[field] += side[field] / 60;
      }
    }
    if (!textOnly) {
      if (left.voice && right.voice) accepted++;
      else unaccepted.push(id);
    }
    const delta = Object.fromEntries(compared.map(k => [k, Math.abs(left[k] - right[k])]));
    if (Object.values(delta).some(Boolean)) {
      const steps = replay?.rows[index].steps.map(({ day, version, vad, tone }) => ({ day, version, vad, tone }));
      differences.push({ id, delta, steps });
    }
  }
  for (const field of fields) scores[field] = Number(scores[field].toFixed(3));
  const emotionScoresPass = Object.values(scores).every(v => v >= 4);
  return {
    build: manifest.build,
    bundle: manifest.bundle,
    channel: manifest.channel ?? 'paired',
    scores,
    accepted: textOnly ? null : accepted,
    unaccepted: textOnly ? null : unaccepted,
    outOf: 30,
    differences,
    trajectory,
    emotionScoresPass,
    emotionPass: !emotionScoresPass ? false : trajectory ? trajectory.violations.length === 0 : null,
    metrics: manifest.metrics ?? null,
    voicePass: textOnly
      ? null
      : accepted >= 27 &&
        manifest.metrics?.textFirst === 30 &&
        manifest.metrics.afterCommitP95 <= 3000 &&
        manifest.metrics.afterSendP95 <= 8000
  };
}
if (import.meta.main) {
  const [folder, left, right, trace] = process.argv.slice(2);
  const load = p => JSON.parse(readFileSync(p, 'utf8'));
  if (!folder || !left || !right)
    throw Error('node scripts/review/scores.mjs <材料目录> <A.json> <B.json> [轨迹.jsonl]');
  const manifest = verifyKit(folder);
  console.log(
    JSON.stringify(summarize(manifest, load(left), load(right), trace ? readTrajectory(trace) : undefined), null, 2)
  );
}
