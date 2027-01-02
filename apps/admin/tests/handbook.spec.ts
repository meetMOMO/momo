import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import * as wording from '@meetmomo/momo-wording';
import { render } from '../handbook';
import { caseReason, channels, roles } from '../src/copy';

// MOMO-US-504: the people on duty do what the handbook says, word by word. So it names only what is there.
const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');
const handbook = read('docs/duty-handbook.md');
const html = render(handbook);
const all = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map(m => m[1]!);
// From one heading to the next of the same size.
const section = (title: string) => handbook.split(/^## /m).find(part => part.startsWith(`${title}\n`))!;
// The rows of a table, without the line under its head.
const table = (text: string) =>
  text
    .split('\n')
    .filter(line => line.startsWith('| ') && !line.startsWith('| -'))
    .map(line => line.split('|').map(cell => cell.trim()))
    .map(([, ...cells]) => cells as [string, string, string]);

// Where each name stands on its own, as a button, a page or a label.
const console_ = {
  'main.tsx': ['危机个案', '投诉和申诉', '服务状态', '区域和供应商', '账号', '邀请', '值班手册', '连不上后台。'].concat(
    ['刚才点的那一步没有做，登录以后要再点一次。', '现在登录的人太多，请稍后再试。']
  ),
  'copy.ts': ['用户的消息被判为危机', '无人接手', '已交接', '复核后不联系', '误报'].concat(
    ['联系上了', '打了，没联系上', '没有打'],
    ['看到了别人的内容', '内容泄露', '自伤或自杀', '暴力'],
    Object.values(roles)
  ),
  'pages/cases.tsx': ['原因', '认领', '看联系方式', '结束个案', '联系上紧急联系人了吗？'].concat([
    '别人已经认领了。',
    '这个账号没有填紧急联系人。',
    '用户已经删除了全部数据，紧急联系人也一起删了。'
  ]),
  'pages/complaints.tsx': ['答复', '答复并结案', '处理结果', '继续停止回复', '是误会，恢复回复'].concat([
    '截止',
    '在安全提示上点的',
    '先看，可能是内容泄露',
    '隐私与数据，先看',
    '工作人员停用了这个账号',
    '是误会，但账号仍然停用',
    '这个账号已经锁定',
    '是误会，但账号仍然锁定'
  ]),
  'pages/accounts.tsx': ['锁定', '解除锁定', '重置口令', '用过的账号', '已停用，停止回复'],
  'pages/status.tsx': ['重跑', '发给值班群的故障通知'],
  'ui.tsx': ['取不到数据，现在的情况不清楚。', '过了半年，该重新核对了']
};
test('504 · 手册里写的每个按钮和页面，后台和聊天页上都有', () => {
  const known = new Set<string>();
  for (const [file, names] of Object.entries(console_)) {
    const page = read(`apps/admin/src/${file}`);
    for (const name of names) {
      const alone = new RegExp(`(?:[>'"]|^ *)${name}(?:[<'"]|$)`, 'm');
      expect(page, `${file} ${name}`).toMatch(alone);
      known.add(name);
    }
  }
  // These are put together from two parts.
  expect(read('apps/admin/src/main.tsx')).toContain("调试开关：{me.debug ? '开' : '关'}");
  for (const state of ['开', '关']) known.add(`调试开关：${state}`);
  expect(read('apps/admin/src/pages/status.tsx')).toMatch(/>\s*停用\{channels\[channel\]\}\s*</);
  for (const name of Object.values(channels)) known.add(`停用${name}`);
  known.add(caseReason('review:self_harm').split('：')[0]!);
  // What the user sees. That the chat page uses these words is checked for MOMO-US-017.
  const account = wording.onServer(wording.accountWording)['zh-CN'];
  const access = wording.accessCopy['zh-CN'];
  const memory = wording.memoryCopy['zh-CN'];
  for (const name of [
    account.forgot.open,
    account.password.open,
    access.recover.open,
    access.code.open,
    wording.onServer(wording.protectionWording)['zh-CN'].entry,
    memory.title,
    memory.createExport,
    memory.deleteAll
  ])
    known.add(name);
  const named = all(handbook, /「([^」]+)」/g);
  expect(named.length).toBeGreaterThan(50);
  for (const name of named) expect(known, name).toContain(name);
  // A name that is no longer in the handbook leaves this list as well.
  for (const name of known) expect(named, name).toContain(name);
});

test('504 · 手册里的每条服务器命令都还在', () => {
  const script = read('deploy/server/momo.sh');
  const usage = script.slice(script.indexOf("usage='"), script.indexOf('\nsay()')).split('\n');
  const commands = all(handbook, /`\.\/momo\.sh ([^`]+)`/g);
  expect(commands.length).toBeGreaterThan(5);
  for (const command of commands) {
    const [name, word] = command.split(' ');
    expect(script, command).toMatch(new RegExp(`^  ${name}\\)`, 'm'));
    const lines = usage.filter(line => line.startsWith(`  ${name} `)).join('\n');
    if (name === 'logs') expect(read('deploy/server/compose.yaml'), command).toMatch(new RegExp(`^  ${word}:`, 'm'));
    else expect(lines, command).toMatch(new RegExp(`\\b${word ?? name}\\b`));
  }
  // Nothing in code that is not one of these.
  expect(all(handbook, /`([^`]+)`/g).filter(code => !code.startsWith('./momo.sh '))).toEqual([]);
});

test('412, 504, 505 · 群里会出现的每种通知，手册都写了是什么意思、谁处理', () => {
  const faults = read('apps/admin-api/src/faults.ts');
  const outside = read('scripts/outside-check.sh');
  const titles = [faults, read('apps/admin-api/src/notify.ts'), read('apps/admin-api/src/complaints.ts')]
    .flatMap(source => all(source, /'(Momo [^']+)'/g))
    .concat(all(outside, /"(Momo [^：]+)：/g));
  expect(new Set(titles).size).toBeGreaterThan(6);
  const told = table(section('收到通知先看哪里')).map(([title]) => title);
  for (const title of titles) expect(told.join('\n'), title).toContain(title);
  const items = new Set(all(/const items[^=]+= \{([\s\S]+?)\n\};/.exec(faults)![1]!, /name: '([^']+)'/g));
  expect(items.size).toBeGreaterThan(15);
  expect(outside).toContain('从外面连不上');
  const rows = table(section('故障通知')).slice(1);
  expect(new Set(rows.flatMap(([names]) => names.split('、')))).toEqual(new Set([...items, '从外面连不上']));
  for (const [name, , who] of rows) expect(who, name).toMatch(/^(服务器管理员|值班的人|同上)/);
  // What the person on duty does alone is never among what may wait for somebody else until the next day.
  const own = rows.filter(([, , who]) => who.startsWith('值班的人')).map(([name]) => name);
  expect(own.length).toBeGreaterThan(1);
  const now = section('故障通知')
    .split('\n')
    .find(line => line.startsWith('> - **你自己马上做'))!;
  for (const name of own) expect(now, name).toContain(name);
  // Before its time the page still opens and it can wait for the day. After that nobody can chat (MOMO-US-412).
  const [, meaning, who] = rows.find(([name]) => name === '网页的证书')!;
  expect(meaning).toContain('已经过期的，现在就打不开');
  expect(who).toContain('已经过期的马上做');
  const night = section('故障通知')
    .split('\n')
    .find(line => line.startsWith('> - **半夜也打电话给服务器管理员'))!;
  expect(night).toContain('已经过期的网页的证书');
});

test('504 · 要找的每个人都写明是谁，值班以前存好电话，没有人接时也有下一步', () => {
  const people = table(section('找谁')).slice(1);
  for (const role of Object.values(roles))
    expect(people.map(([, who]) => who).join('\n'), role).toContain(`「${role}」`);
  // There are two kinds of administrators, and they may be two people.
  const text = handbook.replace(/「管理员」/g, '');
  expect(text).not.toMatch(/(?<!后台|服务器)管理员/);
  const before = section('值班以前');
  const steps = handbook.replace(before, '').replace(section('找谁'), '');
  // Whoever is called in some step is in the phone, and whoever is in the phone is called in some step.
  for (const name of ['安全负责人', '隐私负责人', '后台管理员', '服务器管理员', '另一位值班人']) {
    expect(people.map(([name]) => name)).toContain(name);
    expect(before, name).toContain(name);
    expect(steps, name).toContain(name);
  }
  expect(section('找谁')).toMatch(/^> .*没有接电话/m);
  expect(section('没有联系上')).toMatch(/^> \*\*安全负责人也没有接：\*\*.*另一位值班人.*110/m);
});

// That it is so is shown in apps/admin-api/tests/rights.operator.ts.
test('504, 510 · 停用全部功能的代价写在按钮旁边：有危险的人得不到求助信息，也没有个案', () => {
  const stops = new Map(table(section('怀疑内容泄露')).map(([button, , what]) => [button, what]));
  expect(stops.get('「停用全部功能」')).toMatch(/有危险，也得不到求助信息，不会有个案/);
  expect(stops.get('「停用回复」')).toMatch(/有危险，照样有求助信息、个案/);
});

test('504 · 还没有人决定的都写着建议和由谁定，最后的总表一条不少', () => {
  const proposals = [...handbook.matchAll(/^> \*\*建议 (\d+) · 待(.+?)决定。\*\*/gm)].map(m => [m[1], m[2]]);
  const listed = table(section('还没有定的事'))
    .slice(1)
    .map(([number, , who]) => [number, who]);
  expect(proposals.length).toBeGreaterThan(10);
  expect(listed).toEqual(proposals);
  expect(proposals.map(([number]) => Number(number))).toEqual(proposals.map((_, index) => index + 1));
  // Every box is one of them, so nothing undecided stands there without a name.
  const quoted = handbook.split('\n').map(line => line.startsWith('>'));
  expect(quoted.filter((is, index) => is && !quoted[index - 1])).toHaveLength(proposals.length);
  // The repository is public. These three are for everybody.
  expect(new Set(all(handbook.replace('2027-01-01', ''), /(\d{3,})/g))).toEqual(new Set(['110', '120', '12356']));
});

test('504 · 后台显示的就是这份手册，里面的链接都打得开，不去外面取东西', () => {
  expect(handbook).toMatch(/^# 值班手册\n/);
  const names = new Set(all(html, / id="([^"]+)"/g));
  const links = all(html, /href="([^"]*)"/g);
  expect(links.length).toBeGreaterThan(10);
  for (const link of links) expect(names, link).toContain(link.replace(/^#/, ''));
  for (const about of all(read('apps/admin/src/pages/cases.tsx'), /about="([^"]+)"/g)) expect(names).toContain(about);
  expect(html).not.toMatch(/src=|style=|<script|https?:|\*\*|\]\(/);
  // A document that is not in the console is only named.
  expect(render('看[清单](first-invitations.md)。')).toBe('<p>看清单。</p>\n');
});
