// Builds the two images of the server version (MOMO-US-402) and names them after the commit, so that a version can be
// traced and brought back. Built here and carried over: the server needs neither the repository nor spare memory.
//   pnpm server:image                         for the server (linux/amd64), saved as one file to copy over
//   pnpm server:image --platform linux/arm64  for another kind of processor
//   pnpm server:image --draft                 with changes not committed yet, for a trial. The name says so
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createWriteStream, mkdirSync, renameSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { parseArgs } from 'node:util';
import { createGzip } from 'node:zlib';
import { root } from './workspace.mjs';

const { platform, draft } = parseArgs({
  options: { platform: { type: 'string', default: 'linux/amd64' }, draft: { type: 'boolean', default: false } }
}).values;
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
// What goes into the images. A change that is not committed would run under a commit that does not contain it.
const sources = ['apps', 'packages', 'patches', 'deploy/server', 'Dockerfile', '.dockerignore', 'package.json'];
const changed = git('status', '--porcelain', '--', ...sources, 'pnpm-lock.yaml', 'pnpm-workspace.yaml');
if (changed && !draft) {
  console.error(`这些改动还没提交，镜像会和提交号对不上。请先提交，或者加 --draft 只做试用：\n${changed}`);
  process.exit(1);
}
const minute = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
const version = git('rev-parse', '--short=12', 'HEAD') + (changed ? `-draft-${minute}` : '');
const images = [`momo-server:${version}`, `momo-server-web:${version}`];
const build = (image, ...args) =>
  execFileSync('docker', ['build', '--platform', platform, '-t', image, ...args, '.'], { cwd: root, stdio: 'inherit' });
build(images[0]);
build(images[1], '-f', 'deploy/server/web.Dockerfile');

const folder = join(root, 'dist');
const file = join(folder, `momo-server-${version}.tar.gz`);
mkdirSync(folder, { recursive: true });
const save = spawn('docker', ['save', ...images], { stdio: ['ignore', 'pipe', 'inherit'] });
const ended = once(save, 'close');
await pipeline(save.stdout, createGzip(), createWriteStream(`${file}.partial`));
if ((await ended)[0] !== 0) throw new Error('docker save failed');
renameSync(`${file}.partial`, file);
console.log(`
版本 ${version}，${Math.round(statSync(file).size / 1e6)} MB：${relative(root, file)}
第一次部署还要把 deploy/server 整个目录传到服务器。然后：
  scp ${relative(root, file)} <服务器>:momo/
  在服务器的 momo 目录里：docker load -i momo-server-${version}.tar.gz && ./momo.sh deploy ${version}`);
