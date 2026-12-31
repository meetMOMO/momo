import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import app from '../app.config';
import pack from '../package.json';
import { watchWording, written } from '../../watch/wording.mjs';

// The watch app (MOMO-US-606) is written in Swift and cannot import what it shares with the phone. This says when the
// two have drifted apart.
test('606 · 手表的文案和网页、手机一致。不一致时运行 node apps/watch/wording.mjs', () => {
  expect(written()).toBe(watchWording());
});

test('606 · 手表和手机是同一个版本号，服务器按手机的最低版本一起停用；手表属于手机上的这个 App', () => {
  const settings = readFileSync(new URL('../../watch/Config/Shared.xcconfig', import.meta.url), 'utf8');
  const read = (name: string) => new RegExp(`^${name} = (.+)$`, 'm').exec(settings)?.[1];
  expect([read('MARKETING_VERSION'), read('MOMO_APP_ID')]).toEqual([pack.version, app.ios!.bundleIdentifier]);
  // One written into the project would win over what the phone app's build says.
  const project = readFileSync(new URL('../../watch/MomoWatch.xcodeproj/project.pbxproj', import.meta.url), 'utf8');
  expect(project).not.toMatch(/MARKETING_VERSION|CURRENT_PROJECT_VERSION|MOMO_APP_SERVER = /);
});
