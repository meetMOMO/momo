import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { generateKeyPairSync, randomUUID, sign, X509Certificate } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer as createSecureServer } from 'node:tls';
import { signupNoticeVersion } from '@meetmomo/momo-contract';
import {
  asUser,
  connect,
  noteStep,
  recordRegistration,
  reportSettings,
  sql,
  type StepFault,
  type WatchedStep
} from '@meetmomo/momo-database';
import { captureLog } from '@meetmomo/momo-probe/log';
import { bailian, bailianAt, json, minimax, minimaxAt, speechKey, speechLab } from '../../api/tests/speech-fixture.ts';
import { groupSender, time } from '../dist/notify.js';
import { spaceLeft, watcher } from '../dist/watch.js';
import { group, on, operator, rows, say, site, until as wait } from './harness.ts';

test.after(() => operator.$client.end());
const origin = 'https://admin.example.com';
const secret = 'group-secret-412';

// Everything the watch needs, with a clock of its own. Every round runs in two consoles at once.
async function lab(t: TestContext, oncall: object = {}) {
  await rows(sql`delete from admin.alerts`);
  await rows(sql`delete from admin.steps`);
  // What the tests before this left open is no news here.
  await rows(sql`insert into admin.complaint_notices(id,told_at) select id,now() from admin.open_complaints()
    on conflict (id) do update set told_at=now()`);
  const key = randomUUID() + randomUUID();
  await rows(sql`select admin.set_service_key(${key})`);
  const { messages, state, url } = await group(t);
  const programs = { chat: true, worker: true, web: true };
  const server = createServer((request, response) => {
    const name = request.url!.split('/')[1] as keyof typeof programs;
    response.writeHead(programs[name] && request.url!.endsWith('/health/ready') ? 200 : 503).end();
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const { port } = server.address() as AddressInfo;
  const base = `http://127.0.0.1:${port}`;
  const evidence = await mkdtemp(join(tmpdir(), 'momo-watch-'));
  t.after(() => rm(evidence, { recursive: true, force: true }));
  const send = groupSender({ kind: 'feishu', url: `${url}/${secret}` });
  const consoles = [1, 2].map(() => connect(process.env.TEST_CONSOLE_URL, 2));
  t.after(() => Promise.all(consoles.map(db => db.$client.end())));
  // Long enough for a busy machine. Whatever takes longer counts as broken.
  const disk = { left: 50, broken: false };
  const space = async () => {
    if (disk.broken) throw new Error('no such folder');
    return disk.left;
  };
  // Without https unless a test brings its own page.
  const watch = { key, send, origin, evidence, space, timeoutMs: 3000, securePort: port };
  const addresses = { chat: `${base}/chat`, worker: `${base}/worker`, web: `${base}/web` };
  const start = () => consoles.map(db => watcher({ db, programs: addresses, ...watch }));
  let running = start();
  const began = Date.now();
  const at = (minutes: number) => began + minutes * 60_000;
  // Half a minute between two looks.
  async function until(to: number, from: number) {
    for (let minute = from; minute <= to; minute += 0.5) await Promise.all(running.map(round => round(at(minute))));
  }
  const lines: string[] = [];
  t.after(captureLog((_, line) => lines.push(line)));
  const texts = () => messages.map(body => JSON.parse(body).content.text as string);
  return {
    ...site(t, { oncall: { key, notify: async () => {}, ...oncall }, evidence }),
    key,
    group: state,
    programs,
    disk,
    addresses,
    evidence,
    watch,
    consoles,
    lines,
    texts,
    at,
    until,
    restart: () => void (running = start()),
    // None of the messages or log lines may hold any of these, nor what opens the group or proves the console.
    clean(...more: string[]) {
      for (const text of [...texts(), ...lines])
        for (const word of [secret, key, 'local-console', ...more]) assert.ok(!text.includes(word), word);
    }
  };
}
const note = (folder: string, name: string, value: object) => writeFile(join(folder, name), JSON.stringify(value));
// Regions and what they use belong to the whole database, and every test starts with its own.
async function regions(t: TestContext, ...codes: string[]) {
  const clear = async () => {
    await rows(sql`delete from admin.routes`);
    await rows(sql`delete from admin.providers`);
    await rows(sql`delete from admin.regions`);
  };
  await clear();
  t.after(clear);
  for (const code of codes)
    await rows(sql`insert into admin.regions(code,name,stored_in,computed_in) values(${code},${code},'{CN}','{CN}')`);
}
// A service in use, and who does a step in a region, as the console sets them.
const provider = async (step: string, adapter: string) =>
  (
    await rows(sql`insert into admin.providers(name,step,adapter,live)
      values(${randomUUID().slice(0, 8)},${step},${adapter},'{}') returning id`)
  )[0].id as string;
async function route(region: string, step: string, ...chosen: string[]) {
  await rows(sql`insert into admin.routes(region,step,providers) values(${region},${step},${`{${chosen}}`}::uuid[])
    on conflict (region,step) do update set providers=excluded.providers`);
  await rows(sql`select admin.providers_changed()`);
}
async function stop(id: string) {
  await rows(sql`update admin.providers set was=live,draft=live,live=null where id=${id}::uuid`);
  await rows(sql`select admin.providers_changed()`);
}
// Calls that happen at a minute of the clock the watch runs on.
const calls =
  ({ db, at }: Awaited<ReturnType<typeof lab>>, step: WatchedStep = 'generation') =>
  async (minute: number, region: string, service: string, fault?: StepFault) => {
    const now = new Date(at(minute)).toISOString();
    await noteStep(db, step, service, fault, region);
    await rows(sql`update admin.steps set at=${now},since=case when failures=1 then ${now}::timestamptz else since end
      where step=${step} and service=${service} and region=${region}`);
  };
const stepRows = async () =>
  (await rows(sql`select step,service,region,failures from admin.steps order by step,region,service`)).map(
    ({ step, service, region, failures }) => [step, service, region, failures].join(' ')
  );

test('412.1、412.2 · 聊天服务停了：两个后台一共发一条，重启后不重发，每小时提醒一次，恢复时写明停了多久', async t => {
  const { programs, texts, until, restart, clean } = await lab(t);
  await until(1, 0);
  programs.chat = false;
  await until(6, 1.5);
  assert.equal(texts().length, 1);
  assert.match(
    texts()[0]!,
    /^Momo 故障通知\n- 聊天服务：停了，或者没有就绪。从 .+ 开始\n在服务器上看：\.\/momo\.sh status$/
  );
  restart();
  await until(60, 6.5);
  assert.equal(texts().length, 1);
  await until(121, 60.5);
  assert.equal(texts().length, 2);
  assert.match(texts()[1]!, /^Momo 故障提醒，还没有恢复\n- 聊天服务/);
  programs.chat = true;
  programs.worker = false;
  await until(130, 121.5);
  // The worker is a fault of its own, told while the chat service is already back.
  assert.equal(texts().filter(text => /后台任务：停了/.test(text)).length, 1);
  assert.match(texts().join('\n'), /Momo 恢复通知\n- 聊天服务：恢复了，停了 2 小时。/);
  assert.deepEqual(
    (await rows(sql`select item from admin.alerts`)).map(({ item }) => item),
    ['worker']
  );
  clean();
});

test('412.1 · 数据库停了只说数据库这一件事，回来以后补上恢复，不再发第二遍', async t => {
  const { consoles, watch, programs, texts, at, clean } = await lab(t);
  let up = true;
  const gone = async () => {
    throw Object.assign(new Error('connect ECONNREFUSED postgres://momo_console:local-console@db'), {
      code: 'ECONNREFUSED'
    });
  };
  const db = new Proxy(consoles[0]!, {
    get: (real, name) =>
      !up && (name === 'execute' || name === 'transaction') ? gone : Reflect.get(real, name).bind?.(real)
  });
  const round = watcher({ db, programs: { chat: 'http://127.0.0.1:9' }, ...watch });
  const plain = watcher({ db, programs: {}, ...watch });
  await plain(at(0));
  up = false;
  for (let minute = 1; minute <= 62; minute += 0.5) await plain(at(minute));
  assert.equal(texts().length, 1);
  assert.match(texts()[0]!, /^Momo 故障通知\n- 数据库：连不上，聊天和后台任务都用不了。从 /);
  up = true;
  for (let minute = 62.5; minute <= 70; minute += 0.5) await plain(at(minute));
  assert.equal(texts().length, 2);
  assert.match(texts()[1]!, /^Momo 恢复通知\n- 数据库：恢复了，持续了 1 小时 2 分钟。/);
  assert.deepEqual(await rows(sql`select * from admin.alerts`), []);
  // Without the database the chat service is not ready either. That is no news of its own.
  up = false;
  for (let minute = 71; minute <= 76; minute += 0.5) await round(at(minute));
  assert.equal(texts().length, 3);
  assert.doesNotMatch(texts()[2]!, /聊天服务/);
  assert.ok(programs.chat);
  clean('ECONNREFUSED');
});

test('412.1、412.2 · 数据库连得上却存不进、读不出：照样说聊天服务停了，一小时只说一次，好了以后接着记', async t => {
  const { consoles, watch, addresses, programs, texts, lines, at, clean } = await lab(t);
  const round = watcher({ db: consoles[0]!, programs: addresses, ...watch });
  const during = async (from: number, to: number) => {
    for (let minute = from; minute <= to; minute += 0.5) await round(at(minute));
  };
  const allow = () =>
    rows(sql`grant insert on admin.alerts to momo_migrate`).then(() =>
      rows(sql`grant select on public.outbox to momo_migrate`)
    );
  t.after(allow);
  await during(0, 0.5);
  programs.chat = false;
  await rows(sql`revoke insert on admin.alerts from momo_migrate`);
  await during(1, 30);
  await rows(sql`grant insert on admin.alerts to momo_migrate`);
  await rows(sql`revoke select on public.outbox from momo_migrate`);
  await during(30.5, 60);
  assert.deepEqual(
    texts().map(text =>
      text
        .split('\n')
        .slice(0, 2)
        .join('\n')
        .replace(/从 .+ 开始/, '')
    ),
    [
      'Momo 故障通知\n- 聊天服务：停了，或者没有就绪。',
      'Momo 故障通知\n- 数据库：连得上，但是太慢，或者读不出、存不进。先看磁盘是不是满了。'
    ]
  );
  const [chat] = await rows(sql`select since,told_at from admin.alerts where item='chat'`);
  assert.deepEqual([Date.parse(chat.since), Date.parse(chat.told_at)], [at(1), at(4)]);
  assert.ok(lines.some(line => /"faults_not_kept".*42501/.test(line)));
  assert.ok(lines.some(line => /"watch_numbers_missing".*42501/.test(line)));
  await allow();
  programs.chat = true;
  await during(60.5, 66);
  assert.equal(texts().length, 3);
  assert.match(texts()[2]!, /聊天服务：恢复了，停了 1 小时。[^]*数据库：恢复了，持续了 59 分钟。/);
  clean('permission denied');
});

test('412.1 · 数据库看到一半卡住：到时间就不等，照样通知，下一轮接着看', async t => {
  const { consoles, watch, addresses, programs, texts, at } = await lab(t);
  let stuck = false;
  const db = new Proxy(consoles[0]!, {
    get: (real, name) =>
      stuck && name === 'transaction' ? () => new Promise(() => {}) : Reflect.get(real, name).bind?.(real)
  });
  const round = watcher({ db, programs: addresses, ...watch, timeoutMs: 300 });
  await round(at(0));
  programs.chat = false;
  stuck = true;
  for (let minute = 0.5; minute <= 3.5; minute += 0.5) await round(at(minute));
  assert.equal(texts().length, 1);
  assert.match(texts()[0]!, /聊天服务：停了/);
});

test('412.2 · 数据库停着的时候重启了后台：回来以后认得已经通知过的故障，不再发一遍', async t => {
  const { consoles, watch, addresses, programs, texts, until, at } = await lab(t);
  programs.chat = false;
  await until(4, 0);
  assert.equal(texts().length, 1);
  let up = false;
  const db = new Proxy(consoles[0]!, {
    get: (real, name) =>
      !up && (name === 'execute' || name === 'transaction')
        ? async () => Promise.reject(new Error('gone'))
        : Reflect.get(real, name).bind?.(real)
  });
  const round = watcher({ db, programs: addresses, ...watch });
  for (let minute = 4.5; minute <= 20; minute += 0.5) {
    up = minute > 6;
    await round(at(minute));
  }
  assert.equal(texts().length, 1);
  const [chat] = await rows(sql`select since,told_at from admin.alerts where item='chat'`);
  assert.deepEqual([Date.parse(chat.since), Date.parse(chat.told_at)], [at(0), at(3)]);
});

test('412.1 · 先记下再发，等群回答的时候不占着数据库的表，部署不会被它挡住', async t => {
  const { consoles, watch, addresses, programs, at } = await lab(t);
  programs.chat = false;
  const noted: unknown[] = [];
  const send = async () => {
    await operator.transaction(async tx => {
      await tx.execute(sql`lock table public.outbox,public.turns in access exclusive mode nowait`);
      noted.push(...(await tx.execute(sql`select item,failed_at is not null as noted from admin.alerts`)).rows);
    });
  };
  const round = watcher({ db: consoles[0]!, programs: addresses, ...watch, send });
  for (let minute = 0; minute <= 5; minute += 0.5) await round(at(minute));
  assert.deepEqual(noted, [{ item: 'chat', noted: true }]);
  assert.deepEqual(await rows(sql`select item,failed_at from admin.alerts`), [{ item: 'chat', failed_at: null }]);
});

test('412.1 · 网页停了也通知；恢复备份以后、重新开放以前，它本来就关着，不算', async t => {
  const { evidence, programs, texts, until } = await lab(t);
  programs.web = false;
  await writeFile(join(evidence, 'closed'), '');
  await until(10, 0);
  assert.deepEqual(texts(), []);
  await rm(join(evidence, 'closed'));
  await until(15, 10.5);
  assert.equal(texts().length, 1);
  assert.match(texts()[0]!, /^Momo 故障通知\n- 网页：停了，或者没有就绪。从 .+ 开始\n在服务器上看/);
});

test('412.4 · 只有几个人在用，输入检查次次超时也通知；没人再聊不算恢复，检查成功一次才算', async t => {
  const { user, texts, until } = await lab(t);
  const { page, id } = await user();
  // The oldest one went well, so not all of the checks in the window have failed.
  const checks = async (...screens: string[]) => {
    await rows(sql`update turns set screen=null where user_id=${id}`);
    for (const [index, screen] of screens.entries()) {
      const { sent } = await say(page, '周末想去爬山');
      assert.equal(sent.status, 202, sent.text);
      // One that is still being answered would be a message that waits for minutes.
      await wait(async () => !(await rows(sql`select 1 from turns where user_id=${id} and state<>'committed'`)).length);
      await rows(sql`update turns set screen=${screen},received_at=now()-${screens.length - index}*interval '1 minute'
        where user_id=${id} and received_at>now()-interval '30 seconds'`);
    }
  };
  await checks('fault:timeout', 'fault:timeout', 'none', 'fault:timeout');
  await until(5, 0);
  assert.deepEqual(texts(), []);
  await checks('none', 'fault:timeout', 'fault:timeout', 'fault:timeout');
  await until(10, 5.5);
  assert.equal(texts().length, 1);
  assert.match(texts()[0]!, /^Momo 故障通知\n- 输入检查：15 分钟里有 3 次超时。/);
  await rows(sql`update turns set received_at=received_at-interval '12 minutes' where user_id=${id}`);
  await until(20, 10.5);
  assert.equal(texts().length, 1);
  await checks('fault:timeout', 'fault:timeout', 'none');
  await until(25, 20.5);
  assert.equal(texts().length, 2);
  assert.match(texts()[1]!, /^Momo 恢复通知\n- 输入检查：恢复了/);
});

test('412.4 · 生成、朗读、识别连着失败才通知，写明环节和类型，没有聊天内容和密钥；偶尔一次不通知', async t => {
  const { texts, until, clean } = await lab(t);
  const outside = await minimax(t);
  const { engine, provider, account } = await speechLab(t, minimaxAt(outside.url));
  const chat = await account();
  // From here on as on a server: with a notice agreed to, and every step written down.
  await asUser(engine.db, chat.user, tx => recordRegistration(tx, chat.user, signupNoticeVersion));
  engine.hosted = true;
  const steps = () =>
    rows(sql`select step,service,failures,fault from admin.steps order by step`).then(found =>
      found.map(({ step, service, failures, fault }) => [step, service, failures, fault].join(' '))
    );
  // One that is written down without anybody waiting for it.
  const settled = async (expected: string) => {
    for (let i = 0; i < 100 && !(await steps()).includes(expected); i++) await new Promise(r => setTimeout(r, 20));
    assert.ok((await steps()).includes(expected), `${expected} not in ${await steps()}`);
  };
  const said = '我最近在学吉他';
  let broken = false;
  const generate = provider.generate;
  provider.generate = async (...input) => {
    if (broken) throw new Error(`refused ${speechKey}: ${said}`);
    return generate(...input);
  };
  const heard = { outcome: 'success', text: '你好' as string | undefined };
  engine.externalTranscription = { service: 'aliyun', config: 'aliyun/asr/v1', transcribe: async () => heard } as any;
  engine.budget = { ...engine.budget, features: { ...engine.budget.features, transcription: 1_000_000 } };
  const speak = async () => {
    const sound = { 'Content-Type': 'application/octet-stream' };
    return (await chat.request('/transcribe', 'POST', new Float32Array([0.25, -0.5]), undefined, sound)).status;
  };
  assert.equal((await chat.toggle(true, outside.url)).status, 204);
  const reply = await chat.send(said);
  await settled('generation own 0 ');
  await settled('review own 0 ');

  // Two in a row, then it works again.
  broken = true;
  await chat.send(said);
  await chat.send(said);
  await settled('generation own 2 error');
  broken = false;
  await chat.send(said);
  await settled('generation own 0 ');
  broken = true;
  for (let i = 1; i <= 3; i++) {
    await chat.send(said);
    await settled(`generation own ${i} error`);
  }
  outside.state.answer = res => json(res, { base_resp: { status_code: 1004, status_msg: speechKey } });
  assert.notEqual(await chat.hear(reply.reply_id), 200);
  await settled('speech minimax 1 error');
  assert.equal(await speak(), 200);
  await settled('transcription aliyun 0 ');
  // Words the service refuses say nothing about the service.
  Object.assign(heard, { outcome: 'blocked', text: undefined });
  assert.equal(await speak(), 503);
  heard.outcome = 'cancelled';
  for (let i = 1; i <= 3; i++) {
    assert.equal(await speak(), 503);
    await settled(`transcription aliyun ${i} unreachable`);
  }
  await until(5, 0);
  assert.equal(texts().length, 1);
  assert.match(texts()[0]!, /生成回复：连续失败（对方返回错误，先看密钥和余额）/);
  assert.match(texts()[0]!, /语音识别：连续失败（连不上）/);
  assert.doesNotMatch(texts()[0]!, /朗读/);
  assert.match(texts()[0]!, /后台：https:\/\/admin\.example\.com\/admin\/status$/);
  clean(said, chat.user.replace('local:', ''), speechKey, outside.url, '你好');
});

test('412.4 · 同一个区域有两家朗读，一家坏了，另一家一直好着：照样通知，坏的那家自己好了才恢复', async t => {
  const { texts, until } = await lab(t);
  const [broken, works] = [await minimax(t), await bailian(t)];
  const { engine, account } = await speechLab(t, minimaxAt(broken.url), bailianAt(works.url));
  engine.hosted = true;
  // Everybody chose one of the two.
  const listener = async (voice: string) => {
    const person = await account();
    await asUser(engine.db, person.user, tx => recordRegistration(tx, person.user, signupNoticeVersion));
    const { name, description, style, version } = (await (await person.request('/conversations')).json()).agent;
    const profile = { name, description, style, version, voice };
    assert.equal((await person.request('/agent', 'PUT', profile)).status, 200);
    assert.equal((await person.toggle(true, (await person.channels()).available.speechReceiver)).status, 204);
    // A reply is read once, so each time it is a new one.
    return async () => person.hear((await person.send('今天吃了面')).reply_id);
  };
  const [one, other] = [await listener('minimax/one'), await listener('aliyun/Cherry')];
  const noted = async (...expected: string[]) => {
    const now = async () => (await stepRows()).filter(row => row.startsWith('speech'));
    for (let i = 0; i < 100 && `${await now()}` !== `${expected}`; i++) await new Promise(r => setTimeout(r, 20));
    assert.deepEqual(await now(), expected);
  };
  broken.state.answer = res => json(res, { base_resp: { status_code: 1004 } });
  for (let i = 1; i <= 4; i++) {
    assert.notEqual(await one(), 200);
    await noted(...(i > 1 ? ['speech aliyun unknown 0'] : []), `speech minimax unknown ${i}`);
    assert.equal(await other(), 200);
    await noted('speech aliyun unknown 0', `speech minimax unknown ${i}`);
  }
  await until(5, 0);
  assert.equal(texts().length, 1);
  assert.match(texts()[0]!, /^Momo 故障通知\n- 朗读：连续失败（对方返回错误，先看密钥和余额）/);
  broken.state.answer = undefined;
  assert.equal(await one(), 200);
  await noted('speech aliyun unknown 0', 'speech minimax unknown 0');
  await until(9, 5.5);
  assert.equal(texts().length, 2);
  assert.match(texts()[1]!, /^Momo 恢复通知\n- 朗读：恢复了/);
});

test('412.4、414 · 两个区域用同一类服务，一个坏了一个好着：照样通知，写明哪个区域，它自己好了才算恢复', async t => {
  const made = await lab(t);
  const { texts, until, signIn } = made;
  await regions(t, 'CN', 'SG');
  const call = calls(made);
  // Somebody in the region that works gets a reply after every one that fails.
  const both = async (from: number, to: number, fault?: StepFault) => {
    for (let minute = from; minute <= to; minute++) {
      await call(minute, 'SG', 'external', fault);
      await call(minute, 'CN', 'external');
      await until(minute + 0.5, minute);
    }
  };
  await both(0, 7, 'error');
  assert.equal(texts().length, 1);
  assert.match(texts()[0]!, /^Momo 故障通知\n- 生成回复：连续失败（对方返回错误，先看密钥和余额），区域：SG。从 /);
  // Nobody there tries again, and the other region goes on working.
  for (let minute = 8; minute <= 40; minute++) {
    await call(minute, 'CN', 'external');
    await until(minute + 0.5, minute);
  }
  assert.equal(texts().length, 1);
  assert.deepEqual(await stepRows(), ['generation external CN 0', 'generation external SG 8']);
  await both(41, 46);
  assert.equal(texts().length, 2);
  assert.match(texts()[1]!, /^Momo 恢复通知\n- 生成回复：恢复了，持续了 41 分钟。/);
  assert.deepEqual(await rows(sql`select * from admin.alerts`), []);

  // Both at once are one notice that names both.
  for (let minute = 50; minute <= 55; minute++) {
    for (const region of ['SG', 'CN']) await call(minute, region, 'external', 'timeout');
    await until(minute + 0.5, minute);
  }
  assert.equal(texts().length, 3);
  assert.match(texts()[2]!, /生成回复：连续失败（超时），区域：CN、SG。从 /);
  await rows(sql`update admin.steps set at=now()`);
  assert.ok((await (await signIn('duty'))('/status')).body.alerts.includes('step_generation'));
});

test('412.4 · 我们自己的模型只有一份：各个区域的失败加在一起算，一个区域答成了，别的区域也算好了', async t => {
  const made = await lab(t);
  const { texts, until } = made;
  await regions(t, 'CN', 'SG', 'JP');
  const hear = calls(made, 'transcription');
  // Nobody tries three times, and everybody fails.
  for (const [minute, region] of ['CN', 'SG', 'JP', 'CN'].entries()) {
    await hear(minute, region, 'own', 'unreachable');
    await until(minute + 0.5, minute);
  }
  assert.equal(texts().length, 1);
  assert.match(texts()[0]!, /^Momo 故障通知\n- 语音识别：连续失败（连不上），区域：CN、JP、SG。从 /);
  await hear(10, 'SG', 'own');
  await until(14, 10);
  assert.equal(texts().length, 2);
  assert.match(texts()[1]!, /^Momo 恢复通知\n- 语音识别：恢复了，持续了 10 分钟。/);
  await rows(sql`delete from admin.steps`);
  const call = calls(made);
  for (let i = 0; i < 3; i++) for (const region of ['SG', 'US']) await call(0, region, 'own', 'timeout');
  await call(0, 'JP', 'external', 'timeout');
  await call(1, 'CN', 'own');
  assert.deepEqual(await stepRows(), ['generation own CN 0', 'generation external JP 1']);
});

test('412.4、512 · 坏了以后换成另一类服务：故障到换好为止，再坏是另一次，从它自己开始的时候算', async t => {
  const made = await lab(t);
  const { texts, until } = made;
  await regions(t, 'CN', 'SG');
  const call = calls(made);
  for (let minute = 0; minute < 10; minute++) {
    await call(minute, 'SG', 'external', 'error');
    await until(minute + 0.5, minute);
  }
  assert.equal(texts().length, 1);
  // Somebody switches at minute ten. From here on the other service answers.
  for (let minute = 10; minute < 30; minute++) {
    await call(minute, 'SG', 'aliyun');
    await until(minute + 0.5, minute);
  }
  assert.equal(texts().length, 2);
  assert.match(texts()[1]!, /^Momo 恢复通知\n- 生成回复：恢复了，持续了 10 分钟。/);
  assert.deepEqual(await stepRows(), ['generation aliyun SG 0']);
  for (let minute = 30; minute < 37; minute++) {
    await call(minute, 'SG', 'aliyun', 'timeout');
    await until(minute + 0.5, minute);
  }
  assert.equal(texts().length, 3);
  const clock = (minute: number) =>
    new Date(made.at(minute)).toLocaleTimeString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false });
  assert.match(
    texts()[2]!,
    new RegExp(`^Momo 故障通知\n- 生成回复：连续失败（超时），区域：SG。从 .+ ${clock(30)} 开始`)
  );
});

test('412.2、512 · 朗读坏了以后换成另一家，或者停掉两家里坏的那一家：有人听成了就写恢复，中间换回来也不再说一遍', async t => {
  const made = await lab(t);
  const { texts, until } = made;
  await regions(t, 'CN');
  const read = calls(made, 'speech');
  const [one, other] = [await provider('speech', 'minimax'), await provider('speech', 'bailian')];
  await route('CN', 'speech', one);
  for (let minute = 0; minute < 10; minute++) {
    await read(minute, 'CN', 'minimax', 'error');
    await until(minute + 0.5, minute);
  }
  assert.equal(texts().length, 1);
  for (const [minute, chosen] of [other, one, other].entries()) {
    await route('CN', 'speech', chosen);
    await until(10.5 + minute, 10 + minute);
  }
  // Nobody has listened yet.
  await until(39.5, 13);
  assert.equal(texts().length, 1);
  await read(40, 'CN', 'aliyun');
  await until(44, 40);
  assert.equal(texts().length, 2);
  assert.match(texts()[1]!, /^Momo 恢复通知\n- 朗读：恢复了，持续了 40 分钟。/);

  // Both read aloud, and the one that broke is stopped.
  await route('CN', 'speech', one, other);
  for (let minute = 50; minute < 55; minute++) {
    await read(minute, 'CN', 'minimax', 'error');
    await until(minute + 0.5, minute);
  }
  assert.equal(texts().length, 3);
  await stop(one);
  await read(55, 'CN', 'aliyun');
  await until(59, 55);
  assert.equal(texts().length, 4);
  assert.match(texts()[3]!, /^Momo 恢复通知\n- 朗读：恢复了，持续了 5 分钟。/);
});

test('412.4、511 · 在后台停用，或者谁都不选，是有意关的：不通知，已经通知过的也不再提醒，别的区域好着也不说恢复', async t => {
  const made = await lab(t);
  const { texts, until } = made;
  await regions(t, 'CN', 'SG', 'JP');
  const call = calls(made);
  const broken = await provider('reply', 'chat');
  await route('SG', 'reply', broken);
  const from = async (minute: number, to: number, ...failing: string[]) => {
    for (; minute < to; minute++) {
      await call(minute, 'CN', 'external');
      for (const region of failing) await call(minute, region, 'external', 'error');
      await until(minute + 0.5, minute);
    }
  };
  await from(0, 6, 'SG');
  assert.equal(texts().length, 1);
  await stop(broken);
  assert.deepEqual(await rows(sql`select * from admin.alerts`), []);
  assert.deepEqual(await stepRows(), ['generation external CN 0']);
  // An answer that was on its way comes in later.
  await call(6, 'SG', 'external', 'timeout');
  await from(6, 70);
  assert.equal(texts().length, 1);
  assert.deepEqual(await stepRows(), ['generation external CN 0']);

  // The same when nobody is chosen for the region at all. Another region that is broken as well stays a fault.
  await route('SG', 'reply', await provider('reply', 'chat'));
  await from(70, 76, 'SG', 'JP');
  assert.equal(texts().length, 2);
  assert.match(texts()[1]!, /^Momo 故障通知\n- 生成回复：.+，区域：JP、SG。/);
  await route('SG', 'reply');
  assert.deepEqual(await stepRows(), ['generation external CN 0', 'generation external JP 6']);
  await from(76, 80, 'JP');
  await call(80, 'JP', 'external');
  await from(80, 85);
  assert.equal(texts().length, 3);
  assert.match(texts()[2]!, /^Momo 恢复通知\n- 生成回复：恢复了，持续了 10 分钟。/);
});

test('412.2 · 服务器原来没有填区域，出故障以后才填上：修好就写恢复，不挂一天', async t => {
  const made = await lab(t);
  const { db, texts, until } = made;
  await regions(t);
  const [before] = await rows(sql`select settings from admin.reports where service='api'`);
  const settings = JSON.stringify(before?.settings ?? {});
  t.after(() => rows(sql`update admin.reports set settings=${settings} where service='api'`));
  const call = calls(made);
  await reportSettings(db, {});
  for (let minute = 0; minute < 10; minute++) {
    await call(minute, 'unknown', 'aliyun', 'error');
    await until(minute + 0.5, minute);
  }
  assert.equal(texts().length, 1);
  await reportSettings(db, { region: 'CN' });
  // Another region says nothing about the server's own.
  await call(10, 'SG', 'aliyun');
  assert.deepEqual(await stepRows(), ['generation aliyun SG 0', 'generation aliyun unknown 10']);
  for (let minute = 10; minute < 15; minute++) {
    await call(minute, 'CN', 'aliyun');
    await until(minute + 0.5, minute);
  }
  assert.deepEqual(await stepRows(), ['generation aliyun CN 0', 'generation aliyun SG 0']);
  assert.equal(texts().length, 2);
  assert.match(texts()[1]!, /^Momo 恢复通知\n- 生成回复：恢复了，持续了 10 分钟。/);
});

test('412.4、402 · 部署和回退：另一个版本记下的不会误报，也不会一直挂着', async t => {
  const made = await lab(t);
  const { db, texts, until, consoles, key } = made;
  await regions(t, 'CN', 'SG');
  const call = calls(made);
  const before = (fault: StepFault | null, service = 'external') =>
    db.execute(sql`select note_step('generation',${service},${fault})`);
  // One row for all regions, as the version before this left it. It is told without a region, and the first call of this
  // version takes its place.
  for (let i = 0; i < 3; i++) await before('error');
  await until(4, 0);
  assert.equal(texts().length, 1);
  assert.match(texts()[0]!, /生成回复：连续失败（对方返回错误，先看密钥和余额）。从 /);
  for (let minute = 5; minute <= 10; minute++) {
    await call(minute, 'CN', 'external');
    await until(minute + 0.5, minute);
  }
  assert.equal(texts().length, 2);
  assert.match(texts()[1]!, /^Momo 恢复通知/);
  assert.deepEqual(await stepRows(), ['generation external CN 0']);

  // Back to the version before: it counts for all regions together, and nothing of ours outlives that.
  for (let i = 0; i < 3; i++) await call(11, 'SG', 'external', 'error');
  await before(null);
  assert.deepEqual(await stepRows(), ['generation external  0']);
  await before('timeout');
  await before('timeout');
  assert.deepEqual(await stepRows(), ['generation external  2']);
  // It would keep an item that it does not know for ever. So it does not get to see it.
  await rows(sql`insert into admin.alerts(item,says,since)
    values('retention','没有清掉',now()),('unanswered','没有回复',now()),('disk','快满了',now()),('chat','停了',now())`);
  const seen = async (statement: any) =>
    ((await consoles[0]!.execute<{ found: any[] }>(statement)).rows[0]!.found ?? []).map(({ item }) => item).sort();
  assert.deepEqual(await seen(sql`select admin.alert_state(${key}) as found`), ['chat']);
  assert.deepEqual(await seen(sql`select admin.alert_state(${key},'{chat,retention,worker}') as found`), [
    'chat',
    'retention'
  ]);
  assert.deepEqual(await seen(sql`select admin.alert_state(${key},'{chat}') as found`), ['chat']);
});

test('412、506 · 过期的内容没有清掉就通知，清掉以后恢复；刚过期、早就清掉、收回的都不算', async t => {
  const { user, signIn, texts, until } = await lab(t);
  const { id, page } = await user();
  const clean = () => rows(sql`select maintain_retention()`);
  const late = async () => (await rows(sql`select admin.overdue() as late`))[0].late as boolean;
  const sent = async (ago: string) => {
    const { conversation } = await say(page, '九十天前的话');
    await wait(
      async () => (await rows(sql`select 1 from turns where conversation_id=${conversation} and state='committed'`))[0]
    );
    await rows(sql`update turns set received_at=now()-${ago}::interval,committed_at=now()-${ago}::interval
      where conversation_id=${conversation}`);
  };
  const shared = (ago: string) =>
    rows(sql`insert into exports(user_id,data_version,expires_at) values(${id},0,now()-${ago}::interval)`);
  const login = (ago: string) =>
    rows(sql`insert into login_sessions(id,user_id,expires) values(gen_random_uuid(),${id},now()-${ago}::interval)`);
  await clean();
  assert.equal(await late(), false);
  // A worker that is restarted or busy is not behind yet.
  await sent('90 days 50 minutes');
  await shared('50 minutes');
  await login('50 minutes');
  assert.equal(await late(), false);
  await until(10, 0);
  assert.deepEqual(texts(), []);
  for (const add of [() => sent('90 days 2 hours'), () => shared('2 hours'), () => login('2 hours')]) {
    await add();
    assert.equal(await late(), true);
    await clean();
    // What was cleaned long ago stays as an empty row.
    assert.equal(await late(), false);
  }

  const duty = await signIn('duty');
  assert.ok(!(await duty('/status')).body.alerts.includes('retention'));
  await sent('95 days');
  await until(20, 10.5);
  assert.equal(texts().length, 1);
  assert.match(
    texts()[0]!,
    /^Momo 故障通知\n- 到期清理：有内容过期超过 1 小时还没有清掉，用 \.\/momo\.sh logs worker 看原因。从 .+\n后台：.+\/admin\/status$/
  );
  const { alerts, notices } = (await duty('/status')).body;
  assert.ok(alerts.includes('retention'));
  assert.deepEqual(
    notices.faults.map(({ name, state }: any) => [name, state]),
    [['到期清理', 'told']]
  );
  await clean();
  await until(30, 20.5);
  assert.equal(texts().length, 2);
  assert.match(texts()[1]!, /^Momo 恢复通知\n- 到期清理：恢复了/);
});

// A message that the chat service cannot answer until `fix` is called. It was sent that long ago.
async function stuck({ engine }: Awaited<ReturnType<typeof lab>>, page: any, ago: string) {
  const words = '这一句没有人回答';
  engine.leaseMs = 600_000;
  engine.skills = {
    take: async () => undefined,
    answer: async (_: string, input: string) => {
      if (input === words) throw new Error('broken');
    }
  } as any;
  const { conversation, client, sent } = await say(page, words);
  assert.equal(sent.status, 202, sent.text);
  const turn = sql`client_message_id=${client}`;
  await wait(async () => (await rows(sql`select 1 from turns where ${turn} and failures=1`))[0], 'a failure');
  const age = (ago: string) => rows(sql`update turns set received_at=now()-${ago}::interval where ${turn}`);
  await age(ago);
  return {
    words,
    conversation,
    turn,
    age,
    async fix() {
      engine.skills = undefined;
      await rows(sql`update turns set lease_until=now() where ${turn}`);
      await wait(async () => (await rows(sql`select 1 from turns where ${turn} and state='committed'`))[0], 'a reply');
    }
  };
}

test('412.9、506.1 · 消息一直没有回复：两个后台一共通知一次，状态页也看得到，答完以后写恢复', async t => {
  const made = await lab(t);
  const { user, signIn, texts, until, clean } = made;
  const { name, page } = await user();
  const duty = await signIn('duty');
  const status = async () => (await duty('/status')).body;
  assert.deepEqual((await status()).unanswered, { waiting: 0, oldest: 0, lost: 0, lostOldest: 0 });
  const { words, conversation, age, fix } = await stuck(made, page, '100 seconds');
  await say(page, '后面的这一句也在等', conversation);
  await until(5, 0);
  assert.deepEqual(texts(), []);
  const early = await status();
  assert.equal(early.unanswered.waiting, 2);
  assert.ok(early.unanswered.oldest >= 100 && early.unanswered.oldest < 120, String(early.unanswered.oldest));
  assert.ok(!early.alerts.includes('unanswered'));
  await age('130 seconds');
  await until(8, 5.5);
  assert.equal(texts().length, 1);
  assert.match(
    texts()[0]!,
    /^Momo 故障通知\n- 等回复的消息：有 2 条，最久的等了 2 分钟，用 \.\/momo\.sh logs api 看原因。从 .+ 开始\n后台：.+\/admin\/status$/
  );
  const { alerts, notices } = await status();
  assert.ok(alerts.includes('unanswered'));
  assert.deepEqual(
    notices.faults.map(({ name, state }: any) => [name, state]),
    [['等回复的消息', 'told']]
  );
  await fix();
  await wait(async () => !(await status()).unanswered.waiting, 'the one behind it');
  await until(15, 8.5);
  assert.equal(texts().length, 2);
  assert.match(texts()[1]!, /^Momo 恢复通知\n- 等回复的消息：恢复了/);
  clean(name, words);
});

test('412.9、506.1 · 出错以后没能回复的也通知，状态页也有；本人又收到回复，或者过了 15 分钟，就恢复', async t => {
  const { user, signIn, texts, until } = await lab(t);
  const { id, page } = await user();
  const duty = await signIn('duty');
  const { conversation } = await say(page, '这一句没能回复');
  const done = () => rows(sql`select 1 from turns where user_id=${id} and state<>'committed'`);
  await wait(async () => !(await done()).length, 'a reply');
  const lost = async () => (await duty('/status')).body.unanswered.lost as number;
  const end = (change: any) => rows(sql`update turns set ${change} where user_id=${id}`);
  // A notice that came the ordinary way is no news.
  await end(sql`kind='safe',received_at=now()-interval '136 seconds'`);
  assert.equal(await lost(), 0);
  await end(sql`failed_at=now(),committed_at=now()-interval '16 minutes'`);
  assert.equal(await lost(), 0);
  await end(sql`committed_at=now()`);
  assert.equal(await lost(), 1);
  assert.ok((await duty('/status')).body.alerts.includes('lost'));
  await until(5, 0);
  assert.equal(texts().length, 1);
  assert.match(texts()[0]!, /- 等回复的消息：有 1 条出错以后没能回复，用 \.\/momo\.sh logs api 看原因。从 /);
  await say(page, '再发一次', conversation);
  await wait(async () => !(await lost()), 'another reply');
  await until(10, 5.5);
  assert.equal(texts().length, 2);
  assert.match(texts()[1]!, /^Momo 恢复通知\n- 等回复的消息：恢复了/);
});

test('412.9 · 一个会话里积了几千条没有回复的，数一次也很快，不会拖垮别的通知', async t => {
  const { user } = await lab(t);
  const { id, page } = await user();
  const { conversation } = await say(page, '这个人一直在发');
  await wait(async () => !(await rows(sql`select 1 from turns where user_id=${id} and state<>'committed'`)).length);
  await operator
    .transaction(async tx => {
      await tx.execute(sql`insert into turns(user_id,conversation_id,client_message_id,source_no,input,kind,data_version,memory_version)
        select user_id,conversation_id,gen_random_uuid(),source_no+n,'还在等','normal',data_version,memory_version
        from turns,generate_series(1,4000) n where conversation_id=${conversation}`);
      await tx.execute(sql`analyze turns`);
      // As long as the console waits for an answer.
      await tx.execute(sql`set local statement_timeout='2s'`);
      const { rows } = await tx.execute<{ found: { waiting: number } }>(sql`select admin.unanswered() as found`);
      assert.equal(rows[0]!.found.waiting, 4000);
      throw new Error('undo');
    })
    .catch(error => assert.equal(error.message, 'undo', String(error.cause ?? error)));
});

test('412.9 · 等用户决定的、停用或删除了的账号、删掉的会话，和有意停用的时候，都不算没有回复', async t => {
  const made = await lab(t);
  const { user } = made;
  const { id, page } = await user();
  const { conversation, turn, fix } = await stuck(made, page, '10 minutes');
  const waiting = async () => (await rows(sql`select admin.unanswered() as found`))[0].found.waiting as number;
  assert.equal(await waiting(), 1);
  // Each of these in a transaction that is undone, and looked at from within.
  const during = async (...changes: any[]) => {
    let found: number | undefined;
    await operator
      .transaction(async tx => {
        for (const change of changes) await tx.execute(change);
        const { rows } = await tx.execute<{ found: { waiting: number } }>(sql`select admin.unanswered() as found`);
        found = rows[0]!.found.waiting;
        throw new Error('undo');
      })
      .catch(error => assert.equal(error.message, 'undo'));
    return found;
  };
  const behind = (
    kind: string
  ) => sql`insert into turns(user_id,conversation_id,client_message_id,source_no,input,kind,data_version,memory_version)
    select user_id,conversation_id,gen_random_uuid(),source_no+1,'后面的',${kind},data_version,memory_version from turns where ${turn}`;
  const account = (change: any) => sql`update accounts set ${change} where user_id=${id}`;
  const stopped = (channel: string) =>
    sql`insert into channel_incidents(id,channel,scope,cases) values(gen_random_uuid(),${channel},'server','{content}')`;
  const paused = sql`update turns set state='paused',lease_until=null where ${turn}`;
  assert.equal(await during(behind('normal')), 2);
  assert.equal(await during(paused, behind('normal')), 0);
  // Help does not wait behind anything.
  assert.equal(await during(paused, behind('crisis')), 1);
  assert.equal(await during(account(sql`disabled_at=now()`)), 0);
  assert.equal(await during(account(sql`deleted_at=now()`)), 0);
  assert.equal(await during(account(sql`suspended_at=now()`), behind('crisis')), 1);
  assert.equal(await during(sql`update conversations set revoked_at=now() where id=${conversation}`), 0);
  assert.equal(await during(stopped('speech')), 1);
  assert.equal(await during(stopped('replies'), behind('crisis')), 1);
  assert.equal(await during(stopped('text'), behind('crisis')), 0);
  await fix();
  assert.equal(await waiting(), 0);
});

test('412.5 · 删除和申诉快超时，通知里只有条数和后台链接', async t => {
  const { user, texts, until, at, clean } = await lab(t);
  const someone = await user({ contact: true });
  const other = await user();
  const words = '你们冻结错了我的账号';
  await rows(sql`insert into complaints(user_id,kind,category,body,created_at,due_at) values
    (${someone.id},'appeal','account',${words},now()-interval '6 days 2 hours',now()+interval '22 hours'),
    (${someone.id},'complaint','other',${words},now(),now()+interval '7 days')`);
  const { revision } = (await other.page('/deletions/preview', { body: { key: 'all' } })).body;
  assert.equal((await other.page('/deletions', { body: { key: 'all', revision } })).status, 201);
  await rows(sql`update outbox set received_at=now()-interval '25 hours' where operation='online' and state<>'done'`);
  await until(5, 0);
  // That they came in is said once, and the last day is a reminder of its own (MOMO-US-505).
  assert.equal(texts().length, 2);
  assert.match(texts().shift()!, /新收到：投诉 1 条，申诉 1 条\n等答复：一共 2 条\n/);
  assert.match(texts()[1]!, /删除请求：有 1 条超过 24 小时还没有清完/);
  assert.match(texts()[1]!, /投诉和申诉：有 1 条离答复期限不到 1 天，或者已经过期/);
  assert.match(texts()[1]!, /admin\/status\n后台：https:\/\/admin\.example\.com\/admin\/complaints$/);
  clean(words, someone.name, other.name, '小林', '13800000000');
  await rows(sql`update complaints set state='resolved',answer='已恢复',answered_at=now()`);
  await rows(sql`update outbox set state='done' where operation='online'`);
  await until(12, 5.5);
  assert.match(texts().at(-1)!, /^Momo 恢复通知/);
  assert.ok(at(0));
});

const file = (page: any, kind: 'complaint' | 'appeal', text: string) =>
  page('/complaints', { body: { kind, category: 'privacy', text } }).then((answer: any) => {
    assert.equal(answer.status, 201, answer.text);
    return answer.body.id as string;
  });
const noticed = async () => (await rows(sql`select id from admin.complaint_notices`)).map(({ id }) => id);

test('505.6 · 新的投诉和申诉：几分钟内合成一条发到群里，两个后台只发一次，以后不重复', async t => {
  const { user, signIn, texts, until, restart, clean } = await lab(t);
  const words = '我看到了别人的聊天';
  const someone = await user({ contact: true });
  const other = await user();
  const first = await file(someone.page, 'complaint', words);
  await file(other.page, 'appeal', words);
  await until(2.5, 0);
  assert.deepEqual(texts(), []);
  await until(4, 3);
  assert.equal(texts().length, 1);
  assert.match(
    texts()[0]!,
    /^Momo 值班通知：有新的投诉或申诉\n新收到：投诉 1 条，申诉 1 条\n等答复：一共 \d+ 条\n最早的答复期限：2\d{3}\/.+\n后台：https:\/\/admin\.example\.com\/admin\/complaints$/
  );
  restart();
  await until(70, 4.5);
  assert.equal(texts().length, 1);
  await file(someone.page, 'complaint', words);
  await until(75, 70.5);
  assert.equal(texts().length, 2);
  assert.match(texts()[1]!, /\n新收到：投诉 1 条\n等答复：一共 \d+ 条\n答复期限：/);
  const waiting = texts().map(text => Number(/一共 (\d+) 条/.exec(text)![1]));
  assert.equal(waiting[1], waiting[0]! + 1);
  clean(words, someone.name, other.name, '小林', '13800000000', first);
  // Nothing is kept about one that was answered.
  assert.ok((await noticed()).includes(first));
  const duty = await signIn('duty');
  assert.equal((await duty(`/complaints/complaint/${first}/answer`, { body: { answer: '查过了' } })).status, 204);
  await until(76, 75.5);
  assert.ok(!(await noticed()).includes(first));
  assert.equal(texts().length, 2);
});

test('505.6 · 群里拒收就隔 5 分钟再发，送到为止；后台重启了也接着发', async t => {
  const { group: robot, user, texts, lines, until, restart, clean } = await lab(t);
  const someone = await user();
  robot.answer = { code: 19001, msg: 'param invalid' };
  await file(someone.page, 'complaint', '第一条');
  await until(7.5, 0);
  assert.equal(texts().length, 1);
  assert.ok(lines.some(line => /"complaint_notice_not_delivered","new":1/.test(line)));
  restart();
  await file(someone.page, 'appeal', '第二条');
  robot.answer = { code: 0 };
  await until(30, 8);
  assert.equal(texts().length, 2);
  assert.match(texts()[1]!, /新收到：投诉 1 条，申诉 1 条/);
  clean(someone.name, '第一条', '第二条');
});

test('505.6 · 通知以前撤回了或者已经答复的不发；暂停时不发，到时间补上一条', async t => {
  const { user, signIn, evidence, texts, until, at } = await lab(t);
  const someone = await user();
  const duty = await signIn('duty');
  const { client } = await say(someone.page, '这句得到的是安全提示');
  const reply = await wait(
    async () =>
      (
        await rows(sql`update turns set kind='safe' where client_message_id=${client} and state='committed'
          returning reply_id`)
      )[0]?.reply_id
  );
  const appeal = (method: string, body?: object) =>
    someone.page(`/replies/${reply}/feedback`, { method, ...(body ? { body } : {}) });
  assert.equal((await appeal('PUT', { category: 'inappropriate' })).status, 200);
  const answered = await file(someone.page, 'complaint', '答得很快的一条');
  await until(2, 0);
  await appeal('DELETE');
  assert.equal((await duty(`/complaints/complaint/${answered}/answer`, { body: { answer: '好的' } })).status, 204);
  await until(10, 2.5);
  assert.deepEqual(texts(), []);

  await note(evidence, 'pause.json', { until: Math.floor(at(40) / 1000) });
  assert.equal((await appeal('PUT', { category: 'inappropriate' })).status, 200);
  await until(39.5, 10.5);
  assert.deepEqual(texts(), []);
  await until(60, 40);
  assert.equal(texts().length, 1);
  assert.match(texts()[0]!, /\n新收到：申诉 1 条\n/);
});

test('505.6 · 一个人反复申诉又撤回，一小时最多一条；换一个人照常几分钟内通知', async t => {
  const { user, texts, until } = await lab(t);
  const [someone, other] = [await user(), await user()];
  const appeal = async ({ page }: typeof someone) => {
    const { client } = await say(page, '这句得到的是安全提示');
    const reply = await wait(
      async () =>
        (
          await rows(sql`update turns set kind='safe' where client_message_id=${client} and state='committed'
            returning reply_id`)
        )[0]?.reply_id
    );
    return {
      make: () => page(`/replies/${reply}/feedback`, { method: 'PUT', body: { category: 'inappropriate' } }),
      withdraw: () => page(`/replies/${reply}/feedback`, { method: 'DELETE' })
    };
  };
  const again = await appeal(someone);
  for (let minute = 0; minute < 56; minute += 4) {
    assert.equal((await again.make()).status, 200);
    await until(minute + 3.5, minute);
    await again.withdraw();
  }
  assert.equal(texts().length, 1);
  await (await appeal(other)).make();
  await again.make();
  await until(60, 56);
  assert.equal(texts().length, 2);
  // Still there when the hour is over, so it is told then.
  await until(70, 60.5);
  assert.equal(texts().length, 3);
  assert.match(texts()[2]!, /\n新收到：申诉 1 条\n/);
  // Who it was is forgotten with the appeal.
  await again.withdraw();
  await rows(sql`update admin.complaint_notices set told_at=now()-interval '61 minutes'`);
  await until(70.5, 70.5);
  assert.deepEqual(await rows(sql`select 1 from admin.complaint_notices where appellant=${someone.id}`), []);
});

test('505.6 · 群里收到了，数据库却没有记下来：不会再发一遍', async t => {
  const { user, texts, lines, watch, addresses, consoles, at } = await lab(t);
  const someone = await user();
  await file(someone.page, 'complaint', '只有一条');
  let release = async () => {};
  const send = async (text: string, signal: AbortSignal) => {
    await watch.send(text, signal);
    if (texts().length > 1) return;
    const [held, taken] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    const done = operator.transaction(async tx => {
      await tx.execute(sql`lock table admin.complaint_notices in access exclusive mode`);
      taken.resolve();
      await held.promise;
    });
    release = async () => {
      held.resolve();
      await done;
    };
    await taken.promise;
  };
  const round = watcher({ db: consoles[0]!, programs: addresses, ...watch, send });
  await round(at(4));
  await release();
  assert.ok(lines.some(line => line.includes('complaints_not_kept')));
  for (let minute = 4.5; minute < 15; minute += 0.5) await round(at(minute));
  assert.equal(texts().length, 1);
});

test('412.6 · 群地址失效或超时，状态页写明没有送到；好了以后补发一次', async t => {
  const { group: robot, programs, signIn, texts, until, clean } = await lab(t);
  const duty = await signIn('duty');
  const notices = async () => (await duty('/status')).body.notices;
  assert.deepEqual(await notices(), { paused_until: null, faults: [] });
  programs.worker = false;
  robot.answer = { code: 19001, msg: 'param invalid' };
  await until(7, 0);
  robot.silent = true;
  await until(12, 7.5);
  const tried = texts().length;
  assert.ok(tried >= 2 && tried <= 3, String(tried));
  const { faults } = await notices();
  assert.deepEqual(
    faults.map(({ name, says, state }) => [name, says, state]),
    [['后台任务', '停了，或者没有就绪', 'undelivered']]
  );
  Object.assign(robot, { silent: false, answer: { code: 0 } });
  await until(60, 12.5);
  assert.equal(texts().length, tried + 1);
  assert.equal((await notices()).faults[0].state, 'told');
  clean();
});

test('412.10 · 磁盘快满了就通知，腾出地方以后恢复；读不出来不算恢复', async t => {
  const { disk, evidence, texts, until } = await lab(t);
  disk.left = 4;
  await until(5, 0);
  assert.equal(texts().length, 1);
  assert.match(texts()[0]!, /^Momo 故障通知\n- 磁盘：只剩 4 GB，写满以后聊天会停。/);
  disk.broken = true;
  await until(20, 5.5);
  assert.equal(texts().length, 1);
  Object.assign(disk, { left: 9, broken: false });
  await until(25, 20.5);
  assert.equal(texts().length, 2);
  assert.match(texts()[1]!, /^Momo 恢复通知\n- 磁盘：恢复了/);
  // The real one, as the system itself counts it. Others write to the same disk meanwhile.
  const [, , , free] = execFileSync('df', ['-Pk', evidence], { encoding: 'utf8' }).split('\n')[1]!.split(/\s+/);
  assert.ok(Math.abs((await spaceLeft([evidence])()) - Number(free) / 2 ** 20) < 2);
  await assert.rejects(spaceLeft([evidence, join(evidence, 'missing')])());
});

// A certificate nobody trusts, made here each time, so that no key is kept in the repository. The container of these tests has
// no openssl, so the few fields are put together by hand (RFC 5280).
function certificate(days: number) {
  const der = (tag: number, ...parts: Buffer[]) => {
    const body = Buffer.concat(parts);
    const long = body.length < 256 ? [0x81, body.length] : [0x82, body.length >> 8, body.length & 255];
    const size = body.length < 128 ? [body.length] : long;
    return Buffer.concat([Buffer.from([tag, ...size]), body]);
  };
  const utc = (at: number) => der(0x17, Buffer.from(`${new Date(at).toISOString().replace(/\D/g, '').slice(2, 14)}Z`));
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const ecdsaWithSha256 = der(0x30, der(0x06, Buffer.from('2a8648ce3d040302', 'hex')));
  const commonName = der(0x30, der(0x06, Buffer.from('550403', 'hex')), der(0x0c, Buffer.from('momo.example')));
  const name = der(0x30, der(0x31, commonName));
  const now = Date.now();
  const content = der(
    0x30,
    der(0x02, Buffer.from([1])),
    ecdsaWithSha256,
    name,
    der(0x30, utc(now), utc(now + days * 86_400_000)),
    name,
    publicKey.export({ type: 'spki', format: 'der' })
  );
  const signature = der(0x03, Buffer.from([0]), sign('sha256', content, privateKey));
  const made = new X509Certificate(der(0x30, content, ecdsaWithSha256, signature));
  return { key: privateKey.export({ type: 'pkcs8', format: 'pem' }), cert: made.toString() };
}

test('412.11 · 网页的证书快到期还没有换上新的就通知，写明几时过期、谁做什么，换好以后恢复；连不上、没有 https、故意关着都不算', async t => {
  const { at, clean, evidence, restart, texts, until, watch } = await lab(t);
  const soon = certificate(6);
  // 没有 https 的网页，和证书没有关系。
  await until(5, 0);
  let names = 0;
  let sent = 0;
  // As long as the one for an address: a sixth of it is the last day.
  const page = createSecureServer({ ...soon, SNICallback: (_, done) => (names++, done(null)) }, socket =>
    socket.on('data', () => sent++).on('error', () => {})
  ).listen(0, '127.0.0.1');
  await once(page, 'listening');
  t.after(() => page.close());
  watch.securePort = (page.address() as AddressInfo).port;
  restart();
  const day = 24 * 60;
  await until(5 * day - 5, 5 * day - 10);
  assert.deepEqual(texts(), []);

  // 恢复备份以后故意关着的，不说。
  await writeFile(join(evidence, 'closed'), '');
  await until(5 * day + 15, 5 * day + 5);
  assert.deepEqual(texts(), []);
  await rm(join(evidence, 'closed'));
  await until(5 * day + 30, 5 * day + 15.5);
  assert.equal(texts().length, 1);
  assert.match(
    texts()[0]!,
    /^Momo 故障通知\n- 网页的证书：.+ 过期，续期一直没有成功。过期以后浏览器和手机 App 都打不开。服务器管理员先看 80 端口有没有放行，域名或 IP 是不是指向这台服务器，再用 \.\/momo\.sh logs web 看原因。从 .+ 开始\n在服务器上看：\.\/momo\.sh status$/
  );
  // 过期的时间是证书自己写的。
  const until6 = new Date(new X509Certificate(soon.cert).validTo);
  assert.ok(texts()[0]!.includes(`：${time.format(until6)} 过期`));
  assert.ok(Math.abs(until6.getTime() - at(6 * day)) < 5 * 60_000);

  // 过期了也还读得到。
  await until(6 * day + 65, 6 * day + 5);
  assert.match(texts().at(-1)!, /^Momo 故障提醒，还没有恢复\n- 网页的证书：.+ 已经过期，浏览器和手机 App 都打不开。/);
  const before = texts().length;
  page.setSecureContext(certificate(90));
  await until(6 * day + 75, 6 * day + 65.5);
  assert.equal(texts().length, before + 1);
  assert.match(texts().at(-1)!, /^Momo 恢复通知\n- 网页的证书：恢复了，持续了 1 天/);
  // 只看一眼证书，不说要找谁，也不发任何内容。
  assert.deepEqual([names, sent], [0, 0]);
  clean();
});

test('412.3 · 备份的问题写明是哪一种，不写存到哪里；关掉每日备份就不再提', async t => {
  const { evidence, texts, until, at, clean } = await lab(t);
  const place = 'ssh://momo@backup.example.com/far';
  const second = (minutes: number) => Math.floor(at(minutes) / 1000);
  const state = { daily: true, last: second(-60), place, password: 'backup-password-412' };
  await note(evidence, 'backup.json', { ...state, problem: 'offsite', since: second(-10) });
  await until(1, 0);
  assert.match(texts()[0]!, /^Momo 故障通知\n- 服务器外的备份：没有复制过去。从 /);
  await note(evidence, 'backup.json', { ...state, last: second(-36 * 60), problem: 'failed', since: second(1) });
  await until(12, 1.5);
  assert.doesNotMatch(texts().join('\n'), /恢复/);
  assert.match(texts().join('\n'), /每日备份：没有做成/);
  assert.match(texts().join('\n'), /新的备份：超过 36 小时没有了/);
  await note(evidence, 'backup.json', { ...state, daily: false, problem: 'failed', since: second(1) });
  const before = texts().length;
  await until(130, 12.5);
  assert.equal(texts().length, before);
  assert.deepEqual(await rows(sql`select * from admin.alerts`), []);
  clean(place, state.password);
});

test('412.8 · 暂停一小时里停服务、部署都不通知，到时间自己恢复', async t => {
  const { evidence, programs, signIn, texts, until, at, clean } = await lab(t);
  await note(evidence, 'pause.json', { until: Math.floor(at(60) / 1000) });
  programs.chat = programs.worker = false;
  await until(30, 0);
  const { notices } = (await (await signIn('admin'))('/status')).body;
  assert.ok(Math.abs(Date.parse(notices.paused_until) - at(60)) < 1000);
  assert.deepEqual(
    notices.faults.map(({ state }) => state),
    ['waiting', 'waiting']
  );
  programs.chat = true;
  await until(59.5, 30.5);
  assert.deepEqual(texts(), []);
  // What is still broken by then is told right away, and what is over is not.
  await until(62, 60);
  assert.equal(texts().length, 1);
  assert.match(texts()[0]!, /后台任务/);
  assert.doesNotMatch(texts()[0]!, /聊天服务/);
  clean();
});

test('412 · 只有后台能读写通知的状态，别的角色和错的密钥都不行；恢复备份以后从头算', async t => {
  const { key, consoles, db } = await lab(t);
  const refused = async (work: Promise<unknown>) =>
    assert.rejects(work, (error: any) => /42501|M0401/.test(error.cause?.code), 'refused');
  await refused(consoles[0]!.execute(sql`select * from admin.alerts`));
  await refused(consoles[0]!.execute(sql`select note_step('speech','aliyun','error')`));
  await refused(consoles[0]!.execute(sql`select note_step('speech','aliyun','error','CN','{aliyun}')`));
  await refused(consoles[0]!.execute(sql`select note_closed('CN','[]')`));
  await refused(consoles[0]!.execute(sql`select admin.overdue()`));
  await refused(consoles[0]!.execute(sql`select admin.unanswered()`));
  await refused(consoles[0]!.execute(sql`select admin.open_complaints()`));
  await refused(consoles[0]!.execute(sql`select * from admin.complaint_notices`));
  await refused(consoles[0]!.execute(sql`select admin.complaint_state('wrong')`));
  await refused(consoles[0]!.execute(sql`select admin.note_complaints('wrong','{}',true,now())`));
  await refused(consoles[0]!.execute(sql`select admin.alert_state('wrong')`));
  await refused(consoles[0]!.execute(sql`select admin.alert_state('wrong','{chat}')`));
  await refused(consoles[0]!.execute(sql`select admin.keep_alerts('wrong','[]')`));
  await refused(consoles[0]!.execute(sql`select admin.watch_numbers('wrong',900)`));
  await refused(consoles[0]!.execute(sql`select admin.fault_state('wrong')`));
  await refused(db.execute(sql`select admin.alert_state(${key})`));
  await refused(db.execute(sql`select admin.alert_state(${key},'{chat}')`));
  await refused(db.execute(sql`select admin.complaint_state(${key})`));
  await refused(db.execute(sql`select admin.note_complaints(${key},'{}',true,now())`));
  await refused(db.execute(sql`select * from admin.steps`));
  const worker = connect(on(process.env.TEST_WORKER_URL), 1);
  t.after(() => worker.$client.end());
  await refused(worker.execute(sql`select note_step('speech','aliyun','error')`));
  await refused(worker.execute(sql`select note_step('speech','aliyun','error','CN','{aliyun}')`));
  await refused(worker.execute(sql`select note_closed('CN','[]')`));

  await noteStep(db, 'speech', 'aliyun', 'error');
  await rows(sql`insert into admin.alerts(item,says,since) values('chat','停了',now())`);
  await operator
    .transaction(async tx => {
      await tx.execute(sql`select admin.after_restore()`);
      const { rows: left } = await tx.execute(sql`select 1 from admin.alerts union all select 1 from admin.steps`);
      assert.deepEqual(left, []);
      // Every other suite still needs its operators.
      throw new Error('undo');
    })
    .catch(error => assert.equal(error.message, 'undo'));
});
