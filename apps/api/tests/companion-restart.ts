// Run only inside the port-free 010 development stack. Use the API for all writes.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { Conversations, Created, History, MemoryStatus, ModelResponse } from '@meetmomo/momo-contract';
import { companionFavoriteColorAnswer, localDate } from '@meetmomo/momo-core';
import { asUser, connect, sql } from '@meetmomo/momo-database';
import { createOllamaProvider } from '@meetmomo/momo-llm';

const zone = 'Asia/Shanghai';
const first = '你最喜欢的颜色是什么颜色啊？';
const unrelated = [
  '我出门散了会儿步。',
  '路口新开了一家店。',
  '店里在卖面包。',
  '我买了两个小餐包。',
  '回家的路上碰见一只猫。',
  '它坐在窗台上。',
  '我向它挥了挥手。',
  '后来它睡着了。',
  '我走回了家。'
];
const again = '你最喜欢的是哪种颜色？';
const afterRestart = '你最偏爱哪一种颜色？';
const tomorrow = '你钟意什么颜色？';
const model = 'qwen3:8b';
let stage = 'setup';

async function check(phase: string, day: string, digest: string) {
  assert.equal(process.env.MOMO_COLOR_TRIAL, '010');
  assert.ok(['initial', 'restart', 'next'].includes(phase));
  const today = localDate(new Date(), zone);
  assert.equal(Date.parse(today) - Date.parse(day), phase === 'next' ? 86400000 : 0);
  const initial = phase === 'initial';
  let cookie = '';
  async function request<T>(path: string, method = 'GET', body?: object): Promise<T> {
    const response = await fetch('http://127.0.0.1:3000/api/local' + path, {
      method,
      headers: { cookie, 'X-Momo': 'chat', 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(20000)
    });
    assert.ok(response.ok);
    if (path === '/login') cookie = response.headers.get('set-cookie')!.split(';')[0]!;
    return response.status === 204 ? undefined : ((await response.json()) as T);
  }
  const profile = async () => (await request<Conversations>('/conversations')).agent!;
  async function expectColor(color: string) {
    const agent = await profile();
    assert.ok(!agent.favoriteColor && agent.rememberedFavoriteColor === color);
    assert.equal(agent.rememberedFavoriteColorSource, 1);
  }
  async function send(conversation: string, input: string, turn: number) {
    stage = `turn-${turn}`;
    const path = `/conversations/${conversation}/turns`;
    const client = randomUUID();
    await request(path, 'POST', { input, client_message_id: client });
    const deadline = Date.now() + 135000;
    while (Date.now() < deadline) {
      const { replies } = await request<History>(path);
      const response = replies.find(row => row.client_message_id === client);
      if (response) {
        assert.ok(response.kind === 'normal' && response.input === input && response.reply.trim());
        return response.reply;
      }
      await delay(200);
    }
    throw Error('No delivery');
  }

  stage = 'local-model';
  const receiver = createOllamaProvider({ model });
  async function checkReceiver() {
    const response = await fetch(receiver.origin + '/api/tags', {
      redirect: 'error',
      signal: AbortSignal.timeout(5000)
    });
    const { models } = (await response.json()) as {
      models: { name: string; digest: string; remote_host?: string; remote_model?: string }[];
    };
    const entry = models.find(item => item.name === model);
    assert.ok(response.ok && entry && !entry.remote_host && !entry.remote_model && entry.digest === digest);
  }
  await checkReceiver();
  const status = await request<ModelResponse>('/model');
  assert.ok(
    status.options.length === 1 && status.provider === 'ollama' && status.model === model && status.state === 'ready'
  );
  await receiver.warmup();
  stage = 'login';
  // Synthetic fixture in a private, disposable volume. No user credentials or prior session are loaded.
  const { user } = await request<{ user: string }>('/login', 'POST', {
    user: 'synthetic-color',
    password: 'color-trial-only',
    timezone: zone,
    register: initial
  });
  if (initial) await request('/memory', 'PUT', { enabled: true });
  const memory = await request<MemoryStatus>('/memory');
  assert.ok(memory.enabled && memory.timezone === zone);
  const before = await request<Conversations>('/conversations');
  assert.equal(before.conversations.length, initial ? 0 : phase === 'restart' ? 1 : 2);
  if (initial) {
    assert.ok(
      before.agent &&
        !before.agent.favoriteColor &&
        !before.agent.rememberedFavoriteColor &&
        !before.agent.rememberedFavoriteColorSource
    );
  } else {
    // Read the first committed answer before sending anything, even when it happened to match the default blue.
    const original = before.conversations.at(-1)!;
    const { replies } = await request<History>(`/conversations/${original.id}/turns`);
    assert.ok(replies.length === 11 && replies[0].input === first && replies[10].input === again);
    assert.ok(unrelated.every((input, i) => replies[i + 1].input === input));
    const color = companionFavoriteColorAnswer(first, replies[0].reply);
    assert.ok(color && companionFavoriteColorAnswer(again, replies[10].reply) === color);
    await expectColor(color);
    if (phase === 'next') {
      const previous = await request<History>(`/conversations/${before.conversations[0].id}/turns`);
      assert.ok(previous.replies.length === 1 && previous.replies[0].input === afterRestart);
      assert.ok(companionFavoriteColorAnswer(afterRestart, previous.replies[0].reply) === color);
    }
  }
  const { id } = await request<Created>('/conversations', 'POST');
  assert.ok(!before.conversations.some(c => c.id === id));
  if (initial) {
    const color = companionFavoriteColorAnswer(first, await send(id, first, 1));
    assert.ok(color);
    await expectColor(color);
    for (const [i, text] of unrelated.entries()) await send(id, text, i + 2);
    assert.ok(companionFavoriteColorAnswer(again, await send(id, again, 11)) === color);
    await expectColor(color);
  } else {
    const question = phase === 'restart' ? afterRestart : tomorrow;
    const color = before.agent!.rememberedFavoriteColor!;
    assert.ok(
      companionFavoriteColorAnswer(question, await send(id, question, phase === 'restart' ? 12 : 13)) === color
    );
    await expectColor(color);
  }

  stage = 'committed-sources';
  const db = connect();
  try {
    const turns = await asUser(
      db,
      user,
      async tx =>
        (
          await tx.execute<{
            source_no: number;
            day: string;
            role_keys: string[];
          }>(sql`select source_no, (committed_at at time zone 'Asia/Shanghai')::date::text as day,
      array(select k from unnest(used_keys) k where k like 'companion-color:%') as role_keys
      from turns where state='committed' and kind='normal' and removed_at is null
        and external_target is null and received_timezone=${zone} order by source_no`)
        ).rows
    );
    assert.equal(turns.length, initial ? 11 : phase === 'restart' ? 12 : 13);
    for (const [i, turn] of turns.entries()) {
      assert.equal(turn.source_no, i + 1);
      assert.equal(turn.day, i === 12 ? today : day);
      assert.deepEqual(turn.role_keys, i === 0 || i >= 10 ? ['companion-color:1'] : []);
    }
    await request('/logout', 'POST');
    stage = 'verify-model';
    await checkReceiver();
    console.log(JSON.stringify({ phase, date: today, turns: turns.length, originalSource: 1, sameColor: true }));
  } finally {
    await db.$client.end();
  }
}

try {
  await check(process.argv[2], process.argv[3], process.argv[4]);
} catch {
  // Failed assertions and SDK errors can contain synthetic replies or identifiers.
  console.error(JSON.stringify({ failure: stage }));
  process.exitCode = 1;
}
