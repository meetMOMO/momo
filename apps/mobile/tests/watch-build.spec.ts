import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { IOSConfig } from 'expo/config-plugins';
import { afterEach, expect, test, vi } from 'vitest';
import { embedWatch, watchSettings } from '../plugins/watch.ts';

// MOMO-US-609: the watch app inside the iPhone app, on the project Expo really starts from. Whether Xcode builds it is
// shown by .github/workflows/mobile.yml.
const watch = readFileSync(new URL('../../watch/MomoWatch.xcodeproj/project.pbxproj', import.meta.url), 'utf8');
const path = '../../watch/MomoWatch.xcodeproj';
const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true });
  vi.unstubAllEnvs();
  vi.resetModules();
});
function template() {
  const folder = mkdtempSync(join(tmpdir(), 'momo-watch-'));
  folders.push(folder);
  const archive = join(createRequire(import.meta.url).resolve('expo/package.json'), '../template.tgz');
  execFileSync('tar', ['-xzf', archive, '-C', folder, '--strip-components=1', 'package/ios']);
  return folder;
}
const without = (section: object) => Object.entries(section).filter(([key]) => !key.endsWith('_comment'));

test('609.1 · 手表 App 先编译，再放进 iPhone App 的 Watch 里；iPhone App 仍是第一个目标，重复生成也只放一次', () => {
  const folder = template();
  const project = IOSConfig.XcodeUtils.getPbxproj(folder);
  embedWatch(project, path, watch);
  embedWatch(project, path, watch);
  writeFileSync(project.filepath, project.writeSync());
  // As Xcode will read it, not as it was put together.
  const { hash } = IOSConfig.XcodeUtils.getPbxproj(folder);
  const { objects } = hash.project;
  const [[, target], ...others] = without(objects.PBXNativeTarget) as [string, any][];
  expect([target.productType, others]).toEqual(['"com.apple.product-type.application"', []]);
  const names = target.buildPhases.map(({ comment }: { comment: string }) => comment);
  expect(names.filter((name: string) => name === 'Embed Watch Content')).toHaveLength(1);
  expect(names.indexOf('Embed Watch Content')).toBeLessThan(names.indexOf('Bundle React Native code and images'));

  const [[, phase]] = without(objects.PBXCopyFilesBuildPhase) as [string, any][];
  expect([phase.dstPath, phase.dstSubfolderSpec]).toEqual(['"$(CONTENTS_FOLDER_PATH)/Watch"', 16]);
  const app = objects.PBXReferenceProxy[objects.PBXBuildFile[phase.files[0].value].fileRef];
  const product = objects.PBXContainerItemProxy[app.remoteRef];
  const first = objects.PBXContainerItemProxy[objects.PBXTargetDependency[target.dependencies[0].value].targetProxy];
  // Both point at what is there in the watch's own project.
  expect(watch).toMatch(
    new RegExp(`${product.remoteGlobalIDString} /\\* ${app.path} \\*/ = \\{isa = PBXFileReference`)
  );
  expect(watch).toMatch(new RegExp(`${first.remoteGlobalIDString} /\\* MomoWatch \\*/ = \\{\\s*isa = PBXNativeTarget`));
  const [{ ProjectRef }] = (Object.values(objects.PBXProject)[0] as any).projectReferences;
  expect(objects.PBXFileReference[ProjectRef].path).toBe(`"${path}"`);
  expect([product.containerPortal, first.containerPortal]).toEqual([ProjectRef, ProjectRef]);
});

test('609.1 · 手表的脚本不把编译环境写进记录，否则 expo run:ios 会到手表那边去找 iPhone App', () => {
  const scripts = watch.match(/isa = PBXShellScriptBuildPhase;/g);
  expect(watch.match(/showEnvVarsInLog = 0;/g)).toEqual(scripts!.map(() => 'showEnvVarsInLog = 0;'));
});

test('609.1 · 手表的工程改了名字时，生成就停下，不会做出没有手表的 App', () => {
  const project = IOSConfig.XcodeUtils.getPbxproj(template());
  expect(() => embedWatch(project, path, watch.replaceAll('MomoWatch', 'Other'))).toThrow('MomoWatch');
});

const build = async (env: Record<string, string>) => {
  vi.resetModules();
  for (const name of ['MOMO_APP_RELEASE', 'MOMO_APP_SERVER', 'MOMO_APP_BUILD', 'MOMO_APP_WATCH', 'MOMO_APP_TEAM'])
    vi.stubEnv(name, env[name]);
  return (await import('../app.config')).default;
};
test('609.8 · 两边的服务器、编号、版本和构建号来自同一处；地址里的 // 不会被当成注释', async () => {
  const handedOut = { MOMO_APP_RELEASE: '1', MOMO_APP_SERVER: 'https://momo.example.com', MOMO_APP_BUILD: '7' };
  const config = await build(handedOut);
  expect(watchSettings(config).split('\n')).toEqual([
    'MOMO_APP_ID = com.meetmomo.momo',
    'MOMO_APP_SERVER = https:/$()/momo.example.com',
    'MOMO_APP_RELEASE = 1',
    `MARKETING_VERSION = ${config.version}`,
    'CURRENT_PROJECT_VERSION = 7',
    ''
  ]);
  expect(watchSettings(await build({ ...handedOut, MOMO_APP_TEAM: 'ABCDE12345' }))).toContain(
    'DEVELOPMENT_TEAM = ABCDE12345\n'
  );
  expect(watchSettings(await build({}))).toContain('MOMO_APP_RELEASE = 0\n');
});

test('609.8 · 默认带手表 App；MOMO_APP_WATCH=0 时不带，手机上也不提手表', async () => {
  const mods = (config: any) => Object.keys(config.mods?.ios ?? {});
  const [usual, bare] = [await build({}), await build({ MOMO_APP_WATCH: '0' })];
  expect([usual.extra!.watch, mods(usual).includes('xcodeproj')]).toEqual([true, true]);
  expect([bare.extra!.watch, mods(bare).includes('xcodeproj')]).toEqual([false, false]);
});
