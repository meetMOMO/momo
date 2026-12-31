// Walks one person through what only a real device can show, and writes a report without anything private in it.
//   node scripts/device-check.mjs display|xiaozhi|phone|watch [--new]
// What to try is in scripts/device-checks/. Every answer is saved at once, so it can be left and taken up again. --new
// puts the last round aside and starts another, for new firmware or another device.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { root } from './workspace.mjs';

const lists = join(root, 'scripts/device-checks');
export const kinds = readdirSync(lists).map(file => basename(file, '.json'));
export const checklist = kind => JSON.parse(readFileSync(join(lists, `${kind}.json`), 'utf8'));

export const results = { 1: '通过', 2: '失败', 3: '没测', 4: '测不了' };
// The report may end up in a public repository.
const secrets = [
  ['网卡地址', /[0-9a-f]{2}([:-][0-9a-f]{2}){5}/i],
  ['网络地址', /\b\d{1,3}(\.\d{1,3}){3}\b/],
  ['邮箱', /\S@\S+\.\S/],
  ['电话号码', /(?<!\d)1\d{10}(?!\d)/],
  ['设备编号或令牌', /[\w-]{20,}/],
  ['密码', /(密码|口令|password)\s*(是|为|[:：=])/i]
];
export const secretIn = text => secrets.find(([, pattern]) => pattern.test(text))?.[0];

const cell = text => text.replaceAll('|', '\\|');
export function report(list, round) {
  const answers = list.items.map(item => ({
    ...item,
    ...(round.answers[item.id] ?? { result: '没测', note: '还没轮到' })
  }));
  const count = result => answers.filter(item => item.result === result).length;
  return [
    `# ${list.title}`,
    '',
    `${round.started} 开始 · 清单 ${round.commit} · ${list.about.map(([id, label]) => `${label} ${round.about[id]}`).join(' · ')}`,
    '',
    count('通过') === answers.length
      ? '**全部通过。**'
      : `**没有全部通过。** ${Object.values(results)
          .map(result => `${result} ${count(result)}`)
          .join('，')}。`,
    '',
    '| 验收项 | 做什么 | 应该看到 | 结果 | 备注 |',
    '| --- | --- | --- | --- | --- |',
    ...answers.map(item => `| ${[item.ac, item.do, item.expect, item.result, item.note].map(cell).join(' | ')} |`),
    ''
  ].join('\n');
}

// `next` gives the next line that was typed, or undefined when there is no more. Resolves to true when all was asked.
export async function walk(list, round, { next, say, save }) {
  async function ask(question, fits) {
    for (;;) {
      say(question);
      const line = (await next())?.trim();
      if (line === undefined || line === 'q') return;
      const wrong = fits(line) ?? (secretIn(line) && `这里像是写了${secretIn(line)}。报告可能会公开，请换个说法。`);
      if (!wrong) return line;
      say(wrong);
    }
  }
  const words = line => (line ? undefined : '请写一句。');
  for (const [id, label] of list.about) {
    if (round.about[id]) continue;
    const line = await ask(`${label}：`, words);
    if (line === undefined) return false;
    round.about[id] = line;
    save();
  }
  for (const [index, item] of list.items.entries()) {
    // What was not tried last time may be possible today.
    if (round.answers[item.id] && round.answers[item.id].result !== results[3]) continue;
    say(`\n${index + 1}/${list.items.length} · ${item.ac}\n做：${item.do}\n应该：${item.expect}`);
    const key = await ask('1 通过  2 失败  3 没测  4 测不了  q 先停下：', line =>
      results[line] ? undefined : '请输入 1 到 4，或者 q。'
    );
    if (key === undefined) return false;
    const result = results[key];
    // What was measured is worth as much as that it worked.
    const note = await ask(
      result === '通过' ? (item.note ? `${item.note}：` : '备注，没有就按回车：') : '看到了什么，或者为什么没测：',
      result === '通过' && !item.note ? () => undefined : words
    );
    if (note === undefined) return false;
    round.answers[item.id] = { result, note };
    save();
  }
  return true;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [kind, ...rest] = process.argv.slice(2);
  if (!kinds.includes(kind) || rest.some(arg => arg !== '--new'))
    throw Error(`node scripts/device-check.mjs ${kinds.join('|')} [--new]`);
  const folder = join(root, '.device-checks');
  mkdirSync(folder, { recursive: true });
  const [saved, written] = ['json', 'md'].map(ending => join(folder, `${kind}.${ending}`));
  if (rest.length && existsSync(saved)) {
    const stamp = new Date().toISOString().slice(0, 19).replaceAll(':', '');
    for (const file of [saved, written].filter(existsSync)) renameSync(file, file.replace(kind, `${kind}-${stamp}`));
  }
  const list = checklist(kind);
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
  const round = existsSync(saved)
    ? JSON.parse(readFileSync(saved, 'utf8'))
    : {
        started: new Date().toISOString().slice(0, 10),
        commit: git('rev-parse', '--short', 'HEAD'),
        about: {},
        answers: {}
      };
  const save = () => {
    writeFileSync(saved, JSON.stringify(round, null, 2));
    writeFileSync(written, report(list, round));
  };
  const input = createInterface({ input: process.stdin });
  const lines = input[Symbol.asyncIterator]();
  const say = text => process.stdout.write(`${text}\n`);
  say([list.title, ...list.before.map(line => `· ${line}`), ''].join('\n'));
  const done = await walk(list, round, { next: async () => (await lines.next()).value, say, save });
  input.close();
  if (Object.keys(round.about).length) save();
  say(`\n${done ? '都问完了。' : '先停在这里，再运行一次会从下一项接着做。'}报告在 ${written}`);
}
