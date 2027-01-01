import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkWorkspace } from './check-workspace.mjs';
import { validTitle } from './commit-lint.mjs';
import { unpinnedActions } from './audit/workflow-action-pins.mjs';
import { members, readJson, root } from './workspace.mjs';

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

// The image takes only what both files name. A new dependency in one of them alone breaks every build of it.
test('服务器镜像带上接口、后台任务和后台用到的每个内部库', () => {
  const manifests = members.map(path => ({ path, ...readJson(`${path}/package.json`) }));
  const paths = new Set(['apps/admin-api', 'apps/api', 'apps/worker']);
  for (const path of paths) {
    const { dependencies } = manifests.find(member => member.path === path);
    for (const { name, path } of manifests) if (dependencies?.[name]) paths.add(path);
  }
  const [copied, allowed] = ['Dockerfile', '.dockerignore'].map(file => readFileSync(join(root, file), 'utf8'));
  for (const path of paths) {
    assert.ok(copied.includes(`COPY ${path}/package.json ${path}/\n`), `Dockerfile 缺 ${path}`);
    assert.ok(allowed.includes(`!${path}/\n`), `.dockerignore 缺 ${path}`);
  }
  assert.ok(paths.size > 8);
});

test('网页镜像带上后台里显示的值班手册，没提交的改动不会混进去', () => {
  const file = 'docs/duty-handbook.md';
  const text = path => readFileSync(join(root, path), 'utf8');
  assert.ok(text('apps/admin/src/pages/handbook.tsx').includes(`'../../../../${file}'`));
  assert.ok(text('deploy/server/web.Dockerfile').includes(`COPY ${file} docs/\n`));
  assert.ok(text('deploy/server/web.Dockerfile.dockerignore').includes(`!${file}\n`));
  assert.ok(text('scripts/server-image.mjs').includes(`'${file}'`));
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
