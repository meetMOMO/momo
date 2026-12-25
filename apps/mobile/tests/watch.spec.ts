import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import pack from '../package.json';
import { watchWording, written } from '../../watch/wording.mjs';

// The watch app (MOMO-US-606) is written in Swift and cannot import what it shares with the phone. This says when the
// two have drifted apart.
test('606 · 手表的文案和网页、手机一致。不一致时运行 node apps/watch/wording.mjs', () => {
  expect(written()).toBe(watchWording());
});

test('606 · 手表和手机是同一个版本号，服务器按手机的最低版本一起停用', () => {
  const project = readFileSync(new URL('../../watch/Momo.xcodeproj/project.pbxproj', import.meta.url), 'utf8');
  const versions = [...project.matchAll(/MARKETING_VERSION = ([^;]+);/g)].map(([, version]) => version);
  expect(versions).toEqual([pack.version, pack.version]);
});
