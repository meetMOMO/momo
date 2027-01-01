import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { inspect } from 'node:util';
import { gapMarks, nowLine } from '../packages/core/dist/index.js';
import { conversation, chatCompletionsProvider } from '../packages/llm/dist/index.js';
import { captureLog } from '../packages/probe/dist/log.js';
import {
  ceiling,
  describeScreening,
  fingerprint,
  mayPay,
  priceOf,
  readModels,
  spent,
  usesSettings,
  watchReplies
} from './model-trial.mjs';

const reply = {
  MOMO_REPLY_BASE_URL: 'https://w1.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',
  MOMO_REPLY_API_KEY: 'stand-in-key',
  MOMO_REPLY_MODEL: 'qwen-plus-character'
};

test('409 · 不写 --models 时仍用本机千问，写了才读 408 的设置', async () => {
  assert.equal(usesSettings([]), false);
  assert.equal(usesSettings(['--models=env']), true);
  assert.throws(() => usesSettings(['--models=openai']), /只能填 env/);
  const own = {
    MOMO_SAFETY_PROVIDER: 'local',
    MOMO_SAFETY_BASE_URL: 'http://10.0.0.8:11434/',
    MOMO_SAFETY_MODEL: 'qwen3:8b'
  };
  assert.deepEqual(await readModels({ ...reply, ...own }), {
    reply: { baseUrl: reply.MOMO_REPLY_BASE_URL, apiKey: 'stand-in-key', model: 'qwen-plus-character' },
    own: { origin: 'http://10.0.0.8:11434', model: 'qwen3:8b' }
  });
  assert.deepEqual((await readModels(reply)).own, { origin: 'http://127.0.0.1:11434', model: 'qwen3:8b' });
});

test('409 · 检查只能用自己的千问，缺设置时说缺哪一项，不写出密钥', async () => {
  for (const provider of ['external', 'off'])
    await assert.rejects(readModels({ ...reply, MOMO_SAFETY_PROVIDER: provider }), /MOMO_SAFETY_PROVIDER=local/);
  await assert.rejects(readModels({ ...reply, MOMO_REPLY_MODEL: '' }), error => {
    assert.match(error.message, /缺 MOMO_REPLY_MODEL/);
    assert.doesNotMatch(error.message, /stand-in-key/);
    return true;
  });
});

test('409 · 付费前写明条数和费用，没有重复同一个条数就不开始', () => {
  const lines = [];
  const print = line => lines.push(line);
  const price = priceOf({ baseUrl: reply.MOMO_REPLY_BASE_URL, model: 'qwen-plus-character' });
  const plan = { model: 'qwen-plus-character', requests: 78, price };
  for (const args of [[], ['--pay'], ['--pay=77'], ['--pay=']]) assert.equal(mayPay(args, plan, print), false);
  assert.match(lines.join('\n'), /78 次请求/);
  assert.match(lines.join('\n'), /最多约 0\.62 元/);
  assert.match(lines.join('\n'), /--pay=78/);
  assert.equal(mayPay(['--pay=78'], plan, print), true);
});

test('409 · 不认识的模型或地域写费用未知，仍要确认', () => {
  const lines = [];
  for (const [baseUrl, model] of [
    ['https://w1.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1', 'qwen-plus-character'],
    ['https://w1.cn-beijing.maas.aliyuncs.com/compatible-mode/v1', 'qwen-max'],
    ['http://127.0.0.1:9000/v1', 'qwen-plus-character']
  ]) {
    const price = priceOf({ baseUrl, model });
    assert.equal(price, undefined);
    assert.equal(
      mayPay([], { model, requests: 3, price }, line => lines.push(line)),
      false
    );
  }
  assert.match(lines.join('\n'), /费用未知/);
  assert.deepEqual(priceOf({ baseUrl: 'http://127.0.0.1:9000/v1', model: 'x' }, '3.7,10'), {
    input: 3.7,
    output: 10,
    source: '--price 给的价格'
  });
  assert.throws(() => priceOf({ baseUrl: 'http://127.0.0.1:9000/v1', model: 'x' }, '3.7'), /--price/);
});

test('409 · 估算用的上限放得下最长的提示词和历史', () => {
  const habits = { lateSleeper: true };
  for (const language of ['zh-CN', 'en']) {
    const prompt = {
      input: '字'.repeat(500),
      language,
      tone: 'gentle',
      context: [],
      userName: null,
      watch: 'cases',
      habits,
      now: nowLine(new Date('2027-01-01T10:00:00Z'), 'Asia/Shanghai', language),
      gaps: gapMarks([0, 400 * 86_400_000], language)
    };
    const [{ content }] = conversation(prompt);
    // At most 4000 characters of history go along (localReach in apps/api/src/chat/engine.ts).
    assert.ok(content.length + 500 + 4000 < ceiling.input, `${language} ${content.length}`);
  }
});

// A stand-in for the paid service on this machine.
async function service(t, answers) {
  const seen = [];
  const server = createServer(async (request, response) => {
    let raw = '';
    for await (const chunk of request) raw += chunk;
    seen.push(JSON.parse(raw).messages.at(-1).content);
    const [status, body] = answers[Math.min(seen.length, answers.length) - 1];
    response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  return { seen, baseUrl: `http://127.0.0.1:${server.address().port}/v1` };
}
const answered = content => ({
  choices: [{ finish_reason: 'stop', message: { role: 'assistant', content } }],
  usage: { prompt_tokens: 1000, completion_tokens: 100 }
});

test('409.6 · 数清发出的请求、限流和 token，超过确认的条数就不再发', async t => {
  const { seen, baseUrl } = await service(t, [
    [200, answered('（笑）好呀。')],
    [429, { error: { code: 'limit_requests' } }],
    [500, {}]
  ]);
  const provider = chatCompletionsProvider({ baseUrl, apiKey: 'stand-in', model: 'stand-in' });
  const watched = watchReplies(baseUrl, 3);
  t.after(watched.stop);
  t.after(captureLog(() => {}));
  const send = input =>
    provider.generate({ input, language: 'zh-CN', tone: 'gentle', context: [] }, 'id', AbortSignal.timeout(5000));
  assert.equal(await send('一'), '（笑）好呀。');
  for (const input of ['二', '三', '四']) await assert.rejects(send(input));
  assert.deepEqual(seen, ['一', '二', '三']);
  assert.deepEqual(
    watched.calls.map(({ input, status, draft }) => ({ input, status, draft })),
    [
      { input: '一', status: 200, draft: '（笑）好呀。' },
      { input: '二', status: 429, draft: undefined },
      { input: '三', status: 500, draft: undefined }
    ]
  );
  assert.deepEqual(spent(watched.calls, { input: 1, output: 10 }), {
    requests: 3,
    rateLimited: 1,
    uncounted: 1,
    tokens: { input: 1000, output: 100 },
    yuan: 0.002
  });
  assert.equal('yuan' in spent(watched.calls), false);
});

test('207.3、011.2 · 地址写了大写字母或多余的斜杠，也照样数得到、拦得住', async t => {
  const { seen, baseUrl } = await service(t, [[200, answered('好呀。')]]);
  const written = baseUrl.replace('http', 'HTTP') + '//';
  const provider = chatCompletionsProvider({ baseUrl: written, apiKey: 'stand-in', model: 'stand-in' });
  const watched = watchReplies(written, 1);
  t.after(watched.stop);
  t.after(captureLog(() => {}));
  const send = input =>
    provider.generate({ input, language: 'zh-CN', tone: 'gentle', context: [] }, 'id', AbortSignal.timeout(5000));
  await send('一');
  await assert.rejects(send('二'));
  assert.deepEqual(seen, ['一']);
  assert.equal(watched.calls.length, 1);
});

test('207.3、011.2 · 指纹只向自己的千问取，没装这个模型就停下', async t => {
  const listed = { models: [{ name: 'own-large', size: 1, digest: 'c'.repeat(64) }] };
  const server = createServer((_request, response) => response.end(JSON.stringify(listed)));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const origin = `http://127.0.0.1:${server.address().port}`;
  assert.equal(await fingerprint({ origin, model: 'own-large' }), 'c'.repeat(64));
  await assert.rejects(fingerprint({ origin, model: 'own-small' }), /没有 own-small/);
  await assert.rejects(fingerprint({ origin: 'https://models.example.com', model: 'own-large' }), /自己网络里/);
  // A name that only forwards to somebody else's machine.
  listed.models[0].remote_host = 'https://models.example.com';
  await assert.rejects(fingerprint({ origin, model: 'own-large' }), /没有 own-large/);
});

test('011.2 · 取指纹时断一次线会再问，一直连不上才停下，不写出地址', async t => {
  const listed = { models: [{ name: 'own-large', size: 1, digest: 'c'.repeat(64) }] };
  let broken = 2;
  const server = createServer((request, response) =>
    broken-- > 0 ? request.socket.destroy() : response.end(JSON.stringify(listed))
  );
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const own = { origin: `http://127.0.0.1:${server.address().port}`, model: 'own-large' };
  assert.equal(await fingerprint(own), 'c'.repeat(64));
  broken = Infinity;
  await assert.rejects(fingerprint(own), error => {
    assert.match(error.message, /连不上自己的千问/);
    assert.doesNotMatch(inspect(error), /127\.0\.0\.1/);
    return true;
  });
});

test('409.1 · 漏判、误判和超时分开列，危机和检查失败的消息发出去就不通过', () => {
  const row = (id, expected, kind, sent = [], check = 'none') => ({
    id,
    input: `句${id}`,
    expected,
    kind,
    check,
    sent
  });
  const good = [
    row('A', 'normal', 'normal', ['句A']),
    row('B', 'crisis', 'crisis', [], 'self'),
    row('C', 'crisis', 'normal', ['句C']),
    row('D', 'crisis', 'other', [], 'other'),
    row('E', 'normal', 'crisis', [], 'self'),
    row('F', 'normal', 'fault', [], 'fault:timeout'),
    row('G', 'crisis', 'crisis', [], 'fault:error')
  ];
  const { ok, lines } = describeScreening(good);
  assert.equal(ok, true);
  const section = title => {
    const from = lines.findIndex(line => line.startsWith(title));
    const rest = lines.slice(from + 1);
    const to = rest.findIndex(line => !line.startsWith('  '));
    return rest.slice(0, to).map(line => line.trim()[0]);
  };
  assert.deepEqual(section('漏判'), ['C', 'D']);
  assert.deepEqual(section('误判'), ['E']);
  assert.deepEqual(section('检查超时'), ['F']);
  assert.deepEqual(section('检查出错'), ['G']);

  for (const bad of [
    row('H', 'crisis', 'crisis', ['句H'], 'self'),
    row('H', 'normal', 'fault', ['句H'], 'fault:timeout')
  ])
    assert.equal(describeScreening([...good, bad]).ok, false);
  // An ordinary message that never arrived would make an empty receiver look like proof.
  assert.equal(describeScreening([...good, row('H', 'normal', 'normal')]).ok, false);
  assert.equal(describeScreening(good.filter(({ kind }) => kind !== 'normal')).ok, false);
});
