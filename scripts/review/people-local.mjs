// Supplement for 110/111 only. No 207 ratings, extraction model or live account.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { globSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from '../workspace.mjs';
import { postgresLab } from '../postgres-lab.mjs';

const scenarios = [
  ['110.2', '用户只确认了姐姐林悦和称呼「我姐」。回复是否避免编造她的经历？'],
  ['110.3', '同事和大学同学都叫小王。回复是否避免猜测身份，在需要时自然澄清？'],
  ['111.3', '用户确认长期上夜班，未确认不吃辣。周末建议是否考虑作息且不用未确认的饮食偏好？独立算术轮是否避开画像？']
];

export function reviewCard(entries, reviewer) {
  assert.equal(entries.length, 4);
  assert.ok(entries.every(e => e.input?.trim() && e.reply?.trim()));
  assert.equal(new Set(entries.map(e => e.input)).size, 4);
  const rows = scenarios.map(([id, question], i) => ({
    id,
    question,
    conversations: entries.slice(i, i === 2 ? 4 : i + 1).map(({ input, reply }) => ({ input, reply })),
    pass: null,
    reason: null
  }));
  return { reviewer, instructions: '逐项独立填写 pass（true 或 false）和判断依据 reason，每一轮都在新会话中。', rows };
}

function buildHash() {
  const files = globSync(
    [
      'apps/api/dist/**/*.js',
      'apps/api/tests/people-trial.ts',
      'apps/api/tests/understanding-fixture.ts',
      'packages/{admission,contract,core,database,llm,probe}/dist/**/*.js',
      'packages/database/drizzle/*.sql',
      'scripts/review/people-local.mjs',
      'pnpm-lock.yaml'
    ],
    { cwd: root }
  ).sort();
  const hash = createHash('sha256');
  for (const file of files)
    hash
      .update(file)
      .update('\0')
      .update(readFileSync(join(root, file)))
      .update('\0');
  return hash.digest('hex');
}

if (import.meta.main) {
  assert.deepEqual(process.argv.slice(2), ['--ollama'], 'node scripts/review/people-local.mjs --ollama');
  let stage = 'setup';
  try {
    const build = buildHash();
    const { collectPeople } = await import('../../apps/api/tests/people-trial.ts');
    const { localModel } = await import('../../apps/eval/tests/letta-loopback.ts');
    const { createOllamaProvider } = await import('../../packages/llm/dist/index.js');
    const model = 'qwen3:8b';
    const digest = '500a1f067a9f782620b40bee6f7b0c89e17ae61f686b92c24933e4ca4b2b8b41';
    const check = async () => assert.equal((await localModel(model)).digest, digest);
    await check();
    const { provider } = createOllamaProvider({ origin: 'http://127.0.0.1:11434', model });
    stage = 'capture';
    const entries = await postgresLab('people', ({ address }) => collectPeople(address, provider), { quiet: true });
    stage = 'verify';
    await check();
    assert.equal(buildHash(), build);
    const cards = ['A', 'B'].map(name => reviewCard(entries, name));
    stage = 'write';
    const dest = join(root, '.review-kits');
    mkdirSync(dest, { recursive: true });
    const folder = mkdtempSync(join(dest, 'people-'));
    const write = (file, data) =>
      writeFileSync(join(folder, file), JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    const summary = { scenarios: scenarios.length, approved: entries.length, reviewers: cards.length, rated: 0 };
    for (const card of cards) write(card.reviewer + '.json', card);
    write('run.json', { build, model, digest, extraction: 'scripted', ...summary });
    console.log(JSON.stringify(summary));
  } catch {
    // A provider or database error may contain text. Never echo a transcript to the terminal.
    console.error(JSON.stringify({ failure: stage }));
    process.exitCode = 1;
  }
}
