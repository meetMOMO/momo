import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { audit } from './requirements.ts';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'momo-audit-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, 'requirements');
  mkdirSync(join(dir, 'epics'), { recursive: true });
  mkdirSync(join(dir, 'stories/chat'), { recursive: true });
  writeFileSync(join(dir, 'epics/MOMO-EPIC-001.md'), '---\nid: MOMO-EPIC-001\ntitle: 会话\n---\n');
  writeFileSync(
    join(dir, 'stories/chat/MOMO-US-001-chat.md'),
    `---
id: MOMO-US-001
title: 发送
status: Backlog
priority: High
epic: MOMO-EPIC-001
created: 2026-12-16
updated: 2026-12-16
tags: []
dependsOn: []
signoff: []
---
## 验收标准

| # | 前置条件 | 操作 | 预期结果 | 状态 | 证据 |
| --- | --- | --- | --- | --- | --- |
| 1 | 已登录 | 重连 | 恢复 | ⬜ | — |
`
  );
  return { root, index: join(dir, 'README.md'), view: join(dir, 'status-overview.md') };
}

test('检查只读，更新可重复，手工修改派生视图会失败', t => {
  const { root, view, index } = fixture(t);
  writeFileSync(index, '[清单](status-overview.md#momo-epic-001)');
  assert.match(audit(root, false).join(), /需要同步/);
  assert.equal(existsSync(view), false);
  assert.deepEqual(audit(root, true), []);
  assert.deepEqual(audit(root, false), []);
  const expected = readFileSync(view, 'utf8');
  writeFileSync(view, '过时');
  assert.match(audit(root, false).join(), /状态|status-overview/);
  assert.equal(readFileSync(view, 'utf8'), '过时');
  assert.deepEqual(audit(root, true), []);
  assert.equal(readFileSync(view, 'utf8'), expected);
});

test('识别重复标题、中文锚点和缺失文件，跳过示例代码，失败时不更新', t => {
  const { root, index, view } = fixture(t);
  writeFileSync(join(root, 'README.md'), '## 删除\n\n## 删除\n');
  writeFileSync(
    index,
    '[通过](../README.md#删除-1) `[示例](example.md)` [错锚点](../README.md#删除-2) ![缺图](missing.png)'
  );
  const errors = audit(root, true);
  assert.equal(errors.length, 2);
  assert.match(errors.join(), /标题锚点/);
  assert.match(errors.join(), /missing.png/);
  assert.equal(existsSync(view), false);
});
