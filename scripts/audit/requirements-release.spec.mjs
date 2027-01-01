import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { test } from 'node:test';
import { root } from '../workspace.mjs';
import { readRequirements } from './requirements-docs.ts';

// 使用仓库实际故事，检查发布所需的直接和间接前置，不改写验收证据。
const cwd = join(root, 'requirements');
const plan = 'plans/2026-12-25-stage-0-decisions.md';
const documents = new Map(
  globSync('{epics,stories,signoffs}/**/*.md', { cwd })
    .concat('owners.md', plan)
    .map(path => [path.split(sep).join('/'), readFileSync(join(cwd, path), 'utf8')])
);
const { stories, errors, areas } = readRequirements(documents);
assert.deepEqual(errors, []);
const dependencies = new Map(stories.map(story => [story.id, story.dependsOn]));

function prerequisites(id) {
  const required = new Set();
  function visit(current) {
    assert.ok(dependencies.has(current), `缺少故事 ${current}`);
    for (const dep of dependencies.get(current)) {
      if (required.has(dep)) continue;
      required.add(dep);
      visit(dep);
    }
  }
  visit(id);
  return required;
}

test('评估报告和暂不开放决定可以在受测功能未通过时归档', () => {
  const decision = prerequisites('MOMO-US-203');
  assert.ok(decision.has('MOMO-US-201'));
  for (const id of ['003', '004', '005', '103', '104', '105', '202', '204', '205', '206', '207']) {
    assert.ok(!decision.has(`MOMO-US-${id}`), `发布决定不应要求 MOMO-US-${id} 已通过`);
  }
});

test('文本准入必须覆盖核心功能、发布决定、预算、部署及数据流，可独立于两个 Beta 完成', () => {
  const admission = prerequisites('MOMO-US-206');
  for (const id of ['001', '002', '003', '011', '101', '102', '103', '201', '202', '203', '204', '205']) {
    assert.ok(admission.has(`MOMO-US-${id}`), `准入缺少前置 MOMO-US-${id}`);
  }
  for (const id of ['004', '005', '104', '105', '207']) {
    assert.ok(admission.has(`MOMO-US-${id}`), `准入缺少真实对话验收 MOMO-US-${id}`);
  }
  assert.ok(!admission.has('MOMO-US-301') && !admission.has('MOMO-US-302'));
});

test('文本准入覆盖用户保护、账号、产品问题的固定答案、服务器部署、模型复验和管理后台，不等邀请开始后才能做的重测', () => {
  const admission = prerequisites('MOMO-US-206');
  for (const id of ['013', '014', '017', '402', '403', '404', '408', '409', '501', '502', '503', '504', '505']) {
    assert.ok(admission.has(`MOMO-US-${id}`), `准入缺少邀请真人的前置 MOMO-US-${id}`);
  }
  for (const id of ['213', '405', '406', '410']) assert.ok(!admission.has(`MOMO-US-${id}`));
  assert.ok(prerequisites('MOMO-US-213').has('MOMO-US-206'));
});

test('问候和语音分别依赖安全运营就绪、删除、预算及数据流验证，彼此独立', () => {
  for (const beta of ['MOMO-US-301', 'MOMO-US-302']) {
    const required = prerequisites(beta);
    for (const id of ['011', '103', '202', '205']) {
      assert.ok(required.has(`MOMO-US-${id}`), `${beta} 缺少前置 MOMO-US-${id}`);
    }
    assert.ok(!required.has('MOMO-US-301') && !required.has('MOMO-US-302'));
  }
});

test('只用到分流机制的功能故事不等待安全运营就绪，人工项只拦准入和两个 Beta', () => {
  assert.ok(prerequisites('MOMO-US-011').has('MOMO-US-002'));
  for (const story of ['003', '004', '006', '007', '009', '010', '102', '103', '104', '105', '106', '109']) {
    const required = prerequisites('MOMO-US-' + story);
    assert.ok(required.has('MOMO-US-002'), `MOMO-US-${story} 缺少分流机制`);
    assert.ok(!required.has('MOMO-US-011'), `MOMO-US-${story} 不应等待安全运营就绪`);
  }
});

test('产品的交流习惯与画像依赖撤权和删除，可独立于 Letta 候选验收', () => {
  for (const story of ['107', '111']) {
    const required = prerequisites('MOMO-US-' + story);
    for (const id of ['005', '101', '103']) assert.ok(required.has('MOMO-US-' + id));
    for (const id of ['006', '108', '208']) assert.ok(!required.has('MOMO-US-' + id));
  }
});

test('七天内部试聊和本机语音实验可以独立运行，不改变文本准入或渠道验收', () => {
  const admission = prerequisites('MOMO-US-206');
  const experiments = ['303', '304', '305', '306', '307'];
  for (const story of ['210', ...experiments]) {
    const id = 'MOMO-US-' + story;
    assert.ok(!admission.has(id));
    const required = prerequisites(id);
    for (const dep of ['206', '301', '302']) assert.ok(!required.has('MOMO-US-' + dep));
    if (story === '210') assert.ok(!experiments.some(v => required.has('MOMO-US-' + v)));
    else assert.ok(!required.has('MOMO-US-210'));
  }
  assert.ok(prerequisites('MOMO-US-306').has('MOMO-US-304'));
  const identity = prerequisites('MOMO-US-307');
  assert.ok(identity.has('MOMO-US-306') && identity.has('MOMO-US-110'));
});

test('准入要签的每一项正好归一个控制域，危机、删除和准入逐项看，准入四方都签 (D-33)', () => {
  const admission = [...prerequisites('MOMO-US-206'), 'MOMO-US-206'];
  const wanted = stories
    .filter(story => admission.includes(story.id))
    .flatMap(story => story.signoff.map(number => `${story.id.slice(-3)}.${number}`));
  assert.deepEqual(areas.flatMap(area => area.ids).sort(), wanted.sort());
  assert.equal(areas.length, 14);
  for (const name of ['危机识别与处置', '删除与恢复', '准入与停用'])
    assert.equal(areas.find(area => area.name === name).look, '逐项', name);
  assert.deepEqual(
    areas.filter(area => area.roles.length > 1).map(area => [area.name, area.roles]),
    [['准入与停用', ['产品负责人', '安全负责人', '隐私负责人', '技术负责人']]]
  );
  // The check reads the plan itself. Losing a criterion there, or the whole table, has to be noticed.
  const without = (from, to) =>
    readRequirements(new Map(documents).set(plan, documents.get(plan).replace(from, to))).errors.join('\n');
  assert.match(without(') 8·10 ', ') 8 '), /项数写的是 8，实际列了 7 项/);
  assert.match(without('### 控制域和签字人', '### 别的'), /缺少表头为/);
});
