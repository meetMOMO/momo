import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { parse } from 'yaml';
import { root } from './workspace.mjs';

// MOMO-US-402, taking a version to the server. The server is a folder: `ssh` runs what it is told in the shell a real one
// would. `momo.sh deploy` itself is what `pnpm test:server` is about.
const version = execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const secret = 'made-up private key';
function server(t, { momo = 'exit 0', docker = 'cat >/dev/null', down = '' } = {}) {
  const place = mkdtempSync(join(tmpdir(), 'momo-push-'));
  t.after(() => rmSync(place, { recursive: true, force: true }));
  // A space in the path, which is easy to get wrong through two shells.
  const [bin, home, temp] = ['bin', 'mo mo', 'temp'].map(name => join(place, name));
  for (const folder of [bin, home, temp, join(home, 'state')]) mkdirSync(folder);
  const program = (path, text) => {
    writeFileSync(path, `#!/bin/sh\n${text}\n`);
    chmodSync(path, 0o755);
  };
  program(
    join(bin, 'ssh'),
    `printf '%s\\n' "$*" >>'${place}/ssh.log'
while [ $# -gt 1 ]; do
  case $1 in
    -i) cp "$2" '${place}/key' ;;
    UserKnownHostsFile=*) cp "\${1#*=}" '${place}/hosts' ;;
  esac
  shift
done
case $1 in *'${down || 'never'}'*) exit 255 ;; esac
exec sh -c "$1"`
  );
  program(join(bin, 'docker'), docker);
  writeFileSync(join(home, '.env'), 'MOMO_DOMAIN=kept\n');
  writeFileSync(join(home, 'state/current'), 'old\n');
  program(join(home, 'momo.sh'), 'echo the old one');
  // The repository's momo.sh replaces the one above, so what it would do is decided by the programs it calls. Here only
  // the way there is tested: `tar` puts a stand-in next to the real files.
  program(
    join(bin, 'tar'),
    `/usr/bin/env -i PATH=/usr/bin:/bin tar "$@" || exit 1
mv momo.sh real.sh
cat >momo.sh <<'END'
#!/bin/sh
echo "$@" >>calls
echo 'the safety check is off'
${momo}
END
chmod 755 momo.sh`
  );
  const file = join(place, 'images.tar.gz');
  writeFileSync(file, 'images');
  const push = (settings = {}, args = [version, file]) => {
    const env = {
      PATH: `${bin}:${process.env.PATH}`,
      HOME: place,
      TMPDIR: temp,
      DEPLOY_HOST: 'server.example',
      DEPLOY_USER: 'momo',
      DEPLOY_KEY: secret,
      DEPLOY_KNOWN_HOSTS: 'server.example ssh-ed25519 made-up',
      DEPLOY_PORT: '',
      DEPLOY_PATH: home,
      ...settings
    };
    const { status, stdout, stderr } = spawnSync(join(root, 'scripts/server-push.sh'), args, { env, encoding: 'utf8' });
    return { status, said: stdout + stderr };
  };
  const read = name => readFileSync(join(name.startsWith('/') ? '' : home, name), 'utf8');
  return { place, home, temp, push, read };
}

test('装入镜像、更新部署文件、部署这个版本，服务器上的设置和数据不动', t => {
  const { place, home, temp, push, read } = server(t, { docker: `cat >"$PWD/loaded"; echo Loaded image` });
  const { status, said } = push();
  assert.equal(status, 0, said);
  assert.equal(read('loaded'), 'images');
  assert.equal(read('calls'), `deploy ${version}\n`);
  for (const name of execFileSync('git', ['ls-tree', '--name-only', 'HEAD:deploy/server'], {
    cwd: root,
    encoding: 'utf8'
  })
    .trim()
    .split('\n'))
    assert.ok(existsSync(join(home, name)), name);
  assert.match(read('real.sh'), /^deploy\(\) \{$/m);
  assert.equal(statSync(join(home, 'real.sh')).mode & 0o777, 0o755);
  assert.equal(read('.env'), 'MOMO_DOMAIN=kept\n');
  assert.equal(read('state/current'), 'old\n');
  // The log on GitHub is public.
  assert.doesNotMatch(said, /safety|Loaded/);
  assert.match(read('state/deploy.log'), /Loaded image\nthe safety check is off/);
  assert.equal(statSync(join(home, 'state/deploy.log')).mode & 0o077, 0);
  // The key goes along as a file, only for as long as it takes, and only to the server that was noted down.
  assert.equal(readFileSync(join(place, 'key'), 'utf8'), `${secret}\n`);
  assert.equal(readFileSync(join(place, 'hosts'), 'utf8'), 'server.example ssh-ed25519 made-up\n');
  const calls = readFileSync(join(place, 'ssh.log'), 'utf8');
  assert.doesNotMatch(calls, new RegExp(secret));
  for (const call of calls.trim().split('\n'))
    assert.match(call, /-p 22 .*StrictHostKeyChecking=yes .* momo@server\.example /);
  assert.deepEqual(readdirSync(temp), []);
});

test('没有设置、版本不是现在这个提交、目录里没有部署过，都什么也不改', t => {
  const { place, home, push, read } = server(t);
  const none = push({ DEPLOY_HOST: '', DEPLOY_KEY: '' });
  assert.equal(none.status, 1);
  assert.match(none.said, /DEPLOY_HOST DEPLOY_KEY/);
  for (const other of ['v1.0.0', '0'.repeat(12), `${version}; reboot`]) assert.equal(push({}, [other, 'x']).status, 1);
  assert.equal(existsSync(join(place, 'ssh.log')), false);
  rmSync(join(home, '.env'));
  assert.equal(push().status, 1);
  assert.match(read('momo.sh'), /the old one/);
});

test('镜像装不进去时，部署文件和版本都不动', t => {
  const { push, read } = server(t, { docker: 'cat >/dev/null; echo no space left; exit 1' });
  const { status, said } = push();
  assert.equal(status, 1);
  assert.match(said, /正在运行的版本没有变/);
  assert.doesNotMatch(said, /no space/);
  assert.match(read('state/deploy.log'), /no space left/);
  assert.match(read('momo.sh'), /the old one/);
});

test('部署失败和连接中断分开说', t => {
  const failed = server(t, { momo: 'exit 1' }).push();
  assert.equal(failed.status, 1);
  assert.match(failed.said, /没有部署成功/);
  const lost = server(t, { down: 'momo.sh deploy' }).push();
  assert.equal(lost.status, 1);
  assert.match(lost.said, /可能还在进行/);
});

test('工作流只认正式版本的 tag，只有部署那一步拿得到密钥', () => {
  const { on, jobs, permissions } = parse(readFileSync(join(root, '.github/workflows/deploy.yml'), 'utf8'));
  assert.deepEqual(on, { push: { tags: ['v[0-9]+.[0-9]+.[0-9]+'] } });
  assert.deepEqual(permissions, { contents: 'read' });
  assert.deepEqual([jobs.build.needs, jobs.deploy.needs, jobs.deploy.environment], ['check', 'build', 'production']);
  const holders = Object.keys(jobs).filter(name => JSON.stringify(jobs[name]).includes('secrets.'));
  assert.deepEqual(holders, ['deploy']);
  assert.doesNotMatch(JSON.stringify(jobs.deploy.steps), /pnpm|npm |setup-node|actions\/setup/);
});
