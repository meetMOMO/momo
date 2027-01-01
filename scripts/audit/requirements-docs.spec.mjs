import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readRequirements, renderViews, unfinishedCounts } from './requirements-docs.ts';

const epic = ['epics/MOMO-EPIC-001.md', '---\nid: MOMO-EPIC-001\ntitle: 文本\n---\n'];
function story(number = '001', overrides = {}, rows = '| 1 | 已登录 | 发送 | 可见 | ⬜ | — |') {
  const id = `MOMO-US-${number}`;
  const meta = {
    id,
    title: '会话恢复',
    status: 'Backlog',
    priority: 'High',
    epic: 'MOMO-EPIC-001',
    created: '2026-12-16',
    updated: '2026-12-16',
    tags: [],
    dependsOn: [],
    signoff: [],
    ...overrides
  };
  return [
    `stories/chat/${id}-test.md`,
    `---\n${JSON.stringify(meta)}\n---\n## 验收标准

| # | 前置条件 | 操作 | 预期结果 | 状态 | 证据 |
| --- | --- | --- | --- | --- | --- |
${rows}
`
  ];
}
const read = (...entries) => readRequirements(new Map([epic, ...entries]));
const errors = (...entries) => read(...entries).errors.join('\n');
const passed = '| 1 | 已登录 | 发送 | 可见 | ✅ | `pnpm test` |';

test('生成顺序稳定，忽略模板和评审材料', () => {
  const a = read(story('002'), story(), ['stories/story.template.md', ''], ['reviews/RV-1.md', '']);
  assert.deepEqual(a.errors, []);
  assert.deepEqual(renderViews(a), renderViews(read(story(), story('002'))));
  assert.match(renderViews(a).get('status-overview.md'), /Backlog 2/);
  assert.match(renderViews(a).get('capability-matrix.md'), /MOMO-US-001 AC#1/);
});

test('未完成需求按工作阶段分组，验收全部通过时只列出未完成的直接前置', () => {
  const data = read(
    story('007', { status: 'Done' }, passed),
    story('006', { status: 'Blocked', blockedBy: '等待环境' }, passed),
    story('005', { status: 'In Review', dependsOn: ['MOMO-US-001'] }),
    story('004', { status: 'In Review', dependsOn: ['MOMO-US-003', 'MOMO-US-007', 'MOMO-US-001'] }, passed),
    story('003', { status: 'In Review' }, passed + '\n| 2 | 已登录 | 发送 | 可见 | ⚠️ | 待核 |'),
    story('002', { status: 'In Progress' }),
    story('001', { dependsOn: ['MOMO-US-002'] })
  );
  assert.deepEqual(data.errors, []);
  const view = renderViews(data).get('status-overview.md');
  const summary = view.split('## 未完成需求\n')[1].split('## MOMO-EPIC-001')[0];
  assert.match(summary, /共 6 条未完成故事。/);
  assert.match(unfinishedCounts(data.stories), /⬜ 未验收 3 项 AC · ⚠️ 待复核 1 项 AC/);
  const link = id => `[${id}](stories/chat/MOMO-US-${id}-test.md)`;
  assert.deepEqual(
    summary.split('\n').filter(line => line.includes('](stories/')),
    [
      `| 待开发 | 1 | ${link('001')} |`,
      `| 开发中 | 1 | ${link('002')} |`,
      `| 待验收 | 2 | ${link('003')}、${link('005')} |`,
      `| 仅等前置 | 1 | ${link('004')}（001、003） |`,
      `| 已阻塞 | 1 | ${link('006')} |`
    ]
  );
});

test('改了故事的日期或多验收一项，状态总览不动，两份改动就不会在这里撞上', () => {
  const view = (...args) => renderViews(read(...args)).get('status-overview.md');
  const ac = mark => `| 1 | 已登录 | 发送 | 可见 | ${mark} | 待核 |`;
  const now = view(story('001', { status: 'In Review' }, ac('⬜')));
  assert.equal(view(story('001', { status: 'In Review', updated: '2026-12-20' }, ac('⚠️'))), now);
});

test('全部完成时显示零条和空分组，保留原有史诗明细', () => {
  const data = read(story('001', { status: 'Done' }, passed));
  const view = renderViews(data).get('status-overview.md');
  assert.match(view, /共 0 条未完成故事。/);
  assert.match(unfinishedCounts(data.stories), /⬜ 未验收 0 项 AC · ⚠️ 待复核 0 项 AC/);
  assert.equal(view.match(/\| 0 \| — \|/g).length, 5);
  assert.match(view, /## MOMO-EPIC-001[\s\S]*MOMO-US-001 会话恢复/);
});

test('非法 YAML、丢失元数据、重号、错名都不能静默跳过', () => {
  const [path, text] = story();
  assert.match(errors([path, '---\nid: [x\n---\n']), /test.md/);
  assert.match(errors([path, '正文']), /frontmatter/);
  assert.match(errors(story(), [path.replace('test', 'other'), text]), /编号重复/);
  assert.match(errors([path.replace('001', '003'), text]), /路径应为/);
  assert.match(errors(story('001', { status: 'Finished' })), /status/);
  assert.match(errors(story('001', { updated: '2026-02-30' })), /updated/);
  assert.match(errors(story('001', { status: 'Blocked' })), /blockedBy/);
  assert.match(errors(story('001', { status: 'Deferred' })), /blockedBy/);
  assert.match(errors(story('001', { blockedBy: '等待环境' })), /blockedBy/);
});

test('检查史诗、前置故事和间接循环', () => {
  assert.match(errors(story('001', { epic: 'MOMO-EPIC-099' })), /缺少史诗/);
  const a = story('001', { dependsOn: ['MOMO-US-002'] });
  assert.match(errors(a), /缺少前置故事/);
  assert.match(errors(a, story('002', { dependsOn: ['MOMO-US-001'] })), /循环依赖/);
});

test('验收表不允许跳号、只有表头、空证据或代码围栏伪造的表格', () => {
  assert.match(errors(story('001', {}, passed.replace('| 1', '| 2'))), /编号不连续/);
  assert.match(errors(story('001', {}, '')), /非空/);
  assert.match(errors(story('001', {}, passed.replace('`pnpm test`', '已验证'))), /缺少证据/);
  assert.match(errors(story('001', {}, passed.replace('`pnpm test`', '[缺失]()'))), /缺少证据/);
  const [path, text] = story();
  assert.match(errors([path, text.replace('## 验收', '```md\n## 验收') + '```']), /验收标准/);
});

test('Done 要求通过验收并关闭依赖，In Review 可以等待前置验收', () => {
  const done = { status: 'Done' };
  const child = { ...done, dependsOn: ['MOMO-US-001'] };
  assert.match(errors(story('001', done)), /Done 需要/);
  assert.match(errors(story(), story('002', child, passed)), /Done 需要/);
  assert.equal(errors(story('001', done, passed), story('002', child, passed)), '');
  assert.equal(errors(story(), story('002', { ...child, status: 'In Review' }, passed)), '');
  assert.match(errors(story('001', { status: 'In Review' }, passed)), /已满足 Done/);
});

const owners = [
  'owners.md',
  `## 角色

| 角色 | 谁 | 现在欠什么 |
| --- | --- | --- |
| 安全负责人 | 王小明 | 签字 |
| 隐私负责人 | Jane Doe、上官婉儿 | 签字 |
| 数据负责人 | 待填 | 签字 |
| 产品负责人 | 赵六 | 不签安全与隐私 |
`
];

test('安全与隐私 AC 须由负责人表里的安全、隐私或数据负责人签字才能标 ✅', () => {
  const signed = { status: 'Done', signoff: [1], updated: '2026-12-22' };
  const row = evidence => passed.replace('`pnpm test`', `\`pnpm test\` · ${evidence}`);
  const check = (evidence, ...docs) => errors(owners, ...docs, story('001', signed, row(evidence)));
  assert.match(errors(owners, story('001', signed, passed)), /AC#1 属安全或隐私验收/);
  for (const ok of [
    '签字：王小明，2026-12-22',
    '签字：王小明,2026-12-22',
    '签字：Jane Doe，2026-12-16',
    '签字:Ｊａｎｅ　Ｄｏｅ，2026-12-22',
    '签字：上官婉儿，2026-12-22。范围见 [复验](a.md)',
    '签字：王小明，2026-12-22 · 签字：Jane Doe，2026-12-22'
  ]) {
    assert.equal(check(ok), '', ok);
  }
  for (const bad of [
    '签字：张三，2026-12-22',
    '签字：赵六，2026-12-22',
    '签字：待填，2026-12-22',
    '签字：安全负责人，2026-12-22',
    '签字：Codex，2026-12-22',
    '签字：王小明',
    '签字：王小明，2026-13-45',
    '签字：王小明，2026-02-30',
    '签字：王小明，2026-12-221',
    '签字：王小明，2026-12-15',
    '签字：王小明，2026-12-23',
    '签字：王小明，2026-12-22（签字：待填，2026-12-22）',
    '[签字：王小明，2026-12-22](a.md)',
    '`签字：王小明，2026-12-22`',
    '![签字：王小明，2026-12-22](x.png)',
    '~~签字：王小明，2026-12-22~~'
  ]) {
    assert.match(check(bad), /具名人员签字/, bad);
  }
  assert.match(errors(story('001', signed, row('签字：王小明，2026-12-22'))), /具名人员签字/);
});

test('签字名单只取「## 角色」下第一张表，名字按渲染后的文字比对，表格缺失时报错', () => {
  const signed = { status: 'Done', signoff: [1], updated: '2026-12-22' };
  const row = name => passed.replace('`pnpm test`', `\`pnpm test\` · 签字：${name}，2026-12-22`);
  const table = (who, header = '| 角色 | 谁 | 说明 |') => `## 角色

${header}
| --- | --- | --- |
| 安全负责人 | ${who} | 签字 |
| 隐私负责人 | 待填 | 签字 |
| 数据负责人 | — | 签字 |
`;
  const doc = text => ['owners.md', text];
  for (const [who, name] of [
    ['**王小明**', '王小明'],
    ['[王小明](a.md)', '王小明'],
    ['王小明<br>李四', '李四'],
    ['王小明 / Jane Doe', 'Jane Doe']
  ]) {
    assert.equal(errors(doc(table(who)), story('001', signed, row(name))), '', who);
  }
  const later = `${table('待填')}\n## 历史\n\n| 角色 | 谁 | 说明 |\n| --- | --- | --- |\n| 数据负责人 | 王小明 | 旧 |\n`;
  assert.match(errors(doc(later), story('001', signed, row('王小明'))), /具名人员签字/);
  assert.match(errors(doc(table('待填（王小明）')), story('001', signed, row('王小明'))), /具名人员签字/);
  assert.match(errors(doc(table('王小明', '| 角色 | 谁（填写） | 说明 |'))), /缺少表头为「角色 \| 谁」的表/);
  assert.match(errors(doc('# 负责人\n')), /缺少表头/);
  assert.match(errors(doc(table('王小明').replace('| 数据负责人 | — | 签字 |\n', ''))), /「数据负责人」应正好一行/);
  assert.match(errors(doc(table('王小明') + '| 安全负责人 | 李四 | 重复 |\n')), /「安全负责人」应正好一行/);
});

test('工程预审不能标 ✅，且必须列入 signoff', () => {
  const review = text => `| 1 | 已登录 | 发送 | 可见 | ⚠️ | ${text} |`;
  assert.equal(errors(story('001', { status: 'In Review', signoff: [1] }, review('工程预审：`pnpm test`'))), '');
  assert.match(errors(story('001', { status: 'In Review' }, review('工程预审：`pnpm test`'))), /应列入 signoff/);
  for (const text of [
    '工程预审：`pnpm test`',
    '**工程预审**：`pnpm test`',
    '*工程预审* `pnpm test`',
    '[工程预审：复验](a.md) `pnpm test`',
    '`工程预审` `pnpm test`',
    '> 工程预审 `pnpm test`',
    '- 工程预审 `pnpm test`',
    '1. 工程预审 `pnpm test`',
    '⚠️ 工程预审 `pnpm test`',
    '【工程预审】`pnpm test`',
    '“工程预审” `pnpm test`',
    '&#x5de5;程预审 `pnpm test`',
    '&nbsp;工程预审 `pnpm test`',
    '\u200b工程预审 `pnpm test`',
    '工\u200b程预审 `pnpm test`',
    '工程 预审 `pnpm test`',
    '工程預審 `pnpm test`',
    '<b>工程预审</b> `pnpm test`'
  ]) {
    assert.match(errors(story('001', {}, passed.replace('`pnpm test`', text))), /工程预审，不能标 ✅/, text);
  }
  for (const text of ['[复验](a.md) 工程预审：', '注：工程预审', 'Note: 工程预审', '`x` 工程预审']) {
    assert.match(errors(story('001', { status: 'In Review' }, review(`${text}\`pnpm test\``))), /应列入 signoff/, text);
    assert.match(
      errors(story('001', {}, passed.replace('`pnpm test`', `${text}\`pnpm test\``))),
      /应列入 signoff/,
      text
    );
  }
  const later = passed.replace('`pnpm test`', '`pnpm test` · 签字：王小明，2026-12-16。此前为工程预审');
  assert.equal(errors(owners, story('001', { status: 'Done', signoff: [1] }, later)), '');
});

test('signoff 必填，编号递增、不重复且不超出验收表', () => {
  const { signoff, ...meta } = JSON.parse(story()[1].split('\n')[1]);
  assert.deepEqual(signoff, []);
  assert.match(
    errors([story()[0], story()[1].replace(/^---\n.*\n---/, `---\n${JSON.stringify(meta)}\n---`)]),
    /signoff/
  );
  assert.match(errors(story('001', { signoff: [2] })), /超出验收表/);
  const two = '| 1 | 已登录 | 发送 | 可见 | ⬜ | — |\n| 2 | 已登录 | 发送 | 可见 | ⬜ | — |';
  assert.match(errors(story('001', { signoff: [2, 1] }, two)), /递增且不重复/);
  assert.match(errors(story('001', { signoff: [1, 1] }, two)), /递增且不重复/);
  assert.match(errors(story('001', { signoff: [0] })), /signoff/);
});

test('视图统计须签字的未通过项，能力矩阵标出签字要求', () => {
  const rows =
    '| 1 | 已登录 | 发送 | 可见 | ⚠️ | 待核 |\n| 2 | 已登录 | 发送 | 可见 | ⬜ | — |\n| 3 | 已登录 | 发送 | 可见 | ⬜ | — |';
  const signedRow = passed.replace('`pnpm test`', '`pnpm test` · 签字：王小明，2026-12-16');
  const data = read(
    owners,
    story('001', { status: 'In Review', signoff: [1, 2] }, rows),
    story('002', { status: 'Done', signoff: [1] }, signedRow)
  );
  const views = renderViews(data);
  assert.match(unfinishedCounts(data.stories), /⚠️ 待复核 1 项 AC · 两者中待具名签字 2 项/);
  const matrix = views.get('capability-matrix.md');
  assert.match(matrix, /MOMO-US-001 AC#1\][^\n]*\| ⚠️（须签字） \|/);
  assert.match(matrix, /MOMO-US-001 AC#3\][^\n]*\| ⬜ \|/);
  assert.match(matrix, /MOMO-US-002 AC#1\][^\n]*\| ✅（已签字） \|/);
});

test('能力矩阵中的预期结果保留可读文字，不复制相对路径', () => {
  const data = read(story('001', { status: 'Done' }, passed.replace('可见', '[可见](../../decisions.md)')));
  const matrix = renderViews(data).get('capability-matrix.md');
  assert.match(matrix, /可见/);
  assert.doesNotMatch(matrix, /decisions.md/);
});

test('暂缓的故事单独列出，不计入未完成数量，也不能当其他故事的前置', () => {
  const parked = { status: 'Deferred', blockedBy: '先做网页文字聊天' };
  const data = read(story('001'), story('002', parked), story('003', { ...parked, dependsOn: ['MOMO-US-002'] }));
  assert.deepEqual(data.errors, []);
  const view = renderViews(data).get('status-overview.md');
  assert.match(view, /共 3 条故事 · .*Deferred 2/);
  assert.match(view, /共 1 条未完成故事。/);
  assert.match(unfinishedCounts(data.stories), /⬜ 未验收 1 项 AC/);
  assert.match(view, /另有 2 条已暂缓，不计入上面的数字：\[002\]\(.+\)、\[003\]\(.+\)/);
  assert.match(errors(story('002', parked), story('001', { dependsOn: ['MOMO-US-002'] })), /MOMO-US-002 已暂缓/);
});
