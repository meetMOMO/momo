import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { root } from '../workspace.mjs';

// No key and no password gets into the repository (MOMO-US-413). Looks at what is committed now, and at every commit of a
// range, since what a later commit takes out again is public all the same. What was in the history before is not looked
// at: those values were replaced (docs/rotate-credentials.md).
//   node scripts/audit/secrets.mjs [<from>..<to>]      from the top folder of the repository
// The scanner is Betterleaks as published, at one version. secrets.toml says what is let through, and why.
const version = '2.0.3';
const digests = {
  'linux-x64': '08300905d9c526a19712779ba05084a734ed9fdcc633da72a8ec4a708a6ba2ac',
  'linux-arm64': '8790663ed57553f56aa8b750773c745fc900a5bf88055a224317fea37f096927',
  'darwin-x64': '3a6dd8b2ccef0d6afedb5cffa32b5fcdafd19dda249f4df6a7366ab3f3c364a4',
  'darwin-arm64': '66b4ee570aeb0a8183503c89f39c5f619a526756ddc07ceaf67e7903754b7fce'
};
const config = join(root, 'scripts/audit/secrets.toml');

// A short outage over there is no reason to turn down a pull request.
async function download(name, pause) {
  let why;
  for (const wait of [0, pause, pause]) {
    await setTimeout(wait);
    try {
      const from = `https://github.com/betterleaks/betterleaks/releases/download/v${version}/${name}`;
      const response = await fetch(from, { signal: AbortSignal.timeout(30_000) });
      if (response.ok) return Buffer.from(await response.arrayBuffer());
      why = response.status;
    } catch (error) {
      why = error.cause?.code ?? error.name;
    }
  }
  throw new Error(`扫描工具没有下载下来，试了三次（${why}）`);
}
// Stays in the temporary folder for the next run, and is compared each time before anything runs it.
export async function fetchScanner(folder, pause = 5000) {
  const machine = `${process.platform}-${process.arch}`;
  if (!digests[machine]) throw new Error(`没有给 ${machine} 用的扫描工具`);
  const name = `betterleaks_${version}_${machine.replace('-', '_')}.tar.gz`;
  const right = bytes => createHash('sha256').update(bytes).digest('hex') === digests[machine];
  const [kept, file] = [join(tmpdir(), name), join(folder, 'scanner.tar.gz')];
  let bytes = attempt(() => readFileSync(kept));
  if (!bytes || !right(bytes)) {
    bytes = await download(name, pause);
    if (!right(bytes)) throw new Error('下载的扫描工具和登记的校验值不一样，没有运行它');
  }
  writeFileSync(file, bytes);
  attempt(() => copyFileSync(file, kept));
  execFileSync('tar', ['-xzf', file, '-C', folder, 'betterleaks']);
  return join(folder, 'betterleaks');
}
function attempt(work) {
  try {
    return work();
  } catch {
    // Without the kept one it is only slower.
  }
}

// Nothing the scanner prints is passed on. A finding is a place and a kind, never the text that was found, and even the
// path comes with the text blotted out. Whatever keeps the scanner from reading everything is an error, not a pass.
function run(scanner, folder, args, cwd) {
  const report = join(folder, 'report.json');
  const { status } = spawnSync(
    scanner,
    // No asking a supplier whether a key works: the check sends nothing anywhere.
    [...args, '--config', config, '--no-allow-signatures', '--validate=false', '--analyze=false']
      .concat(['--redact', '--silent', '--exit-code', '0', '--output', report])
      .map(String),
    { cwd, stdio: 'ignore', env: { PATH: process.env.PATH, HOME: folder } }
  );
  const { findings, scan } = status === 0 ? JSON.parse(readFileSync(report, 'utf8')) : {};
  rmSync(report, { force: true });
  if (scan?.state !== 'complete') throw new Error('扫描没有做完，不能算通过');
  return findings.map(({ rule_id: rule, attributes, location }) => ({
    path: location?.path,
    line: location?.start_line,
    rule,
    commit: attributes?.['git.sha']
  }));
}

// The files of a commit, in a folder of their own.
function unpack(repo, folder, commit, paths = []) {
  const tar = join(folder, 'files.tar');
  mkdirSync(join(folder, commit), { recursive: true });
  execFileSync('git', ['--literal-pathspecs', 'archive', '--output', tar, commit, '--', ...paths], { cwd: repo });
  execFileSync('tar', ['-xf', tar, '-C', join(folder, commit)]);
}
// The scanner reads a commit as `git log -p` shows it, without the files that are binary to Git. Those are taken out here.
function binaries(repo, folder, range) {
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', maxBuffer: 2 ** 28 });
  const show = 'show --format= --numstat -z --no-renames --diff-filter=d --diff-merges=first-parent'.split(' ');
  return git('rev-list', range)
    .split('\n')
    .filter(commit => {
      const lines = commit ? git(...show, commit).split('\0') : [];
      const paths = lines.filter(line => line.startsWith('-\t-\t')).map(line => line.slice(4));
      if (paths.length) unpack(repo, folder, commit, paths);
      return paths.length;
    });
}

export function scan({ scanner, repo, range }) {
  const folder = mkdtempSync(join(tmpdir(), 'momo-secrets-'));
  const commit = name =>
    execFileSync('git', ['rev-parse', '--verify', '--quiet', `${name}^{commit}`], {
      cwd: repo,
      encoding: 'utf8'
    }).trim();
  try {
    // Only what is committed. A developer's own .env is not in it.
    unpack(repo, folder, 'HEAD');
    const tree = join(folder, 'HEAD');
    const found = run(scanner, folder, ['filesystem', ...readdirSync(tree).map(name => `./${name}`)], tree);
    if (range) {
      const revision = range.split('..').map(commit).join('..');
      // A merge may bring in something that is in none of the commits it joins.
      const parts = ['--include', 'merges,commit-messages'];
      found.push(...run(scanner, folder, ['git', repo, `--revision=${revision}`, ...parts], repo));
      const commits = binaries(repo, folder, revision);
      if (commits.length)
        for (const one of run(scanner, folder, ['filesystem', ...commits], folder))
          found.push({ ...one, commit: one.path.slice(0, 40), path: one.path.slice(41) });
    }
    // The same place in a commit and in what is there now is one finding.
    const places = new Map();
    for (const one of found) {
      one.path = one.path?.replace(/^\.\//, '');
      const place = `${one.path}:${one.line}:${one.rule}`;
      if (!places.get(place)?.commit) places.set(place, one);
    }
    return [...places.values()].sort((a, b) => `${a.path}`.localeCompare(`${b.path}`) || a.line - b.line);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

const describe = ({ path, line, rule, commit }) =>
  `${path ? `${path}:${line}` : `提交说明第 ${line} 行`} · ${rule}${commit ? ` · 提交 ${commit.slice(0, 12)}` : ''}`;

if (import.meta.main) {
  const folder = mkdtempSync(join(tmpdir(), 'momo-scanner-'));
  const range = process.argv[2];
  try {
    const found = scan({ scanner: await fetchScanner(folder), repo: process.cwd(), range });
    for (const one of found) console.error(describe(one));
    if (found.length) {
      console.error(`
有 ${found.length} 处像是密钥或口令，没有通过。这里不显示内容本身。
- 是真的：推上来就等于公开了。马上按 docs/rotate-credentials.md 更换。
- 是虚构的：换成明显的假值，例如 sample-password。换不了，就在 scripts/audit/secrets.toml 里放行，写明原因。
没有放行的，要从这个分支的每个提交里都去掉，只在后面补一个提交还是不通过。用 git commit --amend 改掉，或者把几个提交合成一个，再强制推送。`);
      process.exitCode = 1;
    } else
      console.log(
        `没有查到密钥和口令。看了${range ? '现在的内容和这次的每个提交' : '现在的内容'}，查不出的几种写在 scripts/README.md 的「密钥检查」里。`
      );
  } catch (error) {
    // A failed program may have said what it was reading, so only our own words are shown.
    console.error(`没有查成，不能算通过：${error.status === undefined ? error.message : '读不出要查的提交'}`);
    process.exitCode = 1;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
