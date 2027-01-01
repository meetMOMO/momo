import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { signupNoticeVersion } from '@meetmomo/momo-contract';
import { asUser, connect, noteStep, recordRegistration, sql, type StepFault } from '@meetmomo/momo-database';
import { captureLog } from '@meetmomo/momo-probe/log';
import { json, minimax, minimaxAt, speechKey, speechLab } from '../../api/tests/speech-fixture.ts';
import { groupSender } from '../dist/notify.js';
import { watcher } from '../dist/watch.js';
import { group, on, operator, rows, say, site, until as wait } from './harness.ts';

test.after(() => operator.$client.end());
const origin = 'https://admin.example.com';
const secret = 'group-secret-412';

// Everything the watch needs, with a clock of its own. Every round runs in two consoles at once.
async function lab(t: TestContext, oncall: object = {}) {
  await rows(sql`delete from admin.alerts`);
  await rows(sql`delete from admin.steps`);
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
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const evidence = await mkdtemp(join(tmpdir(), 'momo-watch-'));
  t.after(() => rm(evidence, { recursive: true, force: true }));
  const send = groupSender({ kind: 'feishu', url: `${url}/${secret}` });
  const consoles = [1, 2].map(() => connect(process.env.TEST_CONSOLE_URL, 2));
  t.after(() => Promise.all(consoles.map(db => db.$client.end())));
  // Long enough for a busy machine. Whatever takes longer counts as broken.
  const watch = { key, send, origin, evidence, timeoutMs: 3000 };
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
// Calls that happen at a minute of the clock the watch runs on.
const calls =
  ({ db, at }: Awaited<ReturnType<typeof lab>>) =>
  async (minute: number, region: string, service: string, fault?: StepFault) => {
    const now = new Date(at(minute)).toISOString();
    await noteStep(db, 'generation', service, fault, region);
    await rows(sql`update admin.steps set at=${now},since=case when failures=1 then ${now}::timestamptz else since end
      where service=${service} and region=${region}`);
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

test('412.4 · 我们自己的模型只有一份：一个区域答成了，别的区域也算好了', async t => {
  const made = await lab(t);
  await regions(t, 'CN', 'SG');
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

test('412.4、511 · 在后台停用，或者谁都不选，是有意关的：不通知，已经通知过的也不再提醒', async t => {
  const made = await lab(t);
  const { texts, until } = made;
  await regions(t, 'CN', 'SG');
  const call = calls(made);
  const [{ id }] = await rows(
    sql`insert into admin.providers(name,step,adapter,live) values('甲','reply','chat','{}') returning id`
  );
  await rows(sql`insert into admin.routes(region,step,providers) values('SG','reply',array[${id}::uuid])`);
  for (let minute = 0; minute < 6; minute++) {
    await call(minute, 'SG', 'external', 'error');
    await until(minute + 0.5, minute);
  }
  assert.equal(texts().length, 1);
  await rows(sql`update admin.providers set was=live,draft=live,live=null`);
  await until(200, 6.5);
  assert.equal(texts().length, 1);
  assert.deepEqual(await rows(sql`select * from admin.alerts`), []);
  // The same when nobody is chosen for the region at all.
  const health = async (step: string) =>
    (await rows(sql`select admin.step_health() as health`))[0].health.flatMap((row: any) =>
      row.step === step ? `${row.region} ${row.service}` : []
    );
  await rows(sql`update admin.providers set live=was,was=null,draft=null`);
  assert.deepEqual(await health('generation'), ['SG external']);
  await rows(sql`update admin.routes set providers='{}'`);
  assert.deepEqual(await health('generation'), []);
  // What is written down about it goes with the next call of anybody.
  await call(200, 'CN', 'external');
  assert.deepEqual(await stepRows(), ['generation external CN 0']);

  // Two services read aloud, and only the one that failed was stopped.
  const voice = async (adapter: string, live: object | null) =>
    (
      await rows(sql`insert into admin.providers(name,step,adapter,draft,live)
        values(${adapter},'speech',${adapter},'{}',${live && JSON.stringify(live)}) returning id`)
    )[0].id as string;
  const [kept, stopped] = [await voice('bailian', {}), await voice('minimax', null)];
  await rows(
    sql`insert into admin.routes(region,step,providers) values('SG','speech',array[${kept}::uuid,${stopped}::uuid])`
  );
  await rows(sql`insert into admin.steps(step,service,region,failures,fault,since,at) values
    ('speech','minimax','SG',5,'error',now(),now()),('speech','aliyun','SG',5,'error',now(),now())`);
  assert.deepEqual(await health('speech'), ['SG aliyun']);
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
  await rows(sql`insert into admin.alerts(item,says,since) values('retention','没有清掉',now()),('chat','停了',now())`);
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
  assert.equal(texts().length, 1);
  assert.match(texts()[0]!, /删除请求：有 1 条超过 24 小时还没有清完/);
  assert.match(texts()[0]!, /投诉和申诉：有 1 条离答复期限不到 1 天，或者已经过期/);
  assert.match(texts()[0]!, /admin\/status\n后台：https:\/\/admin\.example\.com\/admin\/complaints$/);
  clean(words, someone.name, other.name, '小林', '13800000000');
  await rows(sql`update complaints set state='resolved',answer='已恢复',answered_at=now()`);
  await rows(sql`update outbox set state='done' where operation='online'`);
  await until(12, 5.5);
  assert.match(texts().at(-1)!, /^Momo 恢复通知/);
  assert.ok(at(0));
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
  await refused(consoles[0]!.execute(sql`select admin.alert_state('wrong')`));
  await refused(consoles[0]!.execute(sql`select admin.alert_state('wrong','{chat}')`));
  await refused(consoles[0]!.execute(sql`select admin.keep_alerts('wrong','[]')`));
  await refused(consoles[0]!.execute(sql`select admin.watch_numbers('wrong',900)`));
  await refused(consoles[0]!.execute(sql`select admin.fault_state('wrong')`));
  await refused(db.execute(sql`select admin.alert_state(${key})`));
  await refused(db.execute(sql`select admin.alert_state(${key},'{chat}')`));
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
