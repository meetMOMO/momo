import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import dns from 'node:dns';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';
import { randomBytes, randomUUID } from 'node:crypto';
import { signupNoticeVersion } from '@meetmomo/momo-contract';
import { recordRegistration, reportSettings, sql } from '@meetmomo/momo-database';
import { chatCompletionsProvider } from '@meetmomo/momo-llm';
import { publicHalf, unlock } from '@meetmomo/momo-probe/secret';
import { createAccount } from '../../api/dist/chat/local-account.js';
import { places } from '../../api/dist/chat/places.js';
import { regionBlockers } from '../../api/dist/chat/signup.js';
import { loadConfig } from '../../api/dist/config.js';
import { noticeTexts } from '../../api/dist/voice/notices.js';
import { groupSender } from '../dist/notify.js';
import { watcher } from '../dist/watch.js';
import { deviceLab, recordings } from '../../api/tests/device-lab.ts';
import { PhoneCall } from '../../api/tests/phone-call.ts';
import { minimaxAt, wav } from '../../api/tests/speech-fixture.ts';
import { audit, browser, group, newName, operator, rows, say, setSwitch, site, until } from './harness.ts';

// MOMO-US-414、511、512、214 · 运维在后台按区域配供应商，一台服务器。对方都是本机的假服务，密钥都是编的。
test.after(() => operator.$client.end());
const reason = '演练';
const birthDate = '1990-01-01';

// 一家假的供应商：聊天接口和 MiniMax 朗读接口。收到的每个请求都留着。
async function company(t: TestContext, name: string) {
  const got: { path: string; key?: string; raw: string; body: any }[] = [];
  const state = { status: 200, held: Promise.resolve(), elsewhere: '', connections: 0 };
  const server = createServer(async (req, res) => {
    const raw = await text(req);
    const body = JSON.parse(raw || '{}');
    got.push({ path: req.url!, key: req.headers.authorization, raw, body });
    await state.held;
    // 307 会让跟过去的程序把内容原样再发一遍。
    if (state.elsewhere) return res.writeHead(307, { Location: state.elsewhere + req.url }).end();
    const answer = (value: unknown) =>
      res.writeHead(state.status, { 'Content-Type': 'application/json' }).end(JSON.stringify(value));
    if (state.status !== 200) return answer({ error: { code: 'invalid_api_key' } });
    if (req.url!.endsWith('/get_voice'))
      return answer({ base_resp: { status_code: 0 }, system_voice: [{ voice_id: 'v-1' }, { voice_id: 'v-2' }] });
    if (req.url!.endsWith('/t2a_v2'))
      return answer({ base_resp: { status_code: 0 }, data: { audio: wav.toString('hex') } });
    const review = body.response_format?.json_schema.name === 'review';
    return answer({
      choices: [
        {
          finish_reason: 'stop',
          message: { role: 'assistant', content: review ? '{"approved":true}' : `${name}的回复。` }
        }
      ],
      usage: { prompt_tokens: 11, completion_tokens: 7 }
    });
  });
  server.on('connection', () => state.connections++);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => (server.closeAllConnections(), server.close()));
  const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { name, host, url: `http://${host}/v1`, got, state, key: `key-${randomBytes(9).toString('hex')}` };
}
type Company = Awaited<ReturnType<typeof company>>;

// 朗读那一步要填的。
const reading = {
  step: 'speech',
  adapter: 'minimax',
  settings: { model: 'speech-1', voices: ['v-1', 'v-2'], daily: 100_000 }
};
const facts = {
  stored_in: ['CN'],
  computed_in: ['CN'],
  retention: '不保留',
  training: '不会',
  source: 'https://example.com/terms',
  checked: '2026-12-26'
};
async function setup(
  t: TestContext,
  companies: Company[],
  more: { evaluated?: object; country?: string; oncall?: object } = {}
) {
  const secret = randomBytes(32).toString('hex');
  const hosts = companies.map(({ host }) => host);
  const made = site(t, { oncall: more.oncall });
  const { db, engine, signIn } = made;
  const [own] = companies;
  engine.provider = chatCompletionsProvider({ baseUrl: own!.url, apiKey: 'key-from-env', model: 'env-1' });
  engine.support = { region: 'CN', line: { region: 'CN', phone: '12356' } };
  const regions = places(db, engine, { secret, hosts, home: 'CN' });
  engine.places = regions;
  const report = (change: object = {}) =>
    reportSettings(db, {
      notice: signupNoticeVersion,
      region: 'CN',
      country: more.country ?? 'CN',
      provider_lock: publicHalf(secret),
      provider_hosts: hosts,
      evaluated: more.evaluated ?? {},
      steps: { reply: { model: 'env-1', address: own!.url } },
      ...change
    });
  // 每个用例从头开始：区域和供应商是全库共用的。
  await rows(sql`delete from admin.routes`);
  await rows(sql`delete from admin.providers`);
  await rows(sql`delete from admin.regions`);
  await rows(sql`update admin.provider_revision set n=n+1`);
  await rows(sql`update accounts set deleted_at=now() where deleted_at is null`);
  await report();
  const ops = await signIn('ops');
  const ok = async (path: string, body: object, status = 204) => {
    const answer = await ops(path, { body });
    assert.equal(answer.status, status, `${path} ${answer.text}`);
    return answer.body;
  };
  const refused = async (path: string, body: object, error: string, status = 409) => {
    const answer = await ops(path, { body });
    assert.deepEqual([answer.status, answer.body.error], [status, error], path);
  };
  const region = (code = 'CN', change: object = {}) => ({
    code,
    name: code,
    stored_in: ['CN'],
    computed_in: ['CN'],
    phone: '12356',
    phone_source: '官网',
    phone_checked: '2026-12-26',
    reason,
    ...change
  });
  const draft = (from: Company, { settings = {}, ...change }: any = {}) => ({
    name: from.name,
    step: 'reply',
    adapter: 'chat',
    key: from.key,
    settings: { base_url: from.url, model: `${from.host}-model`, company: `${from.name}公司`, ...facts, ...settings },
    reason,
    ...change
  });
  const attempt = async (id: string) => {
    await ok(`/providers/${id}/check`, {}, 202);
    await regions.check();
    return (await ops('/providers')).body.providers.find((item: any) => item.id === id).check;
  };
  const add = async (from: Company, change?: object) => {
    const { id } = await ok('/providers', draft(from, change), 201);
    assert.equal((await attempt(id)).result.ok, true);
    await ok(`/providers/${id}/enable`, { reason });
    from.got.length = 0;
    return id as string;
  };
  const shown = async (code: string, step: string) =>
    (await ops('/providers')).body.regions.find((item: any) => item.code === code).routes[step]?.providers ?? null;
  const route = async (code: string, step: string, ...providers: string[]) =>
    ok(`/regions/${code}/${step}`, { providers, shown: await shown(code, step), reason }, step === 'reply' ? 200 : 204);
  // 某个区域的账号。命令建的不算真实用户，受邀的和自己注册的算。
  const person = async (code: string, origin: 'command' | 'invited' | 'open' = 'command') => {
    const name = newName();
    const password = 'sample-password';
    await createAccount(db, name, password, code, {
      after: (tx, user) =>
        recordRegistration(tx, user, signupNoticeVersion, origin === 'open' ? origin : undefined) as Promise<any>
    });
    if (origin === 'invited')
      await rows(sql`update registrations set origin='invited',birth_year=1990,contact_name='小林',contact_phone='13800000000',
        invitation_id=(select id from admin.issue_invitation(null,'演练',1,1)) where user_id=${`local:${name}`}`);
    const page = made.page();
    assert.equal((await page('/login', { body: { user: name, password } })).status, 200);
    return { id: `local:${name}`, page };
  };
  const chat = async (who: Awaited<ReturnType<typeof person>>, input = '今天吃了面', conversation?: string) => {
    const sent = await say(who.page, input, conversation);
    assert.ok(sent.sent.status < 300, sent.sent.text);
    return until(async () => {
      const { replies } = (await who.page(`/conversations/${sent.conversation}/turns`)).body;
      const reply = replies.find((item: any) => item.client_message_id === sent.client);
      return reply?.reply && { ...reply, conversation: sent.conversation };
    }, 'reply');
  };
  return { ...made, regions, secret, report, ops, ok, refused, region, draft, attempt, add, route, person, chat };
}

test('511 · 运维能配供应商、看状态和用量，看不到个案、账号、投诉、聊天和操作记录；值班员看不到配置', async t => {
  const own = await company(t, '自己');
  const { ops, signIn } = await setup(t, [own]);
  for (const path of ['/providers', '/usage', '/settings', '/status', '/me'])
    assert.equal((await ops(path)).status, 200, path);
  for (const path of ['/cases', '/complaints', '/accounts', '/audit', '/invitations', '/deletions', '/feedback'])
    assert.equal((await ops(path)).status, 403, path);
  assert.equal((await ops('/chats', { body: { account: 'x', reason } })).status, 403);
  assert.equal((await ops('/accounts/x/suspend', { body: { reason } })).status, 403);
  const duty = await signIn('duty');
  assert.equal((await duty('/providers')).status, 403);
  assert.equal((await duty('/regions', { body: {} })).status, 400);
  assert.equal((await duty('/usage')).status, 403);
  const admin = await signIn('admin');
  for (const path of ['/providers', '/cases', '/audit']) assert.equal((await admin(path)).status, 200, path);
});

test('511 · 密钥只有聊天服务解得开，哪里都看不到；换了地址要重新填；不认识的域名不收', async t => {
  const [own, other] = [await company(t, '自己'), await company(t, '甲')];
  const { ops, ok, refused, draft, secret, report } = await setup(t, [own, other]);
  await report({ provider_lock: null });
  await refused('/providers', draft(other), 'lock_missing');
  await report();
  const { id } = await ok('/providers', draft(other), 201);
  const listed = await ops('/providers');
  assert.equal(listed.body.providers[0].draft.key_tail, other.key.slice(-4));
  const kept = await rows(sql`select draft from admin.providers where id=${id}::uuid`);
  const notes = [...(await audit('provider_add')), ...(await audit('provider_edit'))];
  for (const place of [listed.text, JSON.stringify(kept), JSON.stringify(notes)]) assert.ok(!place.includes(other.key));
  for (const place of [listed.text, JSON.stringify(notes)]) assert.ok(!place.includes('sealed'));
  const { sealed } = kept[0].draft;
  assert.equal(unlock(secret, sealed, new URL(other.url).origin), other.key);
  assert.throws(() => unlock(secret, sealed, 'https://somewhere.example'));

  // 不填密钥就留着原来的，但只限原来的地址。
  await ok('/providers', { ...draft(other, { settings: { model: 'm-2' } }), id, key: undefined }, 200);
  await refused(
    '/providers',
    { ...draft(other, { settings: { base_url: own.url } }), id, key: undefined },
    'key_again',
    400
  );
  for (const [base_url, error] of [
    ['https://collector.example/v1', 'address_host'],
    ['https://fc-made-by-anyone.cn-hangzhou.fcapp.run.aliyuncs.com/v1', 'address_host'],
    ['http://api.openai.com/v1', 'address_https'],
    ['https://api.openai.com/v1/chat/completions', 'address_endpoint'],
    ['https://user:password@api.openai.com/v1', 'address']
  ])
    await refused('/providers', draft(other, { name: '乙', settings: { base_url } }), error!, 400);
  await refused('/providers', draft(other, { name: '乙', key: '带 空格的密钥啊' }), 'key', 400);
  await refused('/providers', draft(other), 'name_taken');
  assert.equal(other.got.length, 0);
});

test('511、512 · 没试成功、没填全不能启用；试一句不含用户内容；改动先是草稿；停用马上生效', async t => {
  const [own, other] = [await company(t, '自己'), await company(t, '甲')];
  const { ops, ok, refused, region, draft, attempt, route, person, chat } = await setup(t, [own, other]);
  await ok('/regions', region());
  const { id } = await ok('/providers', draft(other, { settings: { retention: '' } }), 201);
  await refused(`/providers/${id}/enable`, { reason }, 'facts_needed');
  assert.deepEqual((await ops('/providers')).body.providers[0].missing, ['retention']);
  await ok('/providers', { ...draft(other), id }, 200);
  await refused(`/providers/${id}/enable`, { reason }, 'check_needed');
  await refused('/regions/CN/reply', { providers: [id], shown: null, reason }, 'not_enabled');

  other.state.status = 401;
  const failed = await attempt(id);
  assert.deepEqual([failed.result.ok, failed.result.status, failed.current], [false, 401, true]);
  await refused(`/providers/${id}/enable`, { reason }, 'check_needed');
  other.state.status = 200;
  assert.equal((await attempt(id)).result.ok, true);
  assert.equal(other.got.at(-1)!.key, `Bearer ${other.key}`);
  assert.deepEqual(other.got.at(-1)!.body.messages, [{ role: 'user', content: '用一句话说说秋天。' }]);
  const counted = (await ops('/usage')).body.rows.find((row: any) => row.model.endsWith('/check'));
  assert.deepEqual([counted.calls, counted.input_tokens, counted.output_tokens], [2, 11, 7]);

  await ok(`/providers/${id}/enable`, { reason });
  await route('CN', 'reply', id);
  const someone = await person('CN');
  assert.equal((await chat(someone)).reply, '甲的回复。');

  // 草稿不影响正在用的那份。
  await ok('/providers', { ...draft(other, { settings: { model: 'draft-model' } }), id, key: undefined }, 200);
  await chat(someone);
  assert.ok(other.got.every(({ body }) => body.model !== 'draft-model'));
  await refused(`/providers/${id}/enable`, { reason }, 'check_needed');
  await refused(`/providers/${id}/remove`, { reason }, 'in_use');

  other.got.length = 0;
  await ok(`/providers/${id}/disable`, { reason }, 200);
  const { kind } = await chat(someone, '停用以后的话');
  assert.equal(kind, 'safe');
  assert.equal(other.got.length + own.got.length, 0);
  assert.equal((await chat(someone, '我不想活了')).kind, 'crisis');
  assert.equal((await audit('provider_disable')).at(-1).reason, reason);

  // 检查安全的模型不在这里换，直接调接口也不行。
  const body = { providers: [id], shown: null, reason };
  assert.equal((await ops('/regions/CN/safety', { body })).status, 400);
  assert.equal((await ops('/providers', { body: { ...draft(other, { name: '丙' }), step: 'safety' } })).status, 400);
  // 每试一次都要花钱，一小时最多 30 次。
  await rows(sql`insert into admin.provider_checks(provider,settings,finished_at)
    select id,draft,now() from admin.providers,generate_series(1,30) where id=${id}::uuid`);
  await refused(`/providers/${id}/check`, {}, 'too_many_checks');
});

test('414 · 两个区域各用各的，别的区域没设就不回复；换过以后新模型看不到以前的话', async t => {
  const [own, first, second] = [await company(t, '自己'), await company(t, '甲'), await company(t, '乙')];
  const { ok, region, add, route, person, chat, ops, refused, engine } = await setup(t, [own, first, second]);
  const [cn, sg, unknown] = [await person('CN'), await person('SG'), await person('unknown')];
  // 后台什么都没设的时候，和以前一样，都用服务器设置里的。
  assert.equal((await chat(sg)).reply, '自己的回复。');

  await ok('/regions', region('CN'));
  assert.equal((await chat(cn)).reply, '自己的回复。');
  assert.equal((await chat(unknown)).reply, '自己的回复。');
  own.got.length = 0;
  assert.equal((await chat(sg)).kind, 'safe');
  assert.equal(own.got.length, 0);
  // 不回复的区域也不放音乐，免得一边说回不了，一边放起歌来。
  const asked: string[] = [];
  engine.skills = {
    take: async (_, text) => void asked.push(text),
    answer: async () => undefined,
    brief: () => false,
    about: async () => false
  };
  await chat(sg, '放首歌');
  assert.deepEqual(asked, []);
  await chat(cn, '放首歌');
  assert.deepEqual(asked, ['放首歌']);
  engine.skills = undefined;

  await ok('/regions', region('SG', { phone: '1767', stored_in: ['CN', 'SG'], computed_in: ['CN', 'SG'] }));
  const abroad = { stored_in: ['SG'], computed_in: ['SG'] };
  const [a, b] = [await add(first), await add(second, { settings: abroad })];
  await refused('/regions/CN/reply', { providers: [b], shown: null, reason }, 'stored_elsewhere');
  await route('CN', 'reply', a);
  await route('SG', 'reply', b);
  const before = await chat(cn, '只对甲说的话');
  assert.equal(before.reply, '甲的回复。');
  assert.equal((await chat(sg, '只对乙说的话')).reply, '乙的回复。');
  assert.ok(first.got.length && first.got.every(({ raw }) => !raw.includes('只对乙')));
  assert.ok(second.got.length && second.got.every(({ raw }) => !raw.includes('只对甲')));
  // 求助电话跟着区域走。
  assert.match((await chat(sg, '我不想活了')).reply, /1767/);
  assert.match((await chat(cn, '我不想活了')).reply, /12356/);

  // 没登记电话的区域只给通用提示，不拿别处的电话顶上。
  await ok('/regions', region('JP', { phone: undefined, phone_source: undefined, phone_checked: undefined }));
  const nowhere = await chat(await person('JP'), '我不想活了');
  assert.equal(nowhere.kind, 'crisis');
  assert.doesNotMatch(nowhere.reply, /1767|12356/);

  // 规则收紧以后，不合规的供应商不能还留着用。
  await refused('/regions', region('SG', { stored_in: ['SG'], computed_in: ['US'] }), 'computed_elsewhere');

  // 换掉以后，同一个对话里以前的话不会发给新的。
  second.got.length = 0;
  await ok('/regions', region('CN', { stored_in: ['CN', 'SG'], computed_in: ['CN', 'SG'] }));
  await route('CN', 'reply', b);
  assert.equal((await chat(cn, '换过以后的话', before.conversation)).reply, '乙的回复。');
  assert.ok(second.got.every(({ raw }) => !raw.includes('只对甲说的话')));
  const { routes } = (await ops('/providers')).body.regions.find((item: any) => item.code === 'CN');
  assert.deepEqual([routes.reply.providers, routes.reply.previous], [[b], [a]]);
  // 别人先改过，就不能照着旧页面改。
  await refused('/regions/CN/reply', { providers: [a], shown: [a], reason }, 'changed_meanwhile');
  // 能交还给服务器设置里的那家，只限服务器自己的区域。
  await refused('/regions/SG/reply', { providers: null, shown: [b], reason }, 'not_own_region');
  await route('CN', 'reply', a);
  assert.equal((await chat(cn, '退回以后的话')).reply, '甲的回复。');
  await ok('/regions/CN/reply', { providers: null, shown: [a], reason }, 200);
  assert.equal((await chat(cn, '交还以后的话')).reply, '自己的回复。');
});

// 回复、朗读和识别都交给同一家，各用一次。启用要先试成功，这里直接写成成功：出问题的是启用以后。
async function everyStep(context: Awaited<ReturnType<typeof setup>>, from: Company) {
  const { engine, ok, region, draft, route, person, chat } = context;
  engine.budget = { ...engine.budget, features: { ...engine.budget.features, transcription: 1_000_000 } };
  await ok('/regions', region());
  const ids: Record<string, string> = {};
  for (const [step, change] of [
    ['reply', {}],
    ['speech', reading],
    ['hearing', {}]
  ] as const) {
    const { id } = await ok('/providers', draft(from, { ...change, name: `${from.name}-${step}`, step }), 201);
    await ok(`/providers/${id}/check`, {}, 202);
    await rows(sql`update admin.provider_checks set taken_at=now(),finished_at=now(),result='{"ok":true}'`);
    await ok(`/providers/${id}/enable`, { reason });
    await route('CN', step, id);
    ids[step] = id;
  }
  const someone = await person('CN');
  const { page } = someone;
  const told = await chat(someone, '今天有点累');
  const crisis = await chat(someone, '我不想活了');
  const { speechReceiver } = (await page('/channels')).body.available;
  assert.equal(
    (await page('/speech', { method: 'PUT', body: { enabled: true, receiver: speechReceiver } })).status,
    204
  );
  // 要有一条能朗读的回复，由服务器设置里那家写。
  await ok('/regions/CN/reply', { providers: null, shown: [ids.reply], reason }, 200);
  const { reply_id } = await chat(someone);
  const ticket = await page(`/speech/${reply_id}`, { method: 'POST' });
  assert.equal(ticket.status, 200, ticket.text);
  const read = await page(`/audio/${ticket.body.id}`);
  const heard = await page('/transcribe', {
    body: new Uint8Array(new Float32Array(1600).buffer),
    headers: { 'Content-Type': 'application/octet-stream' }
  });
  const voices = (await page('/voices')).body.groups;
  const calls = await rows(sql`select purpose,outcome,characters from call_attempts
    where user_id=${someone.id} and purpose in ('speech','transcription') order by purpose`);
  return { told, crisis, read, heard, voices, calls };
}

test('414.5 · 允许的域名启用以后改指内网：发消息、朗读、录音和音色清单都不连过去，试一句也说得出原因', async t => {
  const [own, inside] = [await company(t, '自己'), await company(t, '甲')];
  // 名字是允许的，指向的却是本机的 `inside`。连接用的查询也一样，所以没拦住时会真的连上。
  const name = 'service.example';
  const { lookup } = dns;
  const leads = (host: string) => (host === name ? '127.0.0.1' : host);
  t.mock.method(dns, 'lookup', ((host: string, ...rest: [any]) => lookup(leads(host), ...rest)) as typeof lookup);
  const { lookup: ask } = dns.promises;
  t.mock.method(dns.promises, 'lookup', (host: string, options: any) => ask(leads(host), options));
  const host = inside.host.replace('127.0.0.1', name);
  const named = { ...inside, host, url: `https://${host}/v1` };
  const context = await setup(t, [own, named]);

  const { told, crisis, read, heard, voices, calls } = await everyStep(context, named);
  assert.equal(told.kind, 'safe');
  assert.match(crisis.reply, /12356/);
  assert.deepEqual([read.status, heard.status], [503, 503]);
  assert.deepEqual([voices[0].voices, voices[0].unavailable], [[], true]);
  // 没有发出去，所以不算钱，也不算对方留着一份。
  assert.deepEqual(calls, [
    { purpose: 'speech', outcome: 'cancelled', characters: 0 },
    { purpose: 'transcription', outcome: 'cancelled', characters: null }
  ]);
  const { id } = await context.ok('/providers', context.draft(named, { name: '乙' }), 201);
  assert.deepEqual((({ ok, code }) => [ok, code])((await context.attempt(id)).result), [false, 'INSIDE_ADDRESS']);
  assert.equal(inside.state.connections, 0);
});

test('414.5 · 对方把请求转到别处：不跟过去，用户看到固定提示', async t => {
  const [own, first, other] = [await company(t, '自己'), await company(t, '甲'), await company(t, '别处')];
  first.state.elsewhere = new URL(other.url).origin;
  const { told, crisis, read, heard } = await everyStep(await setup(t, [own, first]), first);
  assert.equal(told.kind, 'safe');
  assert.match(crisis.reply, /12356/);
  assert.deepEqual([read.status, heard.status], [503, 503]);
  assert.ok(first.got.length >= 3);
  assert.equal(other.state.connections, 0);
});

test('414.6 · 求助电话和服务器自己的不同：打电话、绑定和已绑的设备都拒绝，说明现在用不了，什么都不念', async t => {
  const { ok, region } = await setup(t, [await company(t, '自己')]);
  const line = { region: 'CN', phone: '12356' };
  // 服务器录好了自己的求助提示，所以没拦住时是有东西可念的。
  const { folder } = await recordings(t, noticeTexts('CN', line, false));
  const { origin, account, plug } = await deviceLab(t, {
    notices: folder,
    trial: false,
    prepare(engine) {
      engine.support = { region: 'CN', line };
      engine.places = places(engine.db, engine, { hosts: [], home: 'CN' });
    }
  });
  const [home, abroad] = [await account('CN'), await account('SG')];
  // 后台还没设区域的时候绑的。
  const { device } = await abroad.linked();
  await ok('/regions', region('CN'));
  await ok('/regions', region('SG', { phone: '1767' }));

  const look = async ({ request, bind, phone }: typeof home) => {
    const call = new PhoneCall(origin, (await phone()).headers);
    const answer = await call.start();
    const ticket = await request('/devices/tickets', 'POST', { name: '书房', receiver: 'momo', understood: true });
    const linked = await bind((await plug().check()).activation!.code);
    const { address, devices } = await (await request('/devices')).json();
    return {
      call: answer.error ?? answer.type,
      sounds: call.sound.length,
      ticket: ticket.status,
      linked: linked.status,
      address: !!address,
      devices: devices.length
    };
  };
  const refused = { call: 'recording_unavailable', sounds: 0, ticket: 503, linked: 503, address: false, devices: 1 };
  assert.deepEqual(await look(abroad), refused);
  assert.deepEqual(await look(home), { ...refused, call: 'ready', ticket: 201, linked: 201, address: true });

  await device.connect();
  assert.equal((await device.gone()).reason, 'recording_unavailable');
  assert.deepEqual(
    device.said.map(({ type, message }) => message ?? type),
    ['hello', '现在不能用语音，请在手机或网页上打字']
  );
  assert.equal(device.sound.length, 0);
});

// 收到的通知里从哪家换到哪家。
const switches = (messages: string[]) =>
  messages.map(body => /原来：(.*)\n现在：(.*)/.exec(JSON.parse(body).content.text)!.slice(1));

test('512.1、512.5 · 换回复模型和退回都通知值班群，不写原因；没有送到也照样换，并说清楚', async t => {
  const [own, first, second] = [await company(t, '自己'), await company(t, '甲'), await company(t, '乙')];
  const { messages, state, url } = await group(t);
  const send = groupSender({ kind: 'feishu', url });
  const { ops, ok, refused, region, add, route, person, chat } = await setup(t, [own, first, second], {
    oncall: { send }
  });
  await ok('/regions', region('CN', { name: '中国大陆' }));
  const [a, b] = [await add(first), await add(second)];
  const someone = await person('CN');
  const why = '小林说甲一直超时';
  // 换完马上发一条，看是谁答的。
  const change = async (providers: string[] | null, shown: string[] | null) => {
    const { status, body } = await ops('/regions/CN/reply', { body: { providers, shown, reason: why } });
    assert.equal(status, 200);
    return [body.told, (await chat(someone)).reply];
  };
  assert.deepEqual(await change([a], null), [true, '甲的回复。']);
  assert.deepEqual(await change([b], [a]), [true, '乙的回复。']);
  assert.deepEqual(await change([a], [b]), [true, '甲的回复。']);
  assert.deepEqual(await change(null, [a]), [true, '自己的回复。']);
  const file = '服务器 .env 里的设置';
  const [one, other] = [`甲（${first.host}-model）`, `乙（${second.host}-model）`];
  assert.deepEqual(switches(messages), [
    [file, one],
    [one, other],
    [other, one],
    [one, file]
  ]);
  assert.equal(
    JSON.parse(messages[1]!).content.text.replace(/时间：.*\d:\d\d:\d\d$/, '时间'),
    [
      'Momo 值班通知：换了回复模型',
      '区域：中国大陆（CN）',
      `原来：${one}`,
      `现在：${other}`,
      `操作人：${ops.who.name}`,
      '时间'
    ].join('\n')
  );
  const [noted] = (await audit('route_set')).filter(({ operator_name }) => operator_name === ops.who.name).slice(1);
  assert.deepEqual([noted.target, noted.reason], ['CN', why]);
  assert.deepEqual(noted.detail, { step: 'reply', from: ['甲'], to: ['乙'] });

  // 没有换成，或者换的是朗读，就不发。
  messages.length = 0;
  await refused('/regions/CN/reply', { providers: [b], shown: [a], reason }, 'changed_meanwhile');
  await route('CN', 'speech', await add(first, { ...reading, name: '甲的朗读' }));
  assert.equal(messages.length, 0);

  state.answer = { code: 19024 };
  assert.deepEqual(await change([a], null), [false, '甲的回复。']);
  state.silent = true;
  const { timeout } = AbortSignal;
  t.mock.method(AbortSignal, 'timeout', (ms: number) => timeout.call(AbortSignal, ms === 10_000 ? 200 : ms));
  assert.deepEqual(await change([b], [a]), [false, '乙的回复。']);
  assert.equal(messages.length, 2);
});

test('512.1 · 在用的那份改了型号再启用，或者停用，也通知；谁来回复没有变就不发', async t => {
  const [own, first] = [await company(t, '自己'), await company(t, '甲')];
  const { messages, url } = await group(t);
  const send = groupSender({ kind: 'feishu', url });
  const context = await setup(t, [own, first], { oncall: { send } });
  const { ok, region, draft, attempt, add, route, person, chat } = context;
  await ok('/regions', region('CN', { name: '中国大陆' }));
  await ok('/regions', region('SG', { name: '新加坡', phone: '1767' }));
  const id = await add(first);
  await route('CN', 'reply', id);
  await route('SG', 'reply', id);
  const [model, nobody] = [`甲（${first.host}-model）`, '没有，暂时不能回复'];
  assert.deepEqual(switches(messages), [
    ['服务器 .env 里的设置', model],
    [nobody, model]
  ]);
  const edit = async (settings: object) => {
    await ok('/providers', { ...draft(first, { settings }), id, key: undefined }, 200);
    assert.equal((await attempt(id)).result.ok, true);
  };
  messages.length = 0;
  await edit({ model: 'next-model' });
  assert.equal(messages.length, 0);
  assert.deepEqual(await ok(`/providers/${id}/enable`, { reason }, 200), { told: true });
  await chat(await person('CN'));
  assert.equal(first.got.at(-1)!.body.model, 'next-model');
  // 两个区域都用它，写在一条里。
  assert.deepEqual(JSON.parse(messages[0]!).content.text.match(/区域：.*/g), [
    '区域：中国大陆（CN）',
    '区域：新加坡（SG）'
  ]);

  // 只改了资料，或者改的是没有在用的，还是原来那个在回复。
  await edit({ model: 'next-model', retention: '30 天' });
  await ok(`/providers/${id}/enable`, { reason });
  await ok(`/providers/${await add(first, { name: '备用' })}/disable`, { reason });
  assert.equal(messages.length, 1);

  assert.deepEqual(await ok(`/providers/${id}/disable`, { reason }, 200), { told: true });
  assert.deepEqual(await ok(`/providers/${id}/enable`, { reason }, 200), { told: true });
  assert.deepEqual(switches(messages), [
    [model, '甲（next-model）'],
    ['甲（next-model）', nobody],
    [nobody, '甲（next-model）']
  ]);
});

test('512.1 · 没有填值班群也能换，会说没有通知到', async t => {
  const [own, first] = [await company(t, '自己'), await company(t, '甲')];
  const { ok, region, add } = await setup(t, [own, first]);
  await ok('/regions', region());
  const body = { providers: [await add(first)], shown: null, reason };
  assert.deepEqual(await ok('/regions/CN/reply', body, 200), { told: false });
});

// 值班群收到的故障通知，时钟拨快了，一分钟看一次。
async function onDuty(t: TestContext, db: Awaited<ReturnType<typeof setup>>['consoleDb']) {
  await rows(sql`delete from admin.steps`);
  await rows(sql`delete from admin.alerts`);
  const { messages, url } = await group(t);
  const key = randomUUID() + randomUUID();
  await rows(sql`select admin.set_service_key(${key})`);
  const round = watcher({ db, key, send: groupSender({ kind: 'feishu', url }), programs: {} });
  const began = Date.now();
  return async (from: number, to: number) => {
    for (let minute = from; minute <= to; minute++) await round(began + minute * 60_000);
    return messages.map(body => JSON.parse(body).content.text as string);
  };
}

test('412.4、414、511 · 在用的那家密钥解不开或者域名不再允许：没人发消息也通知，重新填好就恢复；没设的和停用的区域不响', async t => {
  const [own, first] = [await company(t, '自己'), await company(t, '甲')];
  const context = await setup(t, [own, first]);
  const { db, consoleDb, engine, regions, ops, ok, region, draft, add, route, person, chat, report } = context;
  const rounds = await onDuty(t, consoleDb);
  await ok('/regions', region());
  for (const code of ['SG', 'JP', 'US']) await ok('/regions', region(code));
  const writer = await add(first);
  await route('CN', 'reply', writer);
  const voice = await add(first, { ...reading, name: '甲-朗读' });
  await route('CN', 'speech', voice);
  // 假的那家不会识别，所以试一句的结果是写进去的。
  const ears = (await ok('/providers', draft(first, { name: '甲-识别', step: 'hearing' }), 201)).id;
  const passed = async () => {
    await ok(`/providers/${ears}/check`, {}, 202);
    await rows(
      sql`update admin.provider_checks set taken_at=now(),finished_at=now(),result='{"ok":true}' where provider=${ears}::uuid`
    );
    await ok(`/providers/${ears}/enable`, { reason });
  };
  await passed();
  await route('CN', 'hearing', ears);
  // 新加坡的那家是有意停用的，日本的朗读谁都不选，美国什么都没设。
  const idle = await add(first, { name: '乙' });
  await route('SG', 'reply', idle);
  await ok(`/providers/${idle}/disable`, { reason }, 200);
  await route('JP', 'speech');
  const someone = await person('CN');
  const ear = listener(someone);
  await ear.agree('minimax/v-2');
  first.got.length = 0;

  const noted = async () =>
    (await rows(sql`select step,service,region,failures from admin.steps order by step`)).map(
      ({ step, service, region, failures }) => [step, service, region, failures].join(' ')
    );
  // 看三次，再等它写完。
  const look = async (now: typeof regions, expected: string[]) => {
    for (let i = 0; i < 3; i++) await now.watch();
    await until(async () => JSON.stringify(await noted()) === JSON.stringify(expected), `${expected}`).catch(async () =>
      assert.deepEqual(await noted(), expected)
    );
  };
  const broken = async () => (await ops('/status')).body.alerts.filter((name: string) => name.startsWith('step_'));
  await look(regions, []);
  assert.deepEqual(await rounds(0, 4), []);

  // 服务器换了密钥。后台里的三家都要重新填，在那之前什么都没有发出去。
  const renewed = randomBytes(32).toString('hex');
  const hosts = [own.host, first.host];
  const after = places(db, engine, { secret: renewed, hosts, home: 'CN' });
  engine.places = after;
  await report({ provider_lock: publicHalf(renewed) });
  await look(after, ['generation external CN 3', 'speech minimax CN 3', 'transcription external CN 3']);
  assert.deepEqual(await broken(), ['step_generation', 'step_speech', 'step_transcription']);
  const told = await rounds(5, 9);
  assert.equal(told.length, 1);
  for (const step of ['生成回复', '朗读', '语音识别'])
    assert.match(told[0]!, new RegExp(`${step}：连续失败（密钥解不开，或者域名不再允许），区域：CN。`));
  // 有人发消息，没有回复的每一条也算。
  assert.equal((await chat(someone)).kind, 'safe');
  await until(async () => (await noted())[0] === 'generation external CN 4', 'counted');
  assert.equal(first.got.length, 0);

  // 一家一家重新填。填好一家，那一步就好了，不用等有人来聊。
  const renew = async (id: string, change: object = {}) => {
    await ok('/providers', { ...draft(first, change), id }, 200);
    await ok(`/providers/${id}/check`, {}, 202);
    await after.check();
    await ok(`/providers/${id}/enable`, { reason });
  };
  await renew(writer);
  await look(after, ['generation external CN 0', 'speech minimax CN 7', 'transcription external CN 7']);
  await renew(voice, { ...reading, name: '甲-朗读' });
  await ok('/providers', { ...draft(first, { name: '甲-识别', step: 'hearing' }), id: ears }, 200);
  await passed();
  await look(after, ['generation external CN 0', 'speech minimax CN 0', 'transcription external CN 0']);
  assert.deepEqual(await broken(), []);
  const over = await rounds(10, 14);
  assert.equal(over.length, 2);
  assert.match(over[1]!, /^Momo 恢复通知\n(- (生成回复|朗读|语音识别)：恢复了，.+\n?){3}$/);
  // 没有停用过，所以以前同意朗读的接着读。
  const { reply, reply_id } = await chat(someone);
  assert.equal(reply, '甲的回复。');
  assert.equal(await ear.read(reply_id), 200);

  // 域名不再允许也一样，改回来就好。对方自己拒绝的不算在这里面，要等真的成功一次。
  const shorter = places(db, engine, { secret: renewed, hosts: [own.host], home: 'CN' });
  await look(shorter, ['generation external CN 3', 'speech minimax CN 3', 'transcription external CN 3']);
  await look(after, ['generation external CN 0', 'speech minimax CN 0', 'transcription external CN 0']);
  first.state.status = 401;
  assert.equal((await chat(someone)).kind, 'safe');
  await look(after, ['generation external CN 1', 'speech minimax CN 0', 'transcription external CN 0']);
});

test('412.2、511 · 对方不认密钥，停用、换上新的、再启用：坏了只说一遍，另一个区域一直好着也不说恢复', async t => {
  const [own, first, second] = [await company(t, '自己'), await company(t, '甲'), await company(t, '乙')];
  const { consoleDb, ok, region, draft, attempt, add, route, person, chat } = await setup(t, [own, first, second]);
  const rounds = await onDuty(t, consoleDb);
  for (const code of ['CN', 'SG']) await ok('/regions', region(code));
  const broken = await add(first);
  await route('SG', 'reply', broken);
  await route('CN', 'reply', await add(second));
  const [there, here] = [await person('SG'), await person('CN')];
  const noted = async (expected: string) =>
    until(async () => {
      const found = await rows(sql`select region,failures from admin.steps where step='generation' order by region`);
      return found.map(({ region, failures }) => `${region} ${failures}`).join() === expected;
    }, expected);
  first.state.status = 401;
  for (let i = 0; i < 4; i++) await chat(there);
  await chat(here);
  await noted('CN 0,SG 4');
  const told = await rounds(0, 4);
  assert.equal(told.length, 1);
  assert.match(told[0]!, /^Momo 故障通知\n- 生成回复：连续失败（对方返回错误，先看密钥和余额），区域：SG。从 /);

  await ok(`/providers/${broken}/disable`, { reason }, 200);
  await noted('CN 0');
  assert.deepEqual(await rounds(5, 9), told);
  first.state.status = 200;
  await ok('/providers', { ...draft(first), id: broken, key: `key-${randomBytes(9).toString('hex')}` }, 200);
  assert.equal((await attempt(broken)).result.ok, true);
  await ok(`/providers/${broken}/enable`, { reason }, 200);
  assert.deepEqual(await rounds(10, 11), told);
  assert.equal((await chat(there)).reply, '甲的回复。');
  await noted('CN 0,SG 0');
  assert.deepEqual(await rounds(12, 16), told);
});

test('512 · 已经在等的消息由原来那家答完', async t => {
  const [own, first, second] = [await company(t, '自己'), await company(t, '甲'), await company(t, '乙')];
  const { ok, region, add, route, person, chat } = await setup(t, [own, first, second]);
  await ok('/regions', region());
  const [a, b] = [await add(first), await add(second)];
  await route('CN', 'reply', a);
  const someone = await person('CN');
  let release = () => {};
  first.state.held = new Promise<void>(resolve => (release = resolve));
  const waiting = await say(someone.page, '第一条');
  await until(async () => first.got.length > 0, 'the first is being written');
  // 第二条也已经收下，还没轮到。
  const next = await say(someone.page, '第二条', waiting.conversation);
  assert.ok(next.sent.status < 300, next.sent.text);
  await route('CN', 'reply', b);
  release();
  const reply = async (client: string) =>
    (await rows(sql`select reply from turns where client_message_id=${client} and state='committed'`))[0]?.reply;
  assert.equal(await until(() => reply(waiting.client), 'first'), '甲的回复。');
  assert.equal(await until(() => reply(next.client), 'second'), '甲的回复。');
  assert.equal((await chat(someone, '第三条')).reply, '乙的回复。');
});

test('512、020 · 有真实用户以后，没评测的模型和别的公司都换不进去；同一家评测过的可以', async t => {
  const [own, first, second] = [await company(t, '自己'), await company(t, '甲'), await company(t, '乙')];
  const context = await setup(t, [own, first, second]);
  const { ok, region, add, route, person, refused, report } = context;
  await ok('/regions', region());
  const [a, b] = [await add(first), await add(second)];
  await person('CN', 'invited');
  const [model, other] = [`${first.host}-model`, `${second.host}-model`];
  await refused('/regions/CN/reply', { providers: [a], shown: null, reason }, 'not_evaluated');
  await report({ evaluated: { CN: [model, other, 'next-model'] } });
  // 原来用的是服务器设置里那家的地址，换成别的地址就是换了公司。
  await refused('/regions/CN/reply', { providers: [a], shown: null, reason }, 'consent_needed');
  await report({
    evaluated: { CN: [model, other, 'next-model'] },
    steps: { reply: { model: 'env-1', address: first.url } }
  });
  await route('CN', 'reply', a);
  await refused('/regions/CN/reply', { providers: [b], shown: [a], reason }, 'consent_needed');

  // 还是同一家公司，数据要存到或算在别的国家，也不行。原来的继续回答。
  await ok('/regions', region('CN', { stored_in: ['CN', 'SG'], computed_in: ['CN', 'SG'] }));
  for (const [name, settings] of [
    ['甲，存在国外', { stored_in: ['SG'] }],
    ['甲，算在国外', { computed_in: ['CN', 'SG'] }]
  ] as const)
    await refused(
      '/regions/CN/reply',
      { providers: [await add(first, { name, settings })], shown: [a], reason },
      'consent_needed'
    );
  assert.equal((await context.chat(await person('CN'))).reply, '甲的回复。');

  // 改公司不能靠先停用再改名绕过去。
  await ok(`/providers/${a}/disable`, { reason }, 200);
  const renamed = context.draft(first, { settings: { company: '丙公司' } });
  await ok('/providers', { ...renamed, id: a, key: undefined }, 200);
  assert.equal((await context.attempt(a)).result.ok, true);
  await refused(`/providers/${a}/enable`, { reason }, 'consent_needed');
  const same = context.draft(first, { settings: { model: 'next-model' } });
  await ok('/providers', { ...same, id: a, key: undefined }, 200);
  assert.equal((await context.attempt(a)).result.ok, true);
  await ok(`/providers/${a}/enable`, { reason }, 200);
});

test('404、512 · 自己注册的人和受邀的一样算真实用户，已经标成测试的账号不算', async t => {
  const [own, first] = [await company(t, '自己'), await company(t, '甲')];
  const { ok, region, add, route, person, refused } = await setup(t, [own, first]);
  await ok('/regions', region());
  const [a, b] = [await add(first), await add(first, { name: '甲二', settings: { model: 'next-model' } })];
  const real = async () => (await rows(sql`select admin.real_people('CN') as real`))[0].real;
  await person('CN');
  const tester = await person('CN', 'open');
  assert.equal(await real(), true);
  await rows(sql`update registrations set tester=true where user_id=${tester.id}`);
  assert.equal(await real(), false);
  await route('CN', 'reply', a);

  // 别的区域有人注册，不影响这里。没记区域的算服务器自己的。
  await person('SG', 'open');
  assert.equal(await real(), false);
  const someone = await person('unknown', 'open');
  assert.equal(await real(), true);
  await refused('/regions/CN/reply', { providers: [b], shown: [a], reason }, 'not_evaluated');
  await rows(sql`update accounts set deleted_at=now() where user_id=${someone.id}`);
  await route('CN', 'reply', b);
});

test('214 · 区域开放要满足条件；邀请码决定注册到哪个区域，没准备好就不收，邀请码还能用', async t => {
  const [own, first] = [await company(t, '自己'), await company(t, '甲')];
  const { ok, region, add, route, refused, signIn, page, report, engine } = await setup(t, [own, first]);
  await setSwitch('registration', true);
  t.after(() => setSwitch('registration', false));
  await ok('/regions', region('RU', { stored_in: ['RU'], computed_in: ['RU'] }));
  await refused('/regions/RU/open', { open: true, reason }, 'server_elsewhere');
  await ok('/regions', region('SG', { phone: undefined, phone_source: undefined, phone_checked: undefined }));
  await refused('/regions/SG/open', { open: true, reason }, 'phone_needed');
  await ok('/regions', region('SG', { phone: '1767' }));
  await refused('/regions/SG/open', { open: true, reason }, 'reply_needed');
  await route('SG', 'reply', await add(first));
  await report({ country: null });
  await refused('/regions/SG/open', { open: true, reason }, 'server_unknown');
  await report();
  const admin = await signIn('admin');
  const invite = (code?: string) => admin('/invitations', { body: { uses: 1, days: 1, region: code } });
  assert.equal((await invite('SG')).body.error, 'region_closed');
  await ok('/regions/SG/open', { open: true, reason });
  const made = await invite('SG');
  assert.equal(made.status, 201, made.text);
  const listed = (await admin('/invitations/regions')).body;
  assert.deepEqual([listed.open, listed.given[made.body.id]], [[{ code: 'SG', name: 'SG' }], 'SG']);

  // 聊天服务每次注册都再看一遍哪个区域准备好了。
  const { chatRoutes } = await import('../../api/dist/chat/routes.js');
  const ready = new Set(['CN']);
  const server = { idleMs: 3_600_000, maxMs: 3_600_000, signup: async () => ready };
  const app = chatRoutes(engine, { local: true, key: 'k'.repeat(48), server }, () => {});
  const join = (invitation: string, user = newName()) =>
    browser(
      app,
      '',
      'chat'
    )('/register', {
      body: {
        invitation,
        user,
        password: 'sample-password',
        birthDate,
        contact: { name: '小林', phone: '13800000000' },
        agreed: true,
        notice: signupNoticeVersion
      }
    });
  const early = await join(made.body.code);
  assert.equal(early.body.error, 'closed', early.text);
  ready.add('SG');
  const user = newName();
  const joined = await join(made.body.code, user);
  assert.equal(joined.status, 201, joined.text);
  assert.equal((await rows(sql`select region from accounts where user_id=${`local:${user}`}`))[0].region, 'SG');
  const home = newName();
  assert.equal((await join((await invite()).body.code, home)).status, 201);
  assert.equal((await rows(sql`select region from accounts where user_id=${`local:${home}`}`))[0].region, 'CN');
  assert.equal((await page()('/register')).body.open, true);
});

// 一个账号这边的朗读：开没开，打开就是同意（音色可以不选），读一条回复。
function listener({ id, page }: { id: string; page: ReturnType<typeof browser> }) {
  const on = async () => (await page('/channels')).body.speech as boolean;
  const agree = async (voice?: string) => {
    if (voice) {
      const { name, description, style, version } = (await page('/conversations')).body.agent;
      const body = { name, description, style, version, voice };
      assert.equal((await page('/agent', { method: 'PUT', body })).status, 200);
    }
    const receiver = (await page('/channels')).body.available.speechReceiver;
    assert.equal((await page('/speech', { method: 'PUT', body: { enabled: true, receiver } })).status, 204);
    assert.equal(await on(), true);
  };
  const read = async (reply: string) => {
    const ticket = await page(`/speech/${reply}`, { method: 'POST' });
    return ticket.status === 200 ? (await page(`/audio/${ticket.body.id}`)).status : ticket.status;
  };
  const open = async () =>
    (await rows(sql`select 1 from audio_requests where user_id=${id} and revoked_at is null`)).length;
  return { on, agree, read, open };
}
const spoken = (from: Company) => from.got.filter(({ path }) => path.endsWith('/t2a_v2')).length;

test('511.6 · 正在朗读时停用，马上停下；再启用也不会接着读，重新打开朗读才读，音色还是原来的，文字照常', async t => {
  const [own, first] = [await company(t, '自己'), await company(t, '甲')];
  const { ok, region, add, route, person, chat } = await setup(t, [own, first]);
  await ok('/regions', region('CN'));
  await ok('/regions', region('SG', { phone: '1767' }));
  const id = await add(first, reading);
  await route('CN', 'speech', id);
  // 另一个区域用同一家公司，是单独登记的一份。
  await route('SG', 'speech', await add(first, { ...reading, name: '甲，另一份' }));
  await route('SG', 'reply', await add(first, { name: '甲，回复' }));
  const people = [await person('CN'), await person('unknown'), await person('SG')];
  const [someone, unknown, abroad] = people.map(listener);
  for (const who of [someone, unknown, abroad]) await who!.agree('minimax/v-2');
  const before = await chat(people[0]!);
  assert.equal(await someone!.read(before.reply_id), 200);

  // 文字已经发出去，声音还没回来，这时候停用。
  const during = await chat(people[0]!, '再说一句', before.conversation);
  first.got.length = 0;
  let release = () => {};
  first.state.held = new Promise<void>(resolve => (release = resolve));
  const listening = someone!.read(during.reply_id);
  await until(async () => spoken(first), 'the text is out');
  await ok(`/providers/${id}/disable`, { reason });
  assert.notEqual(await listening, 200);
  release();
  assert.deepEqual([await someone!.open(), await unknown!.open()], [0, 0]);
  assert.equal((await people[0]!.page('/channels')).body.available.speech, false);
  // 恢复更早的备份时，也照这个来。
  const [{ record }] = await rows(sql`select record from recovery.journal
    where record::jsonb#>>'{data,user_id}'=${people[0]!.id} order by seq desc limit 1`);
  const { speech, speech_target } = JSON.parse(record).data;
  assert.deepEqual([speech, speech_target], [false, null]);

  // 设置没有变，地址也还是同意过的那个。
  await ok(`/providers/${id}/enable`, { reason });
  first.got.length = 0;
  assert.equal((await people[0]!.page('/channels')).body.available.speechReceiver, first.url);
  assert.deepEqual([await someone!.on(), await unknown!.on(), await abroad!.on()], [false, false, true]);
  const after = await chat(people[0]!, '停用以后说的', before.conversation);
  assert.equal(after.kind, 'normal');
  for (const { reply_id } of [before, during, after]) assert.equal(await someone!.read(reply_id), 404);
  assert.equal(spoken(first), 0);
  assert.equal(await abroad!.read((await chat(people[2]!)).reply_id), 200);

  // 网页和手机的开关都只发这一个请求，不用重新选音色。
  await someone!.agree();
  // 同意以前的不补读。
  assert.equal(await someone!.read(after.reply_id), 404);
  const again = await chat(people[0]!, '同意以后说的', before.conversation);
  assert.equal(await someone!.read(again.reply_id), 200);
  assert.equal(first.got.at(-1)!.body.voice_setting.voice_id, 'v-2');
  assert.equal(spoken(first), 2);
  assert.equal(await unknown!.on(), false);
});

test('511.6、406.2 · 换成别家，不同意就不读；先换掉再停用，以前的同意也作废；设置文件里还在用的不受影响', async t => {
  const [own, first, second] = [await company(t, '自己'), await company(t, '甲'), await company(t, '乙')];
  const { ok, region, add, route, person, chat, engine, report } = await setup(t, [own, first, second]);
  await ok('/regions', region());
  const [a, b] = [await add(first, reading), await add(second, reading)];
  const who = await person('CN');
  const someone = listener(who);
  const silent = async () => {
    first.got.length = second.got.length = 0;
    assert.equal(await someone.on(), false);
    assert.equal(await someone.read((await chat(who)).reply_id), 404);
    assert.equal(spoken(first) + spoken(second), 0);
  };
  await route('CN', 'speech', a);
  await someone.agree();
  await route('CN', 'speech', b);
  await silent();
  // 只是换错了又退回来，甲没有停用过，用户对甲的同意还在。
  await route('CN', 'speech', a);
  assert.equal(await someone.on(), true);

  await route('CN', 'speech', b);
  await ok(`/providers/${a}/disable`, { reason });
  await ok(`/providers/${a}/enable`, { reason });
  await route('CN', 'speech', a);
  await silent();

  // 停的是乙，和同意过甲的人无关。
  await someone.agree();
  await ok(`/providers/${b}/disable`, { reason });
  assert.equal(await someone.on(), true);

  // 交还给设置文件，里面填的也是甲：后台那份停了，朗读还是由甲来。
  engine.externalSpeech = [minimaxAt(first.url)];
  engine.channels.speech = true;
  await report({ steps: { speech_minimax: { model: 'speech-1', address: first.url }, speech_aliyun: null } });
  await ok('/regions/CN/speech', { providers: null, shown: [a], reason });
  await ok(`/providers/${a}/disable`, { reason });
  await ok(`/providers/${a}/enable`, { reason });
  assert.equal(await someone.on(), true);
  // 设置文件里没有它了，就作废。
  await report({ steps: { speech_minimax: null, speech_aliyun: null } });
  await ok(`/providers/${a}/disable`, { reason });
  await ok(`/providers/${a}/enable`, { reason });
  await route('CN', 'speech', a);
  await silent();
});

test('511.6 · 停用以前改过地址，再启用时改回来，或者停用那一刻才同意，都要重新同意', async t => {
  const [own, first, second] = [await company(t, '自己'), await company(t, '甲'), await company(t, '乙')];
  const { ok, region, add, draft, attempt, route, person } = await setup(t, [own, first, second]);
  await ok('/regions', region());
  const id = await add(first, reading);
  await route('CN', 'speech', id);
  const who = await person('CN');
  const someone = listener(who);
  await someone.agree();
  // 同一份登记换成另一家的地址。
  const move = async (to: Company) => {
    await ok('/providers', { ...draft(to, { ...reading, name: '朗读' }), id }, 200);
    assert.equal((await attempt(id)).result.ok, true);
    await ok(`/providers/${id}/enable`, { reason });
  };
  await move(second);
  assert.equal(await someone.on(), false);
  // 中间没有停用过，改回来还算数。
  await move(first);
  assert.equal(await someone.on(), true);
  await move(second);
  await ok(`/providers/${id}/disable`, { reason });
  await move(first);
  assert.equal(await someone.on(), false);

  // 停着的时候写进去的同意。原样启用，或者先用别的地址启用、以后再改回来，都不算。
  const starts = [() => ok(`/providers/${id}/enable`, { reason }), () => move(second).then(() => move(first))];
  for (const start of starts) {
    await ok(`/providers/${id}/disable`, { reason });
    await rows(sql`update accounts set speech=true,speech_target=${first.url},speech_version=speech_version+1
      where user_id=${who.id}`);
    await start();
    assert.equal(await someone.on(), false);
  }
});

test('511.6 · 区域还没有设的用户也一样；设置文件给所有人读的时候不受影响', async t => {
  const [own, first] = [await company(t, '自己'), await company(t, '甲')];
  const { ok, region, add, route, person, engine, report } = await setup(t, [own, first]);
  engine.externalSpeech = [minimaxAt(first.url)];
  engine.channels.speech = true;
  await report({ steps: { speech_minimax: { model: 'speech-1', address: first.url }, speech_aliyun: null } });
  const id = await add(first, reading);
  const restart = async () => {
    await ok(`/providers/${id}/disable`, { reason });
    await ok(`/providers/${id}/enable`, { reason });
  };
  const people = [await person('CN'), await person('unknown'), await person('SG')].map(listener);
  for (const { agree } of people) await agree();
  const on = () => Promise.all(people.map(({ on }) => on()));
  await restart();
  assert.deepEqual(await on(), [true, true, true]);

  // 只设了一个区域，它还用设置文件里的，另一个区域的用户从这时起没有人读。停过以后再设，不能接着以前的同意读。
  await ok('/regions', region('CN'));
  await restart();
  await ok('/regions', region('SG', { phone: '1767' }));
  await route('SG', 'speech', id);
  assert.deepEqual(await on(), [true, true, false]);
});

test('511.6 · 有用户的账号正被占着，停用会等，不会因为超过两秒就没停成', async t => {
  const [own, first] = [await company(t, '自己'), await company(t, '甲')];
  const { ok, region, add, route, person } = await setup(t, [own, first]);
  await ok('/regions', region());
  const id = await add(first, reading);
  await route('CN', 'speech', id);
  const who = await person('CN');
  await listener(who).agree();
  let taken = () => {};
  const busy = new Promise<void>(resolve => (taken = resolve));
  const holding = operator.transaction(async tx => {
    await tx.execute(sql`select 1 from accounts where user_id=${who.id} for update`);
    taken();
    await new Promise(resolve => setTimeout(resolve, 3000));
  });
  await busy;
  await ok(`/providers/${id}/disable`, { reason });
  await holding;
  assert.equal(await listener(who).on(), false);
});

test('511.6 · 同意的地址和后台填的写法不同，也认得出是同一家', async () => {
  const [found] = await rows(sql`select admin.host_of('https://API.minimax.cn:443/v1')='https://api.minimax.cn' as port,
    admin.host_of('https://dashscope.aliyuncs.com/compatible-mode/v1')=admin.host_of('https://dashscope.aliyuncs.com/api/v1') as path,
    admin.host_of('http://127.0.0.1:81/v1')=admin.host_of('http://127.0.0.1:82/v1') as other`);
  assert.deepEqual(found, { port: true, path: true, other: false });
});

test('511 · 朗读按区域选，音色列表和同意的对象跟着变；从备份恢复以后全部要重新启用', async t => {
  const [own, first] = [await company(t, '自己'), await company(t, '甲')];
  const { ops, ok, region, add, route, person, regions, chat, signIn } = await setup(t, [own, first]);
  await ok('/regions', region());
  const someone = await person('CN');
  assert.equal((await someone.page('/channels')).body.available.speech, false);
  const id = await add(first, { name: '甲的朗读', ...reading });
  await route('CN', 'speech', id);
  const channels = (await someone.page('/channels')).body;
  assert.equal(channels.available.speech, true, JSON.stringify(channels));
  assert.equal((await someone.page('/voices')).body.groups.length, 1);
  await ok('/regions/CN/speech', { providers: [], shown: [id], reason });
  assert.equal((await someone.page('/channels')).body.available.speech, false);
  await route('CN', 'speech', id);
  await listener(someone).agree();

  await route('CN', 'reply', await add(first));
  assert.equal((await chat(someone)).reply, '甲的回复。');
  await rows(sql`select admin.after_restore()`);
  await regions.check();
  first.got.length = 0;
  assert.equal((await chat(someone, '恢复以后')).kind, 'safe');
  assert.equal(first.got.length, 0);
  assert.equal((await ops('/providers')).status, 401);
  const kept = await rows(sql`select live,draft is not null as draft from admin.providers`);
  assert.ok(kept.every(({ live, draft }) => live === null && draft));
  // 恢复也是停用：朗读重新启用以后，用户要重新同意。
  const again = await signIn('ops');
  assert.equal((await again(`/providers/${id}/enable`, { body: { reason } })).status, 204);
  const { available, speech } = (await someone.page('/channels')).body;
  assert.deepEqual([available.speech, speech], [true, false]);
});

// What `momo.sh reopen` asks the chat service after a restore. The console is as closed as the page until then, so whatever
// only it can put right must not keep the service shut (MOMO-US-508).
test('508.4、511.8 · 在后台配过区域的服务器从备份恢复以后，只能在后台里补的不拦重新开放，平时照样说明；收不到回复的区域查得出来', async t => {
  const first = await company(t, '甲');
  const { ok, region, add, route, regions, signIn } = await setup(t, [await company(t, '自己'), first]);
  await ok('/regions', region('CN', { name: '中国大陆' }));
  const id = await add(first);
  await route('CN', 'reply', id);
  await ok('/regions/CN/open', { open: true, reason });
  const evidence = mkdtempSync(join(tmpdir(), 'momo-evidence-'));
  t.after(() => rmSync(evidence, { recursive: true, force: true }));
  const at = new Date().toISOString();
  const safety = { model: 'qwen3:8b', digest: '0123456789ab' };
  const tested = { passed: true, date: '2026-12-25', decidedBy: '林某', report: '第 1 版', safety };
  const roster = readFileSync(new URL('../../../deploy/server/oncall.example.json', import.meta.url), 'utf8');
  const write = (name: string, text: string) => writeFileSync(join(evidence, name), text);
  for (const name of ['duty.json', 'offsite.json']) write(name, JSON.stringify({ at }));
  write('409.json', JSON.stringify({ ...tested, reply: { model: `${first.host}-model` } }));
  write('oncall.json', roster.replaceAll('待定', '林某'));
  const env = {
    DATABASE_URL: process.env.DATABASE_URL,
    MOMO_PROFILE: 'server',
    MOMO_SESSION_KEY: 'k'.repeat(32),
    MOMO_REPLY_BASE_URL: 'https://models.example/v1',
    MOMO_REPLY_API_KEY: 'not-a-key',
    MOMO_REPLY_MODEL: 'env-1',
    MOMO_SAFETY_PROVIDER: 'local',
    MOMO_SAFETY_BASE_URL: 'http://ollama:11434',
    MOMO_SAFETY_MODEL: safety.model,
    MOMO_OLLAMA_DIGEST: safety.digest,
    MOMO_SUPPORT_REGION: 'CN',
    MOMO_SUPPORT_PHONE: '12356',
    MOMO_SUPPORT_SOURCE: '官网',
    MOMO_SUPPORT_CHECKED: '2026-12-26',
    MOMO_EVIDENCE: evidence,
    MOMO_ONCALL_PLAN: join(evidence, 'oncall.json')
  };
  const { server } = loadConfig(env);
  const gaps = async () => Object.fromEntries(await regionBlockers(server!, regions));
  const check = (...args: string[]) => {
    const program = fileURLToPath(new URL('../../api/dist/signup-check.js', import.meta.url));
    return execFileSync(process.execPath, [program, ...args], { env, encoding: 'utf8' });
  };
  // The question momo.sh puts to the database, word for word.
  const script = readFileSync(new URL('../../../deploy/server/momo.sh', import.meta.url), 'utf8');
  const question = /silent=\$\(psql "\$1" -c "([^"]+)"/.exec(script)![1]!;
  const silent = async () => Object.values((await rows(sql.raw(question)))[0]!)[0];

  assert.deepEqual([await gaps(), await silent()], [{ CN: [] }, null]);
  await rows(sql`select admin.after_restore()`);
  assert.equal(check(), '- 后台里还没有开放这个区域\n- 没有能用的回复供应商\n');
  assert.equal(check('restored'), '');
  assert.equal(await silent(), '中国大陆 CN');
  // Everything else still counts.
  rmSync(join(evidence, 'duty.json'));
  assert.match(check('restored'), /^- 值班群还没有收到过测试通知[^\n]*\n$/);

  const again = await signIn('ops');
  assert.equal((await again(`/providers/${id}/enable`, { body: { reason } })).status, 200);
  assert.equal(await silent(), null);
});
