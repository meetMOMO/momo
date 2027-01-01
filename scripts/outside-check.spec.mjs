import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { root } from './workspace.mjs';

// MOMO-US-412 AC7 with the real script, on a clock of its own. The server and the group are on this machine.
async function lab(t, more = '', env = {}) {
  const place = mkdtempSync(join(tmpdir(), 'momo-outside-'));
  t.after(() => rmSync(place, { recursive: true, force: true }));
  const state = { up: 200, taken: true, messages: [] };
  const server = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    if (request.url !== '/hook/group-secret') return response.writeHead(state.up).end();
    state.messages.push(JSON.parse(body).content.text);
    response.end(state.taken ? '{"StatusCode":0,"code":0,"msg":"success"}' : '{"code":19001,"msg":"param invalid"}');
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const settings = join(place, 'server.env');
  writeFileSync(
    settings,
    `CHECK_URL='${base}/api/v1/'\nNOTIFY_URL='${base}/hook/group-secret'\nNOTIFY_KIND='feishu'\n${more}`
  );
  mkdirSync(join(place, 'bin'));
  writeFileSync(
    join(place, 'bin/date'),
    `#!/bin/sh
now=$(cat '${place}/now')
case $1 in
  +%s) echo "$now" ;;
  +*) /bin/date -d "@$now" "$1" 2>/dev/null || /bin/date -r "$now" "$1" ;;
  *) exec /bin/date "$@" ;;
esac
`
  );
  chmodSync(join(place, 'bin/date'), 0o755);
  // 10:00 in Beijing.
  const start = Date.parse('2026-12-31T02:00:00Z') / 1000;
  const output = [];
  async function look(minute, ...args) {
    writeFileSync(join(place, 'now'), String(start + minute * 60));
    const child = spawn('sh', [join(root, 'scripts/outside-check.sh'), settings, ...args], {
      env: { PATH: `${place}/bin:${process.env.PATH}`, ...env }
    });
    let text = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => (text += chunk));
    const [status] = await once(child, 'close');
    output.push(text);
    return { status, text };
  }
  const during = async (from, to) => {
    for (let minute = from; minute <= to; minute++) await look(minute);
  };
  return { state, settings, base, look, during, output };
}

test('412.7 · 服务器从外面连不上，10 分钟内通知一次，每小时提醒一次，恢复后写明断了多久', async t => {
  const { state, settings, base, look, during, output } = await lab(t);
  await during(0, 1);
  // What the proxy says while the chat service is gone.
  state.up = 502;
  await during(2, 11);
  assert.deepEqual(state.messages, [
    'Momo 故障通知：Momo 服务器 从外面连不上，从 2026-12-31 10:02 开始。先看服务器有没有开机，网络通不通'
  ]);
  for (const minute of [30, 60, 64, 66, 90]) await look(minute);
  assert.equal(state.messages.length, 2);
  assert.match(state.messages[1], /^Momo 故障提醒：Momo 服务器 还是连不上/);
  state.up = 401;
  await during(91, 100);
  assert.deepEqual(state.messages.slice(2), [
    'Momo 恢复通知：Momo 服务器 恢复了，断了 89 分钟，从 2026-12-31 10:02 开始'
  ]);
  // Two minutes without an answer are not worth a message.
  state.up = 500;
  await during(101, 102);
  state.up = 200;
  await during(103, 110);
  assert.equal(state.messages.length, 3);
  const files = ['state', 'log'].map(name => readFileSync(`${settings}.${name}`, 'utf8'));
  for (const text of [...state.messages, ...output, ...files])
    for (const secret of ['group-secret', base]) assert.ok(!text.includes(secret), secret);
  // 2 good, 10 bad, 5 bad, 10 good, 2 bad, 8 good.
  assert.match((await look(111, 'week')).text, /^54\.05%，检查了 37 次$/m);
});

test('412.7 · 群里没收到就过 5 分钟再发，好了以后只补一条；写了暂停的时间就先不发', async t => {
  // A machine that is off does not answer at all.
  const { state, during } = await lab(
    t,
    `CHECK_URL='http://127.0.0.1:9/'\nPAUSED_UNTIL='2026-12-31 11:00'\nCHECK_NAME='后台'\n`
  );
  await during(0, 59);
  assert.deepEqual(state.messages, []);
  state.taken = false;
  await during(60, 66);
  assert.equal(state.messages.length, 2);
  state.taken = true;
  await during(67, 80);
  assert.equal(state.messages.length, 3);
  assert.match(state.messages[2], /^Momo 故障通知：后台 从外面连不上，从 2026-12-31 10:00 开始/);
});

// Two certificates for this machine, one good today and one that ran out years ago. Made here each time, so that no key is
// kept in the repository.
function certificates(t) {
  const place = mkdtempSync(join(tmpdir(), 'momo-certificate-'));
  t.after(() => rmSync(place, { recursive: true, force: true }));
  writeFileSync(
    join(place, 'ca.cnf'),
    `[req]
distinguished_name = name
[name]
[ca]
default_ca = own
[own]
database = index.txt
serial = serial
new_certs_dir = .
default_md = sha256
policy = policy
unique_subject = no
x509_extensions = extensions
[policy]
commonName = supplied
[extensions]
subjectAltName = IP:127.0.0.1
`
  );
  writeFileSync(join(place, 'index.txt'), '');
  const openssl = (...args) => execFileSync('openssl', args, { cwd: place, stdio: 'pipe' });
  const request = ['-new', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'key.pem', '-out', 'request.pem'];
  openssl('req', '-config', 'ca.cnf', ...request, '-subj', '/CN=momo.example');
  const sign = (out, from, to) => {
    const dates = ['-startdate', from, '-enddate', to];
    const own = ['-selfsign', '-keyfile', 'key.pem', '-in', 'request.pem', '-create_serial', '-notext', '-batch'];
    openssl('ca', '-config', 'ca.cnf', ...own, ...dates, '-out', out);
    return readFileSync(join(place, out), 'utf8');
  };
  const [good, old] = [
    sign('good.pem', '20200101000000Z', '20991231000000Z'),
    sign('old.pem', '20200101000000Z', '20200107000000Z')
  ];
  // Both are trusted here, so nothing but the date is wrong with the old one.
  writeFileSync(join(place, 'trusted.pem'), good + old);
  return { key: readFileSync(join(place, 'key.pem'), 'utf8'), good, old, trusted: join(place, 'trusted.pem') };
}

test('412.7 · 证书过期了就说是证书，请人看 80 端口和域名解析，不说没有开机', async t => {
  const { key, good, old, trusted } = certificates(t);
  const server = createSecureServer({ key, cert: good }, (_, response) => response.end()).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const address = `CHECK_URL='https://127.0.0.1:${server.address().port}/api/v1/'\n`;
  const { state, settings, during, look } = await lab(t, address, { CURL_CA_BUNDLE: trusted });
  await during(0, 4);
  assert.equal(readFileSync(`${settings}.state`, 'utf8'), '0 0 0 0 0\n');
  server.setSecureContext({ key, cert: old });
  await during(5, 9);
  await look(70);
  assert.deepEqual(state.messages, [
    'Momo 故障通知：Momo 服务器 从外面连不上，从 2026-12-31 10:05 开始。证书过期或不对，看 80 端口和域名解析',
    'Momo 故障提醒：Momo 服务器 还是连不上，从 2026-12-31 10:05 开始。证书过期或不对，看 80 端口和域名解析'
  ]);
  server.setSecureContext({ key, cert: good });
  await during(71, 75);
  assert.match(state.messages[2], /^Momo 恢复通知：/);
});

test('412.7 · 一直断断续续也通知一次，从第一次断的时候算起；偶尔断一下不通知', async t => {
  const { state, look, during } = await lab(t);
  // Three looks out of four find nobody there.
  for (let minute = 0; minute <= 40; minute++) {
    state.up = minute % 4 === 3 ? 200 : 502;
    await look(minute);
  }
  assert.equal(state.messages.length, 1);
  assert.match(state.messages[0], /^Momo 故障通知：Momo 服务器 从外面连不上，从 2026-12-31 10:00 开始/);
  state.up = 200;
  await during(41, 50);
  assert.equal(state.messages.length, 2);
  for (let minute = 51; minute <= 90; minute++) {
    state.up = minute % 10 < 2 ? 502 : 200;
    await look(minute);
  }
  assert.equal(state.messages.length, 2);
});

test('412.7 · 暂停的时间带上秒也认得；写得认不出来就说明，照常通知', async t => {
  const { state, settings, look, during } = await lab(t, `PAUSED_UNTIL='2026-12-31 10:10:00'\n`);
  state.up = 502;
  await during(0, 9);
  assert.deepEqual(state.messages, []);
  await look(10);
  assert.equal(state.messages.length, 1);

  for (const wrong of ['2026-12-31', '12-31 11:00', '2026/12/31 23:00', '明天']) {
    rmSync(`${settings}.state`);
    writeFileSync(settings, readFileSync(settings, 'utf8').replace(/^PAUSED_UNTIL=.*$/m, `PAUSED_UNTIL='${wrong}'`));
    state.messages.length = 0;
    const { status, text } = await look(20);
    assert.equal(status, 0, wrong);
    assert.match(text, /PAUSED_UNTIL 要写成 2027-01-01 03:00 这样，现在当作没有暂停/, wrong);
    await during(21, 24);
    assert.equal(state.messages.length, 1, wrong);
  }
});

test('412.7 · 默认关着：没有设置文件或没填完，不检查也不发，仓库里没有任何地方启用它', async t => {
  const { state, settings, look } = await lab(t, `NOTIFY_KIND=''\n`);
  state.up = 503;
  assert.equal((await look(0)).status, 1);
  rmSync(settings);
  const { status, text } = await look(5);
  assert.equal(status, 1);
  assert.match(text, /什么也不检查/);
  assert.deepEqual([state.messages, existsSync(`${settings}.log`)], [[], false]);
  for (const name of ['deploy/server/momo.sh', 'deploy/server/compose.yaml', '.github/workflows/ci.yml'])
    assert.ok(!readFileSync(join(root, name), 'utf8').includes('outside-check'), name);
});
