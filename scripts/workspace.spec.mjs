import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkWorkspace } from './check-workspace.mjs';
import { validTitle } from './commit-lint.mjs';
import { unpinnedActions } from './audit/workflow-action-pins.mjs';

const member = (name, path, dependencies = {}) => ({
  path,
  manifest: { name, private: true, dependencies },
  project: {
    name,
    projectType: path.startsWith('apps/') ? 'application' : 'library',
    targets: { build: {}, typecheck: {}, test: {}, lint: {} }
  }
});

test('workspace 包边只指向存在的内部库', () => {
  const lib = member('@meetmomo/momo-lib', 'packages/lib');
  const app = member('@meetmomo/momo-web', 'apps/web', { '@meetmomo/momo-lib': 'workspace:*' });
  assert.deepEqual(checkWorkspace([app, lib]), []);
  assert.match(checkWorkspace([app]).join(), /未找到/);
  lib.manifest.dependencies[app.manifest.name] = 'workspace:*';
  app.manifest.dependencies[lib.manifest.name] = '1.0.0';
  delete app.project.targets.build;
  const errors = checkWorkspace([app, lib]).join();
  assert.match(errors, /不允许依赖/);
  assert.match(errors, /workspace:/);
  assert.match(errors, /build/);
});

test('提交标题支持中文和可选作用域', () => {
  assert.ok(validTitle('feat(memory): 支持更正'));
  assert.ok(validTitle('docs: 更新路线图'));
  assert.equal(validTitle('update'), false);
});

test('工作流和复合 action 的可变引用会被报告', () => {
  assert.deepEqual(
    unpinnedActions(`jobs:
  job:
    steps:
      - uses: actions/checkout@${'e'.repeat(40)} # pinned
      - uses: ./local
      - { uses: owner/action@v2 }
  remote:
    uses: owner/repo/.github/workflows/ci.yml@main`),
    ['owner/action@v2', 'owner/repo/.github/workflows/ci.yml@main']
  );
});
