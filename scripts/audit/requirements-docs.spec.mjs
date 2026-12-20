import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readRequirements, renderViews } from './requirements-docs.ts';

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
  assert.match(summary, /共 6 条未完成故事 · ⬜ 未验收 3 项 AC · ⚠️ 待复核 1 项 AC/);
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

test('全部完成时显示零条和空分组，保留原有史诗明细', () => {
  const view = renderViews(read(story('001', { status: 'Done' }, passed))).get('status-overview.md');
  assert.match(view, /共 0 条未完成故事 · ⬜ 未验收 0 项 AC · ⚠️ 待复核 0 项 AC/);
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

test('能力矩阵中的预期结果保留可读文字，不复制相对路径', () => {
  const data = read(story('001', { status: 'Done' }, passed.replace('可见', '[可见](../../decisions.md)')));
  const matrix = renderViews(data).get('capability-matrix.md');
  assert.match(matrix, /可见/);
  assert.doesNotMatch(matrix, /decisions.md/);
});
