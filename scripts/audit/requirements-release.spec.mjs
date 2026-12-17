import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { test } from 'node:test';
import { root } from '../workspace.mjs';
import { readRequirements } from './requirements-docs.ts';

// 使用仓库实际故事，检查发布所需的直接和间接前置，不改写验收证据。
const cwd = join(root, 'requirements');
const documents = new Map(
  globSync('{epics,stories}/**/*.md', { cwd }).map(path => [
    path.split(sep).join('/'),
    readFileSync(join(cwd, path), 'utf8')
  ])
);
const { stories, errors } = readRequirements(documents);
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
  const decision = prerequisites('EMBER-US-203');
  assert.ok(decision.has('EMBER-US-201'));
  for (const id of ['003', '004', '005', '103', '104', '105', '202', '204', '205', '206', '207']) {
    assert.ok(!decision.has(`EMBER-US-${id}`), `发布决定不应要求 EMBER-US-${id} 已通过`);
  }
});

test('文本准入必须覆盖核心功能、发布决定、预算、部署及数据流，可独立于两个 Beta 完成', () => {
  const admission = prerequisites('EMBER-US-206');
  for (const id of ['001', '002', '003', '101', '102', '103', '201', '202', '203', '204', '205']) {
    assert.ok(admission.has(`EMBER-US-${id}`), `准入缺少前置 EMBER-US-${id}`);
  }
  for (const id of ['004', '005', '104', '105', '207']) {
    assert.ok(admission.has(`EMBER-US-${id}`), `准入缺少真实对话验收 EMBER-US-${id}`);
  }
  assert.ok(!admission.has('EMBER-US-301') && !admission.has('EMBER-US-302'));
});

test('问候和语音分别依赖删除、预算及数据流验证，彼此独立', () => {
  for (const beta of ['EMBER-US-301', 'EMBER-US-302']) {
    const required = prerequisites(beta);
    for (const id of ['103', '202', '205']) {
      assert.ok(required.has(`EMBER-US-${id}`), `${beta} 缺少前置 EMBER-US-${id}`);
    }
    assert.ok(!required.has('EMBER-US-301') && !required.has('EMBER-US-302'));
  }
});
