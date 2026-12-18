import { members, readJson } from './workspace.mjs';

export function checkWorkspace(projects) {
  const errors = [];
  const packages = new Map();
  for (const { path, manifest, project } of projects) {
    const { name } = manifest;
    if (name !== project.name || !name?.startsWith('@meetmomo/momo-'))
      errors.push(`${path} 包名与 Nx 项目名应一致并使用 @meetmomo/momo- 前缀`);
    if (packages.has(name)) errors.push(`${path} 包名重复 ${name}`);
    packages.set(name, path);
    if (manifest.private !== true) errors.push(`${path} 请确认 private: true，避免误发布`);
    if (project.projectType !== (path.startsWith('apps/') ? 'application' : 'library'))
      errors.push(`${path} 项目类型与目录不符`);
    for (const target of ['build', 'typecheck', 'test', 'lint']) {
      if (!project.targets?.[target]) errors.push(`${path} 未配置 ${target} 任务`);
    }
  }
  for (const { path, manifest } of projects) {
    for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
      for (const [name, version] of Object.entries(manifest[field] ?? {})) {
        if (!name.startsWith('@meetmomo/momo-') && !version.startsWith('workspace:')) continue;
        const target = packages.get(name);
        if (!target) errors.push(`${path} 未找到内部包 ${name}`);
        else if (target === path || target.startsWith('apps/')) errors.push(`${path} 不允许依赖自身或应用 ${name}`);
        if (!version.startsWith('workspace:')) errors.push(`${path} 请通过 workspace: 引用 ${name}`);
      }
    }
  }
  return errors;
}

if (import.meta.main) {
  const errors = checkWorkspace(
    members.map(path => ({
      path,
      manifest: readJson(`${path}/package.json`),
      project: readJson(`${path}/project.json`)
    }))
  );
  if (errors.length) {
    console.error(errors.join('\n'));
    process.exitCode = 1;
  } else console.log(`已核对 ${members.length} 个工作区成员。`);
}
