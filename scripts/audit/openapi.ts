import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from '../workspace.mjs';
import { breaks, openapi, type ApiDocument } from '../../packages/contract/dist/openapi.js';

// Keeps packages/contract/openapi.json, the document handed to whoever writes an app, in step with the code
// (MOMO-US-602).
//   --check    fails when they differ, and names what an installed app would trip over
//   --update   writes the document again, but never one that would break an installed app
//   --update --unreleased   also writes that one. Only as long as no app was given to anybody
const file = join(root, 'packages/contract/openapi.json');
const now = `${JSON.stringify(openapi(), null, 2)}\n`;
const old = existsSync(file) ? readFileSync(file, 'utf8') : undefined;
const update = process.argv.includes('--update');
const broken = old ? breaks(JSON.parse(old) as ApiDocument, JSON.parse(now) as ApiDocument) : [];

if (broken.length && !(update && process.argv.includes('--unreleased'))) {
  console.error(
    `已经装在手机上的 App 会用不了，这样的改动要开新版本（/api/v2）：\n${broken.map(line => `  ${line}`).join('\n')}`
  );
  process.exitCode = 1;
} else if (update) {
  if (old !== now) writeFileSync(file, now);
  console.log(old === now ? '接口文档没有变化' : '接口文档已更新');
} else if (old !== now) {
  const [before, after] = [old ?? '{"paths":{}}', now].map(text => (JSON.parse(text) as ApiDocument).paths);
  const changed = [...new Set([...Object.keys(before!), ...Object.keys(after!)])].filter(
    path => JSON.stringify(before![path]) !== JSON.stringify(after![path])
  );
  console.error(
    `接口改了，文档还没有更新。运行 node scripts/audit/openapi.ts --update。有变化的是：\n${(changed.length ? changed : ['说明文字']).map(path => `  ${path}`).join('\n')}`
  );
  process.exitCode = 1;
} else console.log('接口文档和代码一致');
