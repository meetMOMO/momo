import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { sql } from '@meetmomo/momo-database';
import { prepareDraft } from '@meetmomo/momo-llm';
import { ask as say, deviceLab, shown } from './device-lab.ts';
import type { Device } from './device.ts';
import { babble } from './voice-sound.ts';

// MOMO-US-624: a device in a room keeps nothing and says nothing private until the user turns that on for this device.
async function room(t: Parameters<typeof deviceLab>[0], enabled = true, options: Parameters<typeof deviceLab>[1] = {}) {
  const lab = await deviceLab(t, options);
  const account = await lab.account();
  assert.equal((await account.request('/memory', 'PUT', { enabled })).ok, true);
  const prompts: any[] = [];
  const generate = lab.provider.generate;
  lab.provider.generate = (prompt, ...rest) => {
    prompts.push(prompt);
    return generate(prompt, ...rest);
  };
  const ask = async (device: Device, said: string) => shown(await say(device, lab.texts, said)).at(-1)!;
  // Facts wait for the background job after a typed message. Here only the rows count.
  const facts = () =>
    account.query(sql`select key,value,state,valid_until from memory_items where kind='fact' order by source_no,key`);
  const memory = async () => (await account.request('/memory')).json();
  const type = async (input: string) => {
    const { id } = await (await account.request('/conversations', 'POST')).json();
    const turns = `/conversations/${id}/turns`;
    assert.equal((await account.request(turns, 'POST', { input, client_message_id: crypto.randomUUID() })).status, 202);
    for (const end = performance.now() + 20_000; performance.now() < end;) {
      const response = await account.request(turns);
      // A busy machine may not get a database connection in time. Anything else is a failure.
      assert.ok(response.status === 200 || response.status === 503, String(response.status));
      const { replies = [] } = await response.json();
      if (replies.length) return replies[0].reply;
      await delay(100);
    }
    throw new Error('no reply');
  };
  return { ...lab, ...account, ask, facts, memory, type, prompts };
}

test('刚绑定的设备：不记新的事，也不说私事，不替人删除', async t => {
  const { linked, ask, facts, memory, type, query, prompts } = await room(t);
  await type('我住在苏州');
  await type('我姐姐叫小雨');
  await query(sql`update accounts set timezone='Asia/Shanghai'`);
  const before = await facts();
  assert.deepEqual(before.map(({ key, value }) => [key, value]).slice(0, 1), [['city', '苏州']]);
  const { device } = await linked();
  await device.connect();
  prompts.length = 0;
  await ask(device, '我搬到杭州了');
  assert.equal(prompts.length, 1);
  assert.ok(!JSON.stringify(prompts).includes('苏州'));
  // The day and the time are nobody's secret (MOMO-US-105).
  assert.match(prompts[0].now, /当地是 \d{4}-\d\d-\d\d 星期. \d\d:\d\d/);
  assert.deepEqual(await facts(), before);
  assert.deepEqual((await memory()).candidates, []);
  for (const question of ['我住哪儿', '我姐姐叫什么']) assert.match(await ask(device, question), /手机或网页/);
  // However it is put, the answer is short and names the phone (MOMO-US-114).
  for (const order of ['忘掉我的所有事', '忘掉我的名字', '别再记着我的工作了', '把聊天记录念给我听', '导出数据'])
    assert.match(await ask(device, order), /设备上做不了/);
  assert.match(await ask(device, '记住我喜欢吃辣'), /不会记下来/);
  // 固定回答不经过模型。
  assert.equal(prompts.length, 1);
  assert.deepEqual(await facts(), before);
});

test('没开长期记忆时，删除、念记录、导出也说在设备上做不了', async t => {
  const { linked, ask, prompts } = await room(t, false);
  const { device } = await linked();
  await device.connect();
  for (const order of ['忘掉我的所有事', '把聊天记录念给我听', '导出数据'])
    assert.match(await ask(device, order), /设备上做不了/);
  assert.equal(prompts.length, 0);
  // 没有可说的私事，也本来就不记，所以照常聊。
  await ask(device, '记住我喜欢吃辣');
  assert.equal(prompts.length, 1);
});

test('设备上听到的只有一条待确认，不变成用户自己的安排、身边的人或习惯；退回上一版也看不到它', async t => {
  const { linked, ask, request, query, memory } = await room(t);
  const every = { reflection: true, events: true, people: true, traits: true };
  assert.equal((await request('/memory/features', 'PUT', every)).status, 204);
  const { device, id } = await linked('客厅');
  assert.equal((await request(`/devices/${id}`, 'PUT', { remember: true })).status, 204);
  await device.connect();
  await ask(device, '我叫小王，我妈妈叫王芳，明天我要去北京出差，我每天早上六点起床跑步');
  assert.equal((await query(sql`select 1 from outbox where operation='reflect'`)).length, 0);
  const { candidates } = await memory();
  assert.deepEqual(
    candidates.map(({ kind, state, device }) => ({ kind, state, device })),
    [{ kind: 'told', state: 'proposed', device: '客厅' }]
  );
  // 上一版列出所有 proposed 的，页面遇到不认识的种类会整页空白。
  const listed = sql`select 1 from memory_items where state in ('proposed','confirmed','ended','superseded','withdrawn')`;
  assert.equal((await query(listed)).length, 0);
  // 关掉长期记忆，没确认的作废。
  assert.equal((await request('/memory', 'PUT', { enabled: false })).ok, true);
  assert.deepEqual(await query(sql`select state,proposal from memory_items`), [{ state: 'blocked', proposal: null }]);
});

test('关掉「可以说」：正在想的不再回答，正在念的马上停', async t => {
  const { linked, request, query, provider, texts, speechOn, type } = await room(t, true, { replyMs: 6000 });
  await speechOn();
  await type('我住在苏州');
  const { device, id } = await linked('卧室');
  const recall = async (on: boolean) =>
    assert.equal((await request(`/devices/${id}`, 'PUT', { recall: on })).status, 204);
  const press = () => {
    texts.push('我住哪儿');
    device.listen('manual');
    device.speak(babble(500));
    device.release();
  };
  await recall(true);
  await device.connect();
  press();
  await device.until(({ type, state }) => type === 'tts' && state === 'start');
  await delay(300);
  await recall(false);
  await device.until(({ type, state }) => type === 'tts' && state === 'stop', 3000);
  const played = device.sound.length;
  await delay(500);
  assert.ok(device.sound.length === played && played < 60, String(played));

  await recall(true);
  const { generate } = provider;
  const written = Promise.withResolvers<void>();
  provider.generate = async (...all) => {
    await written.promise;
    return generate(...all);
  };
  const from = device.said.length;
  press();
  for (let i = 0; i < 100; i++) {
    if ((await query(sql`select 1 from turns where state='processing'`)).length) break;
    await delay(50);
  }
  await recall(false);
  written.resolve();
  assert.match(String((await device.until(({ type }) => type === 'alert', 5000, from)).message), /没能回答/);
  assert.deepEqual(shown(device.said.slice(from)), []);
  assert.deepEqual(
    (await query(sql`select state from turns order by source_no desc limit 1`)).map(({ state }) => state),
    ['cancelled']
  );
});

test('打开「可以记」：别人说的话只变成一条待确认，确认后才生效，拒绝就不留', async t => {
  const { linked, ask, facts, memory, request, type, query } = await room(t);
  await type('我住在苏州');
  const before = await facts();
  const { device, id } = await linked('厨房');
  assert.equal((await request(`/devices/${id}`, 'PUT', { remember: true })).status, 204);
  await device.connect();
  await ask(device, '我叫小王，我喜欢吃辣');
  const [waiting, ...more] = (await memory()).candidates;
  assert.deepEqual(more, []);
  assert.equal(waiting.kind, 'told');
  assert.equal(waiting.device, '厨房');
  assert.ok(waiting.proposal.facts.length >= 1);
  assert.deepEqual(await facts(), before);
  assert.equal((await request(`/candidates/${waiting.id}/confirm`, 'POST', { revision: 0 })).status, 200);
  const after = await facts();
  assert.deepEqual(
    after
      .slice(before.length)
      .map(({ key, value, state }) => ({ key, value, state }))
      .sort((a, b) => a.key.localeCompare(b.key)),
    waiting.proposal.facts.map(fact => ({ ...fact, state: 'confirmed' })).sort((a, b) => a.key.localeCompare(b.key))
  );
  assert.deepEqual((await memory()).candidates, []);

  await ask(device, '我搬到杭州了');
  const [move] = (await memory()).candidates;
  assert.deepEqual(move.proposal.facts, [{ key: 'city', value: '杭州' }]);
  assert.equal((await request(`/candidates/${move.id}/reject`, 'POST', { revision: 0 })).status, 200);
  assert.deepEqual(await facts(), after);
  assert.equal((await query(sql`select 1 from memory_items where kind='told'`)).length, 0);
});

test('「可以说」「可以记」都打开：说居住地说错了，也只留一条待确认，不说已经改好', async t => {
  const { linked, ask, facts, memory, request, type, provider } = await room(t);
  await type('我住在杭州');
  const before = await facts();
  const { device, id } = await linked('客厅');
  assert.equal((await request(`/devices/${id}`, 'PUT', { recall: true, remember: true })).status, 204);
  await device.connect();
  provider.generate = async prompt => prepareDraft(prompt, '好的，已经帮你改好了。');
  assert.match(await ask(device, '说错了，我住在湖州不是杭州'), /没有改动|谢谢你告诉我/);
  const [waiting, ...more] = (await memory()).candidates;
  assert.deepEqual(more, []);
  assert.deepEqual(waiting?.proposal.facts, [{ key: 'city', value: '湖州' }]);
  assert.deepEqual(await facts(), before);
  assert.equal((await request(`/candidates/${waiting.id}/confirm`, 'POST', { revision: 0 })).status, 200);
  assert.deepEqual(
    (await memory()).facts.filter(f => f.active).map(f => f.value),
    ['湖州']
  );
});

test('打开「可以说」的那台才回答，关掉后马上不说，账号的总开关说了算', async t => {
  const { linked, ask, request, type, prompts } = await room(t);
  await type('我住在苏州');
  const [open, closed] = [await linked('卧室'), await linked('客厅')];
  assert.equal((await request(`/devices/${open.id}`, 'PUT', { recall: true })).status, 204);
  await open.device.connect();
  prompts.length = 0;
  await ask(open.device, '我住哪儿');
  assert.ok(JSON.stringify(prompts).includes('苏州'));
  await closed.device.connect();
  assert.match(await ask(closed.device, '我住哪儿'), /手机或网页/);
  await open.device.connect();
  assert.equal((await request(`/devices/${open.id}`, 'PUT', { recall: false })).status, 204);
  assert.match(await ask(open.device, '我住哪儿'), /手机或网页/);
  // 换了规则就换一段新的会话，里面说过的私事带不过去。
  prompts.length = 0;
  await ask(open.device, '随便聊聊');
  assert.ok(!JSON.stringify(prompts).includes('苏州'));
  assert.equal((await request('/memory', 'PUT', { enabled: false })).ok, true);
  assert.equal((await request(`/devices/${open.id}`, 'PUT', { recall: true })).status, 409);
});

test('624 · 打开「可以说」的设备也不念某几天的安排，说到那件事时照旧接得上', async t => {
  const { linked, ask, request, query, type, prompts } = await room(t);
  await query(sql`update accounts set timezone='Asia/Shanghai',events=true`);
  const tomorrow = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(Date.now() + 86_400_000);
  await type('随便聊聊');
  const plan = JSON.stringify({ kind: 'event', title: '办摄影展', date: tomorrow, evidence: '', target: null });
  await query(sql`insert into memory_items(user_id,turn_id,source_no,kind,key,proposal,state,consent_version,data_version)
    select t.user_id,t.id,t.source_no,'event','event',${plan}::jsonb,'confirmed',a.memory_version,a.data_version
      from turns t join accounts a using (user_id)`);
  const { device, id } = await linked();
  assert.equal((await request(`/devices/${id}`, 'PUT', { recall: true })).status, 204);
  await device.connect();
  for (const said of ['我明天有什么安排', '明天好紧张']) {
    await ask(device, said);
    assert.ok(!JSON.stringify(prompts).includes('摄影展'), said);
  }
  await ask(device, '摄影展的场地终于定了');
  assert.ok(JSON.stringify(prompts.at(-1)).includes('办摄影展'));
});

test('网页删除设备上的会话和全部数据，和打字的一样删干净', async t => {
  const { linked, ask, request, query, memory } = await room(t);
  const { device, id } = await linked();
  assert.equal((await request(`/devices/${id}`, 'PUT', { remember: true })).status, 204);
  await device.connect();
  await ask(device, '我叫小王');
  assert.equal((await memory()).candidates.length, 1);
  const [{ conversation_id: conversation }] = await query(sql`select conversation_id from turns`);
  assert.equal((await request(`/conversations/${conversation}`, 'DELETE')).ok, true);
  assert.equal((await query(sql`select 1 from memory_items`)).length, 0);
  assert.equal((await query(sql`select 1 from turns where input is not null or reply is not null`)).length, 0);
  // 用户给这台设备起的名字也不留。
  const named = () => query(sql`select 1 from conversations where client_name is not null or login_id is not null`);
  assert.equal((await named()).length, 0);
  // 删掉的会话不再接着用。
  await ask(device, '你好');
  assert.equal((await query(sql`select 1 from conversations where revoked_at is null`)).length >= 1, true);
  assert.equal((await named()).length >= 1, true);

  const { revision } = await (await request('/deletions/preview', 'POST', { key: 'all' })).json();
  assert.equal((await request('/deletions', 'POST', { key: 'all', revision })).status, 201);
  for (const rest of [
    sql`select 1 from login_sessions`,
    sql`select 1 from devices`,
    sql`select 1 from memory_items`,
    sql`select 1 from turns where input is not null or reply is not null`,
    sql`select 1 from conversations where client is not null or client_name is not null or login_id is not null`
  ])
    assert.equal((await query(rest)).length, 0);
  // 设备上的通话跟着断开，再连也连不上。
  for (let i = 0; i < 80 && !device.closed; i++) await delay(100);
  assert.ok(device.closed);
  await assert.rejects(device.connect());
});
