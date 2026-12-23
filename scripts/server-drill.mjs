// MOMO-US-402 for real: builds both images, deploys them with deploy/server/momo.sh into a project of its own and breaks
// things. The models are stand-ins inside the API container, so nothing leaves this machine. Needs Docker, takes minutes.
//   pnpm test:server
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { request } from 'node:https';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fakeDigest, fakeReply } from './fake-chat.mjs';
import { root } from './workspace.mjs';

const id = randomUUID().slice(0, 8);
const project = `momo-server-drill-${id}`;
const domain = 'momo.localhost';
const place = mkdtempSync(join(tmpdir(), 'momo-server-drill-'));
const docker = (args, options = {}) => execFileSync('docker', args, { cwd: root, encoding: 'utf8', ...options });
const tag = name => `drill-${id}-${name}`;
const freePort = () =>
  new Promise(resolve => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
const [http, https] = [await freePort(), await freePort()];

const env = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  // Bash reads a name differently here than in a plain locale, and servers have either.
  LANG: process.env.MOMO_DRILL_LANG ?? 'en_US.UTF-8',
  COMPOSE_FILE: 'compose.yaml:drill.yaml',
  COMPOSE_PROJECT_NAME: project,
  MOMO_HTTP_PORT: String(http),
  MOMO_HTTPS_PORT: String(https),
  MOMO_CURL_INSECURE: '1'
};
function momo(...args) {
  const { status, stdout, stderr } = spawnSync('./momo.sh', args, { cwd: place, env, encoding: 'utf8' });
  return { status, stdout, stderr, output: stdout + stderr };
}
function works(...args) {
  const result = momo(...args);
  assert.equal(result.status, 0, result.output);
  return result;
}
const compose = (...args) =>
  execFileSync('docker', ['compose', ...args], {
    cwd: place,
    env: { ...env, MOMO_VERSION: readFileSync(join(place, 'state/current'), 'utf8').trim() },
    encoding: 'utf8'
  });
const sql = statement =>
  compose('exec', '-T', 'postgres', 'psql', '-XAt', '-U', 'postgres', '-d', 'momo', '-c', statement).trim();
const saved = name => readFileSync(join(place, 'state', name), 'utf8').trim();
const backups = () => readdirSync(join(place, 'backups')).sort();

// Asks this machine for the domain, as a browser would after looking it up. The certificate is Caddy's own.
function call(path, { method = 'GET', body, cookie = '', headers = {}, onData } = {}) {
  return new Promise((resolve, reject) => {
    const sent = request(
      {
        host: '127.0.0.1',
        port: https,
        servername: domain,
        rejectUnauthorized: false,
        // A connection of its own: a kept one ends whenever the proxy is replaced.
        agent: false,
        method,
        path,
        headers: { host: domain, cookie, 'X-Momo': 'chat', 'Content-Type': 'application/json', ...headers }
      },
      response => {
        let text = '';
        response.setEncoding('utf8');
        response.on('data', part => {
          text += part;
          onData?.(text, sent);
        });
        const done = () => resolve({ status: response.statusCode, headers: response.headers, text });
        response.on('end', done);
        response.on('close', done);
      }
    );
    sent.on('error', reject);
    sent.end(
      body === undefined ? undefined : typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)
    );
  });
}
async function signIn(name, password) {
  const response = await call('/api/local/login', { method: 'POST', body: { user: name, password } });
  assert.equal(response.status, 200, response.text);
  const [cookie] = response.headers['set-cookie'];
  assert.match(cookie, /; Secure/i);
  return cookie.split(';')[0];
}
async function say(cookie, conversation, input) {
  const client = randomUUID();
  const path = `/api/local/conversations/${conversation}/turns`;
  assert.equal((await call(path, { method: 'POST', cookie, body: { input, client_message_id: client } })).status, 202);
  for (let i = 0; i < 100; i++) {
    const { replies } = JSON.parse((await call(`${path}?after=0`, { cookie })).text);
    const found = replies.find(reply => reply.client_message_id === client);
    if (found) return found.reply;
    await delay(200);
  }
  assert.fail('no reply');
}
async function until(check, seconds, what) {
  for (let i = 0; i < seconds * 2; i++) {
    if (await Promise.resolve(check()).catch(() => false)) return;
    await delay(500);
  }
  assert.fail(what);
}
const step = text => console.log(`· ${text}`);
// Another version, made from a good one by a line of Docker.
function variant(name, line) {
  docker(['build', '-q', '-t', `momo-server:${tag(name)}`, '-'], {
    input: `FROM momo-server:${tag('one')}\nUSER root\n${line}\nUSER node\n`
  });
  docker(['tag', `momo-server-web:${tag('one')}`, `momo-server-web:${tag(name)}`]);
}

const secret = '只有我知道的暗号-' + randomBytes(6).toString('hex');
let failed = true;
try {
  step('构建镜像');
  docker(['build', '-q', '-t', `momo-server:${tag('one')}`, '.']);
  docker(['build', '-q', '-t', `momo-server-web:${tag('one')}`, '-f', 'deploy/server/web.Dockerfile', '.']);
  cpSync(join(root, 'deploy/server'), place, {
    recursive: true,
    // Never the real settings of whoever runs this.
    filter: source => !/\/(?:\.env|state|backups)$/.test(source)
  });
  assert.equal(existsSync(join(place, '.env')), false);
  cpSync(join(root, 'scripts/fake-chat.mjs'), join(place, 'fake-chat.mjs'));
  writeFileSync(join(place, 'stand-in.mjs'), "import { fakeChat } from './fake-chat.mjs';\nawait fakeChat(4892);\n");
  writeFileSync(
    join(place, 'drill.yaml'),
    `services:
  api:
    command: ['sh', '-c', 'node /drill/stand-in.mjs & exec node apps/api/dist/index.js']
    volumes: ['./fake-chat.mjs:/drill/fake-chat.mjs:ro', './stand-in.mjs:/drill/stand-in.mjs:ro']
`
  );

  step('AC1 · 缺设置时停下，一次列全，不建任何东西');
  assert.match(momo('deploy', tag('one')).output, /还没有 \.env/);
  cpSync(join(place, '.env.example'), join(place, '.env'));
  const empty = momo('deploy', tag('one'));
  assert.equal(empty.status, 1);
  for (const name of [
    'MOMO_DOMAIN',
    'MOMO_DB_ADMIN_PASSWORD',
    'MOMO_DB_API_PASSWORD',
    'MOMO_BACKUP_KEY',
    'MOMO_SESSION_KEY',
    'MOMO_REPLY_BASE_URL',
    'MOMO_REPLY_API_KEY'
  ])
    assert.ok(empty.output.includes(name), `${name}: ${empty.output}`);
  assert.equal(docker(['volume', 'ls', '-q', '--filter', `label=com.docker.compose.project=${project}`]).trim(), '');

  step('AC1 · 补上口令，一条命令建库、迁移、启动，用 HTTPS 打开并聊天');
  works('secrets');
  const settings = readFileSync(join(place, '.env'), 'utf8');
  assert.equal(new Set(settings.match(/^MOMO_\w+=[0-9a-f]{64}$/gm).map(line => line.split('=')[1])).size, 6);
  assert.equal(momo('secrets').status, 1);
  assert.equal(readFileSync(join(place, '.env'), 'utf8'), settings);
  appendFileSync(
    join(place, '.env'),
    `
MOMO_DOMAIN=${domain}
MOMO_REPLY_BASE_URL=http://127.0.0.1:4892/v1
MOMO_REPLY_API_KEY=stand-in-key
MOMO_REPLY_MODEL=stand-in
MOMO_SAFETY_BASE_URL=http://127.0.0.1:4892
MOMO_SAFETY_MODEL=stand-in
MOMO_OLLAMA_DIGEST=${fakeDigest}
MOMO_INTENT_MODEL=
MOMO_EXTRACT_MODEL=
MOMO_ASR_BASE_URL=
`
  );
  const first = works('deploy', tag('one'));
  assert.match(first.stdout, new RegExp(`正在运行 ${tag('one')}`));
  assert.match(first.stdout, new RegExp(`网页：https://${domain}`));
  for (const value of readFileSync(join(place, '.env'), 'utf8').matchAll(/=([0-9a-f]{64}|stand-in-key)$/gm))
    assert.ok(!first.output.includes(value[1]), 'a secret was printed');
  const password = name => /口令：([^（\s]+)/.exec(works('account', name).stdout)[1];
  const words = password('xiaoyu');
  let cookie = await signIn('xiaoyu', words);
  const conversation = JSON.parse(
    (await call('/api/local/conversations', { method: 'POST', cookie, body: {} })).text
  ).id;
  assert.equal(await say(cookie, conversation, secret), fakeReply);
  // Speech settings are missing: no such feature, and nothing else is different.
  const channels = JSON.parse((await call('/api/local/channels', { cookie })).text);
  assert.deepEqual(channels.available, { greeting: false, speech: false, input: false });

  step('AC1 · 对外只有网页端口，其余地址不存在，密钥只在聊天接口里');
  const published = docker([
    'ps',
    '--filter',
    `label=com.docker.compose.project=${project}`,
    '--format',
    '{{.Names}} {{.Ports}}'
  ]);
  for (const line of published.trim().split('\n')) if (!line.includes('-web-')) assert.doesNotMatch(line, /->/, line);
  for (const path of ['/', '/c', `/c/${conversation}`]) {
    const page = await call(path);
    assert.equal(page.status, 200, path);
    assert.match(page.headers['content-security-policy'], /default-src 'none'/);
    assert.match(page.text, /<div id="root">/);
  }
  for (const path of [
    '/chat',
    '/health/ready',
    '/api/probe',
    '/api/chat/conversations',
    '/index.html',
    '/review/labels.html'
  ])
    assert.equal((await call(path)).status, 404, path);
  for (const service of ['postgres', 'worker', 'web'])
    assert.doesNotMatch(compose('exec', '-T', service, 'env'), /stand-in-key|MOMO_SESSION_KEY=./, service);
  assert.doesNotMatch(compose('exec', '-T', 'api', 'env'), /MOMO_DB_ADMIN_PASSWORD|MOMO_BACKUP_KEY/);
  // 90 seconds of sound get through the proxy to the API, which has no speech service here. More does not.
  const recording = size =>
    call('/api/local/transcribe', {
      method: 'POST',
      cookie,
      body: Buffer.alloc(size, 1),
      headers: { 'Content-Type': 'application/octet-stream' }
    }).then(response => response.status);
  assert.equal(await recording(90 * 16_000 * 4), 404);
  // Refused while it is still being sent, so the connection may end before the answer is read.
  assert.ok([413, 'ECONNRESET', 'EPIPE'].includes(await recording(7_000_000).catch(error => error.code)));

  step('AC2 · 消息通道空闲 70 秒后，新回复仍马上推到，代理日志没有内容');
  let revisions = 0;
  const stream = call(`/api/local/conversations/${conversation}/events`, {
    cookie,
    onData: (text, sent) => {
      revisions = text.match(/event: change/g)?.length ?? 0;
      if (revisions >= 2) sent.destroy();
    }
  }).catch(() => {});
  await until(() => revisions === 1, 10, 'the stream did not open');
  await delay(70_000);
  assert.equal(revisions, 1);
  await say(cookie, conversation, `又说了一次${secret}`);
  await until(() => revisions === 2, 5, 'the new reply was not pushed');
  await stream;
  assert.ok(!works('logs').output.includes(secret));
  const proxied = works('logs', 'web').output;
  assert.match(proxied, /aborting with incomplete response/);
  assert.doesNotMatch(proxied, new RegExp(`${conversation}|remote_ip|User-Agent`));

  step('AC3 · 程序被杀掉会自己起来，整套重启后也一样');
  for (const service of ['api', 'worker', 'postgres']) {
    const container = compose('ps', '-q', service).trim();
    // From outside the container: PID 1 inside ignores a kill from its own side.
    const pid = docker(['inspect', '-f', '{{.State.Pid}}', container]).trim();
    docker(['run', '--rm', '--privileged', '--pid=host', 'caddy:2.11.9-alpine', 'kill', '-9', pid]);
    await until(
      () => Number(docker(['inspect', '-f', '{{.RestartCount}}', container]).trim()) > 0,
      20,
      `${service} was not restarted`
    );
  }
  await until(async () => (await call('/api/local/conversations', { cookie })).status === 200, 60, 'not ready again');
  compose('restart');
  await until(() => momo('status').status === 0, 90, 'not ready after a restart');
  await until(async () => (await call('/')).status === 200, 20, 'the page did not come back');
  assert.equal(await say(cookie, conversation, '重启以后'), fakeReply);

  step('AC4 · 部署第二个版本，先备份，再回退，数据不变');
  variant('two', 'RUN true');
  const second = works('deploy', tag('two'));
  assert.match(second.stdout, /备份在 backups\/\S+before-\S+\.momo/);
  assert.deepEqual([saved('current'), saved('previous')], [tag('two'), tag('one')]);
  const [dump] = backups();
  // Encrypted: neither the archive's own mark nor what anyone said is in the file.
  const sealed = readFileSync(join(place, 'backups', dump));
  assert.ok(!sealed.includes('PGDMP') && !sealed.includes(secret));
  const count = () => sql('select count(*) from turns');
  const turns = count();
  works('rollback');
  assert.deepEqual([saved('current'), saved('previous')], [tag('one'), tag('two')]);
  assert.equal(count(), turns);
  assert.match(compose('ps', '--format', '{{.Image}}'), new RegExp(`momo-server:${tag('one')}`));
  assert.equal(await say(cookie, conversation, '回退以后'), fakeReply);

  step('AC4 · 上一个版本起不来时，回退报失败，现在的版本照常');
  variant('two', "RUN echo 'process.exit(1)' > /momo/apps/api/dist/index.js");
  const refused = momo('rollback');
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, new RegExp(`仍在运行 ${tag('one')}`));
  assert.equal(saved('current'), tag('one'));
  assert.equal(await say(cookie, conversation, '回退失败以后'), fakeReply);

  step('AC5 · 新版本起不来时回到原来的版本');
  variant('broken', "RUN echo 'process.exit(1)' > /momo/apps/api/dist/index.js");
  const broken = momo('deploy', tag('broken'));
  assert.equal(broken.status, 1);
  assert.match(broken.stderr, new RegExp(`已经回到 ${tag('one')}`));
  assert.equal(saved('current'), tag('one'));
  assert.equal(await say(cookie, conversation, '部署失败以后'), fakeReply);

  step('AC5 · 迁移出错，或者说成功却漏了一条，都不切换');
  const journal = '/momo/packages/database/drizzle/meta/_journal.json';
  const migration = (when, statement) =>
    `RUN echo '${statement}' > /momo/packages/database/drizzle/9999_drill.sql && node -e "const f='${journal}',j=JSON.parse(require('fs').readFileSync(f));j.entries.push({idx:9999,version:'7',when:${when},tag:'9999_drill',breakpoints:true});require('fs').writeFileSync(f,JSON.stringify(j))"`;
  variant('error', migration(4102444800000, 'alter table no_such_table add column x integer;'));
  const errored = momo('deploy', tag('error'));
  assert.equal(errored.status, 1);
  assert.match(errored.stderr, /迁移没有全部生效/);
  assert.match(errored.stderr, /no_such_table/);
  variant('skipped', migration(1, 'create table drill_skipped (x integer);'));
  const skipped = momo('deploy', tag('skipped'));
  assert.equal(skipped.status, 1);
  assert.match(skipped.stderr, /有 1 条没有生效[\s\S]*迁移没有全部生效/);
  assert.equal(saved('current'), tag('one'));
  assert.equal(await say(cookie, conversation, '迁移失败以后'), fakeReply);

  step('AC5 · 备份失败时不开始迁移');
  variant('three', migration(4102444800000, 'create table drill_three (x integer);'));
  variant('unsealed', "RUN echo 'process.exit(1)' > /momo/packages/database/dist/seal.js");
  docker(['build', '-q', '-t', `momo-server:${tag('unsealed')}`, '-'], {
    input: `FROM momo-server:${tag('three')}\nUSER root\nRUN echo 'process.exit(1)' > /momo/packages/database/dist/seal.js\nUSER node\n`
  });
  const kept = backups().length;
  const unsafe = momo('deploy', tag('unsealed'));
  assert.equal(unsafe.status, 1);
  assert.match(unsafe.stderr, /备份没有成功，所以没有开始迁移/);
  assert.equal(backups().length, kept);
  assert.equal(sql("select to_regclass('drill_three') is null"), 't');

  step('备份能打开，换了密钥打不开');
  const open = key =>
    spawnSync(
      'docker',
      [
        'run',
        '--rm',
        '-i',
        '-e',
        'MOMO_BACKUP_KEY',
        `momo-server:${tag('one')}`,
        'node',
        'packages/database/dist/seal.js',
        'open'
      ],
      { input: sealed, env: { ...env, MOMO_BACKUP_KEY: key }, maxBuffer: 1 << 28 }
    );
  const key = /^MOMO_BACKUP_KEY=(.+)$/m.exec(readFileSync(join(place, '.env'), 'utf8'))[1];
  const opened = open(key);
  assert.equal(opened.status, 0);
  assert.equal(opened.stdout.subarray(0, 5).toString(), 'PGDMP');
  assert.notEqual(open('0'.repeat(64)).status, 0);

  step('换掉程序的数据库口令，重新部署后生效');
  writeFileSync(
    join(place, '.env'),
    readFileSync(join(place, '.env'), 'utf8').replace(
      /^MOMO_DB_API_PASSWORD=.*$/m,
      `MOMO_DB_API_PASSWORD=${randomBytes(16).toString('hex')}`
    )
  );
  works('deploy', tag('one'));
  assert.deepEqual([saved('current'), saved('previous')], [tag('one'), tag('two')]);
  cookie = await signIn('xiaoyu', words);
  assert.equal(await say(cookie, conversation, '换口令以后'), fakeReply);
  failed = false;
  console.log('通过');
} finally {
  if (failed && existsSync(join(place, 'state/current'))) console.log(momo('logs').output.slice(-6000));
  if (process.env.MOMO_DRILL_KEEP !== '1') {
    spawnSync('docker', ['compose', '-p', project, 'down', '-v', '--remove-orphans'], {
      cwd: place,
      env: { ...env, MOMO_VERSION: 'x' }
    });
    for (const name of ['momo-server', 'momo-server-web']) {
      const images = docker(['images', '--format', '{{.Repository}}:{{.Tag}}', name]).split('\n');
      const own = images.filter(image => image.includes(`:drill-${id}-`));
      if (own.length) spawnSync('docker', ['rmi', '-f', ...own]);
    }
    rmSync(place, { recursive: true, force: true });
  } else console.log(`${place} · ${project}`);
}
