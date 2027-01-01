// MOMO-US-402, 405, 501 and 508 for real: builds both images, deploys them with deploy/server/momo.sh into a project of
// its own and breaks things. The models are stand-ins inside the API container, so nothing leaves this machine. Needs
// Docker, takes minutes.
//   pnpm test:server
// `node scripts/server-drill-light.mjs` runs only the part about backups and restoring, without building anything.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { connect } from 'node:tls';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fakeDigest, fakeReply } from './fake-chat.mjs';
import { backupDrill, standIns } from './server-drill-backup.mjs';
import { renewDrill } from './server-drill-renew.mjs';
import { traceDrill } from './server-drill-trace.mjs';
import {
  backups,
  call,
  change,
  cleanUp,
  compose,
  consoleDomain,
  desk,
  docker,
  domain,
  env,
  freePort,
  layOut,
  momo,
  place,
  project,
  saved,
  say,
  signIn,
  sql,
  step,
  tag,
  until,
  works
} from './server-drill-tools.mjs';
import { root } from './workspace.mjs';

// Another version, made from a good one by a line of Docker.
function variant(name, line) {
  docker(['build', '-q', '-t', `momo-server:${tag(name)}`, '-'], {
    input: `FROM momo-server:${tag('one')}\nUSER root\n${line}\nUSER node\n`
  });
  docker(['tag', `momo-server-web:${tag('one')}`, `momo-server-web:${tag(name)}`]);
}

// AC1 with an address instead of a name. Let's Encrypt cannot reach this machine, so its own test server signs: it checks
// port 80 of the address the same way and gives certificates of the same length.
const authority = 'ghcr.io/letsencrypt/pebble@sha256:0c81f05db371f436c97fb894bd6d2ab8fc9c8e2ce40f8bef8a8e15941bcd75ef';
async function byAddress() {
  const address = '203.0.113.7';
  const name = part => `${project}-${part}`;
  const files = join(place, 'authority');
  const holder = docker(['create', authority]).trim();
  docker(['cp', `${holder}:/test`, files]);
  docker(['rm', holder]);
  const settings = JSON.parse(readFileSync(join(files, 'config/pebble-config.json'), 'utf8'));
  Object.assign(settings.pebble, { httpPort: 80, tlsPort: 443, retryAfter: { authz: 1, order: 1 } });
  writeFileSync(join(files, 'config/pebble-config.json'), JSON.stringify(settings));
  const [plain, secure] = [await freePort(), await freePort()];
  try {
    // A public address, on a network only these two containers have.
    docker(['network', 'create', '--subnet', '203.0.113.0/24', name('address')]);
    docker(
      ['run', '-d', '--name', name('authority'), '--network', name('address'), '--network-alias', 'pebble']
        .concat(['-e', 'PEBBLE_VA_NOSLEEP=1', '-e', 'PEBBLE_WFE_NONCEREJECT=0', '-v', `${files}:/test:ro`])
        .concat([authority, '-config', '/test/config/pebble-config.json'])
    );
    docker(
      ['run', '-d', '--name', name('page'), '--network', name('address'), '--ip', address]
        .concat(['-p', `127.0.0.1:${plain}:80`, '-p', `127.0.0.1:${secure}:443`, '-e', `MOMO_DOMAIN=${address}`])
        .concat(['-e', 'MOMO_ACME_DIRECTORY=https://pebble:14000/dir', '-e', 'SSL_CERT_FILE=/authority.pem'])
        .concat(['-v', `${join(files, 'certs/pebble.minica.pem')}:/authority.pem:ro`, `momo-server-web:${tag('one')}`])
    );
    // As a browser opens an address: it names no server while connecting.
    const open = () =>
      new Promise((resolve, reject) => {
        const socket = connect({ host: '127.0.0.1', port: secure, rejectUnauthorized: false }, () => {
          const certificate = socket.getPeerCertificate();
          socket.write(`GET / HTTP/1.1\r\nHost: ${address}\r\nConnection: close\r\n\r\n`);
          let text = '';
          socket.on('data', part => (text += part));
          socket.on('end', () => resolve({ certificate, text }));
        });
        socket.on('error', reject);
      });
    let seen;
    await until(
      async () => (seen = await open()).text.startsWith('HTTP/1.1 200'),
      40,
      'no certificate for the address'
    );
    assert.equal(seen.certificate.subjectaltname, `IP Address:${address}`);
    assert.match(seen.certificate.issuer.CN, /Pebble/);
    const days = (Date.parse(seen.certificate.valid_to) - Date.parse(seen.certificate.valid_from)) / 86_400_000;
    assert.ok(days > 5 && days < 7, `${days} days`);
    // The way momo.sh looks at the page.
    const target = `https://${address}:${secure}/`;
    const curl = [
      '-ksS',
      '-o',
      '/dev/null',
      '-w',
      '%{http_code}',
      '--connect-to',
      `${address}:${secure}:127.0.0.1:${secure}`
    ];
    assert.equal(execFileSync('curl', [...curl, target], { encoding: 'utf8' }), '200');
  } catch (error) {
    console.log(docker(['logs', '--tail', '20', name('page')], { stdio: ['ignore', 'pipe', 'inherit'] }));
    throw error;
  } finally {
    spawnSync('docker', ['rm', '-f', name('page'), name('authority')]);
    spawnSync('docker', ['network', 'rm', name('address')]);
  }
}

const secret = '只有我知道的暗号-' + randomBytes(6).toString('hex');
let failed = true;
try {
  step('构建镜像');
  docker(['build', '-q', '-t', `momo-server:${tag('one')}`, '.']);
  docker(['build', '-q', '-t', `momo-server-web:${tag('one')}`, '-f', 'deploy/server/web.Dockerfile', '.']);
  layOut();
  standIns();
  for (const name of ['fake-chat.mjs', 'fake-ears.mjs', 'fake-group.mjs'])
    cpSync(join(root, 'scripts', name), join(place, name));
  writeFileSync(
    join(place, 'stand-in.mjs'),
    `import { fakeChat } from './fake-chat.mjs';
import { fakeEars } from './fake-ears.mjs';
await fakeChat(4892);
await fakeEars(4893);
`
  );
  writeFileSync(
    join(place, 'drill.yaml'),
    `services:
  api:
    command: ['sh', '-c', 'node /drill/stand-in.mjs & exec node apps/api/dist/index.js']
    volumes:
      - ./fake-chat.mjs:/drill/fake-chat.mjs:ro
      - ./fake-ears.mjs:/drill/fake-ears.mjs:ro
      - ./stand-in.mjs:/drill/stand-in.mjs:ro
  admin:
    command: ['sh', '-c', "node -e \\"import('/drill/fake-group.mjs').then(m => m.fakeGroup(4894))\\" & exec node apps/admin-api/dist/index.js"]
    volumes:
      - ./fake-group.mjs:/drill/fake-group.mjs:ro
`
  );

  step('AC1 · 不用域名，直接用公网 IP，也能拿到证书，约 6 天');
  await byAddress();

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
  assert.equal(new Set(settings.match(/^MOMO_\w+=[0-9a-f]{64}$/gm).map(line => line.split('=')[1])).size, 9);
  assert.equal(momo('secrets').status, 1);
  assert.equal(readFileSync(join(place, '.env'), 'utf8'), settings);
  appendFileSync(
    join(place, '.env'),
    `
MOMO_DOMAIN=${domain}
MOMO_REPLY_BASE_URL=http://127.0.0.1:4892/v1
MOMO_REPLY_API_KEY=stand-in-key
MOMO_REPLY_MODEL=stand-in
MOMO_SAFETY_PROVIDER=local
MOMO_SAFETY_BASE_URL=http://127.0.0.1:4892
MOMO_SAFETY_MODEL=stand-in
MOMO_OLLAMA_DIGEST=${fakeDigest}
MOMO_INTENT_MODEL=
MOMO_RECALL_MODEL=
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
  assert.deepEqual(channels.available, {
    greeting: false,
    speech: false,
    input: false,
    replyService: 'external'
  });

  step('AC1 · 对外只有网页端口，其余地址不存在，密钥只在聊天接口里');
  const published = docker([
    'ps',
    '--filter',
    `label=com.docker.compose.project=${project}`,
    '--format',
    '{{.Names}} {{.Ports}}'
  ]);
  for (const line of published.trim().split('\n')) if (!line.includes('-web-')) assert.doesNotMatch(line, /->/, line);
  for (const path of ['/', '/c', `/c/${conversation}`, '/pet']) {
    const page = await call(path);
    assert.equal(page.status, 200, path);
    assert.match(page.headers['content-security-policy'], /default-src 'none'/);
    assert.match(page.text, /<div id="root">/);
  }
  for (const path of [
    '/chat',
    '/accounts',
    '/api/cases',
    '/internal/oncall',
    '/health/ready',
    '/api/probe',
    '/api/chat/conversations',
    '/index.html',
    '/review/labels.html',
    '/download/.gitignore'
  ])
    assert.equal((await call(path)).status, 404, path);
  // The image holds the Mac app only if one was built before it, as scripts/server-image.mjs does.
  const installer = existsSync(join(root, 'apps/desktop/installer/Momo.dmg'));
  assert.equal((await call('/download/Momo.dmg')).status, installer ? 200 : 404);
  for (const service of ['postgres', 'worker', 'admin', 'web'])
    assert.doesNotMatch(compose('exec', '-T', service, 'env'), /stand-in-key|MOMO_SESSION_KEY=./, service);
  assert.doesNotMatch(compose('exec', '-T', 'api', 'env'), /MOMO_DB_ADMIN_PASSWORD|MOMO_BACKUP_KEY/);
  // Beside other people's programs: a ceiling for every container, first in line when memory runs out, and no addresses
  // from the range clouds use for their private networks.
  for (const container of docker(['ps', '-q', '--filter', `label=com.docker.compose.project=${project}`])
    .trim()
    .split('\n')) {
    const [{ Name, HostConfig }] = JSON.parse(docker(['inspect', container]));
    assert.ok(HostConfig.Memory > 0 && HostConfig.NanoCpus > 0 && HostConfig.PidsLimit > 0, Name);
    assert.deepEqual([HostConfig.CpuShares, HostConfig.OomScoreAdj], [256, 500], Name);
  }
  for (const name of ['data', 'outside']) {
    const subnet = docker([
      'network',
      'inspect',
      `${project}_${name}`,
      '--format',
      '{{(index .IPAM.Config 0).Subnet}}'
    ]);
    assert.match(subnet, /^192\.168\./);
  }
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

  step('501 · 后台有了网址才打得开，账号只能用命令开，口令不出现在任何输出里');
  await assert.rejects(desk('/'), 'the console was open without an address');
  assert.match(first.stdout, /后台没有网址/);
  change('MOMO_ADMIN_DOMAIN', `${domain}:8443`);
  assert.match(momo('deploy', tag('one')).stderr, /MOMO_ADMIN_DOMAIN 只填域名或公网 IP/);
  change('MOMO_ADMIN_DOMAIN', domain);
  mkdirSync(join(place, 'duty'), { recursive: true });
  const roster = readFileSync(join(place, 'oncall.example.json'), 'utf8');
  writeFileSync(join(place, 'duty/oncall.json'), roster);
  assert.match(momo('deploy', tag('one')).stderr, /duty\/oncall\.json 不能用/);
  let person = 0;
  writeFileSync(
    join(place, 'duty/oncall.json'),
    roster.replaceAll('待定', () => `演练${++person}`),
    { mode: 0o600 }
  );
  // On the chat's own address (D-40): under /admin/ and nowhere else, and the chat is as it was.
  const shared = works('deploy', tag('one'));
  assert.match(shared.stdout, new RegExp(`后台：https://${domain}/admin/`));
  const chat = await call('/');
  assert.doesNotMatch(chat.text, /Momo 后台/);
  assert.match(chat.headers['content-security-policy'], /wasm-unsafe-eval/);
  const beside = await call('/admin/cases');
  assert.match(beside.text, /Momo 后台/);
  assert.doesNotMatch(beside.headers['content-security-policy'], /unsafe/);
  const [script] = /\/admin\/assets\/[^"]+\.js/.exec(beside.text);
  assert.match((await call(script)).headers['content-type'], /javascript/);
  assert.equal((await call('/admin')).headers.location, '/admin/');
  assert.equal((await call('/admin/api/me')).status, 401);
  assert.equal((await call('/api/me')).status, 404);
  assert.equal((await call('/api/local/channels', { cookie })).status, 200);
  assert.match(momo('launch-check').stderr, /后台和聊天页在同一个网址上/);
  change('MOMO_ADMIN_ALLOW', '198.51.100.7');
  works('deploy', tag('one'));
  for (const path of ['/admin', '/admin/', '/ADMIN/cases', '/admin/api/me', script])
    assert.equal((await call(path)).status, 403, path);
  assert.equal((await call('/')).status, 200);
  change('MOMO_ADMIN_ALLOW', '');

  change('MOMO_ADMIN_DOMAIN', consoleDomain);
  const served = works('deploy', tag('one'));
  assert.match(served.stdout, new RegExp(`后台：https://${consoleDomain}/admin/`));
  assert.equal((await call('/admin/')).status, 404);
  assert.match(served.stdout, /没有值班群/);
  assert.doesNotMatch(served.stdout, /没有值班表/);
  const front = await desk('/cases');
  assert.equal(front.status, 200);
  assert.match(front.text, /Momo 后台/);
  assert.equal((await desk('/api/me')).status, 401);
  // Neither the notice address nor the chat is behind the console's name.
  assert.match((await desk('/internal/oncall')).text, /Momo 后台/);
  assert.equal((await desk('/internal/oncall', { method: 'POST', body: {} })).status, 405);
  assert.equal((await desk('/api/local/channels', { cookie })).status, 401);
  const words2 = `演练口令-${randomBytes(6).toString('hex')}`;
  assert.match(momo('operator', 'add', 'lin', 'admin', { input: 'short\n' }).output, /12 到 128 位/);
  const added = works('operator', 'add', 'lin', 'admin', { input: `${words2}\n` });
  assert.match(momo('operator', 'add', 'lin', 'admin', { input: `${words2}\n` }).stderr, /已经有 lin 了/);
  const enter = () => desk('/api/login', { method: 'POST', body: { name: 'lin', password: words2 } });
  const entered = await enter();
  assert.equal(entered.status, 200, entered.text);
  assert.match(entered.headers['set-cookie'][0], /^__Secure-momo-console=[^;]+;.*Secure/i);
  const pass = entered.headers['set-cookie'][0].split(';')[0];
  assert.equal((await desk('/api/audit', { cookie: pass })).status, 200);
  assert.ok(!(added.output + works('logs').output).includes(words2));
  works('operator', 'disable', 'lin');
  assert.equal((await desk('/api/me', { cookie: pass })).status, 401);
  assert.equal((await enter()).status, 401);
  works('operator', 'enable', 'lin');
  assert.match(works('operator', 'list').stdout, /lin {2}管理员 {2}可用/);

  step('508 · 没收紧时上线检查不通过并逐条列出，后台只让指定来源打开');
  works('debug', 'open');
  assert.match(works('status').stdout, /调试开关：开/);
  const loose = momo('launch-check');
  assert.equal(loose.status, 1);
  for (const said of [/调试开关还开着/, /后台在哪里都能打开/, /没有值班群/]) assert.match(loose.stderr, said);
  assert.doesNotMatch(loose.stderr, /同一个网址/);
  works('debug', 'close');
  change('MOMO_ADMIN_ALLOW', '198.51.100.7');
  change('MOMO_ADMIN_NOTIFY_URL', 'https://duty.invalid/hook');
  change('MOMO_ADMIN_NOTIFY_KIND', 'feishu');
  works('deploy', tag('one'));
  for (const path of ['/', '/cases', '/api/me']) assert.equal((await desk(path, { cookie: pass })).status, 403, path);
  assert.equal((await call('/')).status, 200);
  change('MOMO_ADMIN_ALLOW', '');
  change('MOMO_ADMIN_NOTIFY_URL', '');
  change('MOMO_ADMIN_NOTIFY_KIND', '');
  works('deploy', tag('one'));

  step('501 · 数据库角色填错时，后台不启动，聊天照常');
  const impostor = spawnSync(
    'docker',
    [
      'compose',
      'run',
      '--rm',
      '--no-deps',
      '-T',
      '-e',
      'DATABASE_URL',
      'admin',
      'node',
      'apps/admin-api/dist/index.js'
    ],
    {
      cwd: place,
      encoding: 'utf8',
      timeout: 60_000,
      env: {
        ...env,
        MOMO_VERSION: saved('current'),
        DATABASE_URL: `postgres://momo_worker:${/^MOMO_DB_WORKER_PASSWORD=(.+)$/m.exec(readFileSync(join(place, '.env'), 'utf8'))[1]}@postgres/momo`
      }
    }
  );
  assert.equal(impostor.status, 1, impostor.stdout + impostor.stderr);
  assert.match(impostor.stdout + impostor.stderr, /后台只能用 momo_console/);
  assert.equal(await say(cookie, conversation, '后台没起来时'), fakeReply);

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

  step('501 · 回到还没有后台的版本，聊天照常，后台停掉。再换回来，后台又能用');
  variant('two', 'RUN rm -r /momo/apps/admin-api/dist');
  works('rollback');
  assert.equal(await say(cookie, conversation, '没有后台的版本'), fakeReply);
  assert.doesNotMatch(compose('ps', '--services'), /^admin$/m);
  assert.match(momo('debug', 'status').stderr, /还没有后台/);
  works('rollback');
  assert.equal((await desk('/api/me', { cookie: pass })).status, 401);
  assert.equal((await enter()).status, 200);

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

  step('AC4 · 部署第三个版本以后，最早的那个版本的镜像没有了，上一个还在，能回退');
  variant('four', 'RUN true');
  const images = () =>
    docker(['images', '--format', '{{.Repository}}:{{.Tag}}'])
      .split('\n')
      .filter(name => name.includes(`:${tag('')}`));
  const before = images();
  assert.match(works('deploy', tag('four')).stdout, new RegExp(`已清掉更早版本的镜像：${tag('two')}\n`));
  // The versions that were never in use stay, too.
  assert.deepEqual(before.filter(name => !images().includes(name)).sort(), [
    `momo-server-web:${tag('two')}`,
    `momo-server:${tag('two')}`
  ]);
  works('rollback');
  assert.deepEqual([saved('current'), saved('previous')], [tag('one'), tag('four')]);
  assert.equal(await say(cookie, conversation, '清掉旧镜像以后'), fakeReply);

  step('AC5 · 换掉程序的数据库口令：部署半路失败时旧的还能用，部署成功或者回退后换成新的');
  change('MOMO_DB_API_PASSWORD', randomBytes(16).toString('hex'));
  assert.match(momo('deploy', tag('error')).stderr, new RegExp(`仍在运行 ${tag('one')}`));
  // It has to sign in again, with the password it was started with.
  compose('restart', 'api');
  await until(async () => (await call('/api/local/conversations', { cookie })).status === 200, 60, 'locked out');
  assert.equal(await say(cookie, conversation, '换口令没有成功'), fakeReply);
  works('deploy', tag('one'));
  assert.deepEqual([saved('current'), saved('previous')], [tag('one'), tag('four')]);
  cookie = await signIn('xiaoyu', words);
  assert.equal(await say(cookie, conversation, '换口令以后'), fakeReply);
  // Without a deployment in between, the container of the database still has the one from before.
  change('MOMO_DB_API_PASSWORD', randomBytes(16).toString('hex'));
  works('rollback');
  assert.equal(await say(cookie, conversation, '换口令以后直接回退'), fakeReply);
  works('rollback');
  assert.deepEqual([saved('current'), saved('previous')], [tag('one'), tag('four')]);

  step('602.5 · 改手机 App 的最低版本，操作记录里有原来的和新的');
  works('app', 'ios', '9.9.9');
  works('app', 'ios', '0.0.0');
  assert.equal(
    sql(`select string_agg(concat_ws(' ',operator_name,target,detail->>'from',detail->>'to'),',' order by at)
      from admin.audit where action='app_minimum'`),
    '服务器命令 ios 9.9.9,服务器命令 ios 9.9.9 0.0.0'
  );

  await traceDrill({ version: tag('one') });
  await backupDrill({ version: tag('one') });
  await renewDrill({ version: tag('one') });
  failed = false;
  console.log('通过');
} finally {
  cleanUp(failed);
}
