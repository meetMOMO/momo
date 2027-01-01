// Builds the two images of the server version (MOMO-US-402) and names them after the commit, so that a version can be
// traced and brought back. Built here and carried over: the server needs neither the repository nor spare memory.
//   pnpm server:image                         for the server (linux/amd64), saved as one file to copy over
//   pnpm server:image --platform linux/arm64  for another kind of processor
//   pnpm server:image --draft                 with changes not committed yet, for a trial. The name says so
//   pnpm server:image --no-desktop            without the Mac app, which only a Mac can build
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createWriteStream, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { parseArgs } from 'node:util';
import { createGzip } from 'node:zlib';
import { fileDigests, sendFiles } from './server-files.mjs';
import { root } from './workspace.mjs';

const options = {
  platform: { type: 'string', default: 'linux/amd64' },
  draft: { type: 'boolean', default: false },
  'no-desktop': { type: 'boolean', default: false }
};
const { platform, draft, 'no-desktop': noDesktop } = parseArgs({ options }).values;
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
// What goes into the images. A change that is not committed would run under a commit that does not contain it.
const sources = [
  'apps',
  'packages',
  'patches',
  'deploy/server',
  'docs/duty-handbook.md',
  'Dockerfile',
  '.dockerignore',
  'package.json'
];
const changed = git('status', '--porcelain', '--', ...sources, 'pnpm-lock.yaml', 'pnpm-workspace.yaml');
if (changed && !draft) {
  console.error(`这些改动还没提交，镜像会和提交号对不上。请先提交，或者加 --draft 只做试用：\n${changed}`);
  process.exit(1);
}
const minute = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
const commit = git('rev-parse', '--short=12', 'HEAD');
const version = commit + (changed ? `-draft-${minute}` : '');
const images = [`momo-server:${version}`, `momo-server-web:${version}`];
// The Mac app that the pet page offers (MOMO-US-608) is part of the release. One left from an earlier build never is.
rmSync(join(root, 'apps/desktop/installer/Momo.dmg'), { force: true });
if (!noDesktop) {
  if (process.platform !== 'darwin') {
    console.error('Mac 版安装包只能在 Mac 上打。换一台 Mac，或者加 --no-desktop 做一个不带安装包的版本。');
    process.exit(1);
  }
  execFileSync('pnpm', ['nx', 'run', '@meetmomo/momo-desktop:installer'], { cwd: root, stdio: 'inherit' });
}
const build = (image, ...args) =>
  execFileSync('docker', ['build', '--platform', platform, '-t', image, ...args, '.'], { cwd: root, stdio: 'inherit' });
build(images[0], '--label', `momo.files=${fileDigests(commit)}`);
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
${git('status', '--porcelain', '--', 'deploy/server') ? 'deploy/server 里没提交的改动不会传过去，要试它们请先提交。\n' : ''}每次都照这三步做。第一步更新部署文件，服务器上的 .env、state 和备份不会动：
  ${sendFiles(commit)}
  scp ${relative(root, file)} <服务器>:momo/
  在服务器的 momo 目录里：docker load -i momo-server-${version}.tar.gz && ./momo.sh deploy ${version}`);
