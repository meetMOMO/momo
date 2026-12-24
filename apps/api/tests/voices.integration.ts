import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { chmod, cp, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from '@meetmomo/momo-database';
import { billedCharacters } from '@meetmomo/momo-llm';
import { captureLog } from '@meetmomo/momo-probe/log';
import { bailian, bailianAt, json, minimax, minimaxAt, speechKey, speechLab, wav } from './speech-fixture.ts';

// MOMO-US-411: two services offer voices, the account hears samples and picks one.
async function setup(t: TestContext) {
  const [first, second] = [await minimax(t), await bailian(t)];
  const lab = await speechLab(t, minimaxAt(first.url), bailianAt(second.url));
  async function account() {
    const chat = await lab.account();
    const profile = async () => (await (await chat.request('/conversations')).json()).agent;
    const pick = async (voice: string, speechReceiver?: string) => {
      const { name, description, style, version } = await profile();
      return chat.request('/agent', 'PUT', { name, description, style, version, voice, speechReceiver });
    };
    const sample = (voice: string) => chat.request('/voices/sample', 'POST', { voice });
    return { ...chat, profile, pick, sample, voices: () => chat.request('/voices') };
  }
  return { ...lab, account, first, second };
}
const cherry = 'aliyun/Cherry';

test('411.2 · 列出两家的音色和各自的接收地址，指出正在用的；没有外部朗读时没有列表', async t => {
  const { connect, engine, account, first, second } = await setup(t);
  const chat = await account();
  const { selected, groups } = await (await chat.voices()).json();
  assert.equal(selected, 'minimax/one');
  assert.deepEqual(
    groups.map(({ service, receiver }) => [service, receiver]),
    [
      ['minimax', first.url],
      ['aliyun', second.url]
    ]
  );
  assert.deepEqual(groups[0].voices[2], { id: 'minimax/three', name: 'three', language: 'en' });
  assert.ok(groups[1].voices.some(({ id }) => id === cherry));
  assert.ok(!JSON.stringify(groups).includes(speechKey));
  const small = await chat.request('/voices', 'GET', undefined, undefined, { 'Accept-Encoding': 'gzip' });
  assert.equal(small.headers.get('content-encoding'), 'gzip');
  assert.ok((await small.arrayBuffer()).byteLength < JSON.stringify(groups).length / 2);
  // Looking costs nothing and sends nothing.
  assert.deepEqual([first.calls, second.calls], [[], []]);
  connect();
  engine.localSpeech = '1.7b';
  assert.equal((await chat.voices()).status, 404);
  assert.equal((await chat.sample(cherry)).status, 404);
});

test('411.3 · 试听只发固定的一句话，每个音色只合成一次，不算把聊天内容发出去', async t => {
  const { account, first, second, usage } = await setup(t);
  const lines: string[] = [];
  t.after(captureLog((_, line) => lines.push(line)));
  const [chat, other] = [await account(), await account()];
  await chat.send('用户原话：今天散步');
  const before = await usage('characters/speech/aliyun');
  // Nobody has to turn reading aloud on, and two people listening at once share one recording.
  const heard = await Promise.all([chat.sample(cherry), other.sample(cherry), chat.sample(cherry)]);
  for (const response of heard) {
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'audio/wav');
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), wav);
  }
  const text = '你好，我是 Momo。今天过得怎么样？';
  assert.deepEqual(
    second.calls.map(({ body }) => body),
    [{ model: 'qwen3-tts-flash', input: { text, voice: 'Cherry' } }]
  );
  assert.equal(await usage('characters/speech/aliyun'), before + billedCharacters(text));
  await (await chat.sample('minimax/three')).arrayBuffer();
  assert.equal(first.calls[0].body.text, 'Hi, I am Momo. How was your day today?');
  assert.equal((await chat.channels()).speech, false);
  assert.ok(!JSON.stringify([lines, first.calls, second.calls]).includes('今天散步'));

  // The deletion page names who was sent what the user said. A sample is not that.
  const { revision } = await (await chat.request('/deletions/preview', 'POST', { key: 'all' })).json();
  const receipt = await (await chat.request('/deletions', 'POST', { key: 'all', revision })).json();
  const progress = await chat.request(`/deletions/${receipt.id}/status`, 'POST', {
    user: chat.user,
    proof: receipt.proof
  });
  assert.equal((await progress.json()).retained, undefined);
  // A login that ended hears nothing, not even a sample that is already there.
  assert.equal((await chat.sample(cherry)).status, 401);
});

test('411.3 · 试听失败可以再试，编造的音色不发请求，最多用掉当天一半的字数', async t => {
  const { connect, account, first, second, usage } = await setup(t);
  const chat = await account();
  for (const voice of ['aliyun/Nobody', 'minimax/nobody']) assert.equal((await chat.sample(voice)).status, 404);
  assert.equal((await chat.sample('Serena')).status, 400);
  assert.deepEqual([first.calls, second.calls], [[], []]);
  second.state.answer = res => json(res, { code: 'Throttling' }, 429);
  assert.equal((await chat.sample(cherry)).status, 503);
  second.state.answer = undefined;
  assert.equal((await chat.sample(cherry)).status, 200);
  assert.equal(second.calls.length, 2);

  const used = await usage('characters/speech/aliyun');
  const reading = billedCharacters('你好，我是 Momo。今天过得怎么样？');
  connect(minimaxAt(first.url), bailianAt(second.url, 2 * (used + reading) - 1));
  assert.equal((await chat.sample('aliyun/Serena')).status, 409);
  // What was made before is still there. A reply may use the rest of the day.
  assert.equal((await chat.sample(cherry)).status, 200);
  assert.equal(second.calls.length, 2);
  await chat.pick(cherry);
  await chat.toggle(true, second.url);
  assert.equal(await chat.hear((await chat.send('今天散步')).reply_id), 200);
});

const files = async (folder: string) =>
  (await readdir(folder, { recursive: true, withFileTypes: true }))
    .filter(entry => entry.isFile())
    .map(entry => join(entry.parentPath, entry.name).slice(folder.length + 1))
    .sort();
test('411.3 · 试听存成声音文件，重启后和换一台服务器都不再合成', async t => {
  const { connect, restart, engine, account, first, second, usage } = await setup(t);
  const place = await mkdtemp(join(tmpdir(), 'momo-samples-'));
  t.after(() => rm(place, { recursive: true, force: true }));
  const folder = (engine.sampleFolder = join(place, 'here'));
  const chat = await account();
  const listen = async (voice: string) => {
    const response = await chat.sample(voice);
    assert.equal(response.status, 200);
    return Buffer.from(await response.arrayBuffer());
  };
  for (const voice of [cherry, 'minimax/three']) assert.deepEqual(await listen(voice), wav);
  assert.deepEqual(await files(folder), [
    'aliyun/qwen3-tts-flash/wav-24k-v1/芊悦 - Cherry.wav',
    'minimax/speech-test/wav-24k-v1/three - three.wav'
  ]);
  assert.deepEqual(await readFile(join(folder, 'aliyun/qwen3-tts-flash/wav-24k-v1/芊悦 - Cherry.wav')), wav);

  // Another machine gets the folder. Nothing is asked for or charged, even with the day's characters used up.
  engine.sampleFolder = join(place, 'there');
  await cp(folder, engine.sampleFolder, { recursive: true });
  connect(minimaxAt(first.url, 1), bailianAt(second.url, 1));
  const spent = await usage('characters/speech/aliyun');
  restart();
  for (const voice of [cherry, 'minimax/three']) assert.deepEqual(await listen(voice), wav);
  assert.deepEqual([first.calls.length, second.calls.length], [1, 1]);
  assert.equal(await usage('characters/speech/aliyun'), spent);
  assert.equal((await chat.sample('aliyun/Serena')).status, 409);
});

test('411.3 · 文件坏了就重新合成，存不进去也照样能听', async t => {
  const { restart, engine, account, second } = await setup(t);
  const lines: string[] = [];
  t.after(captureLog((_, line) => lines.push(line)));
  const place = await mkdtemp(join(tmpdir(), 'momo-samples-'));
  t.after(async () => {
    await chmod(place, 0o700);
    await rm(place, { recursive: true, force: true });
  });
  engine.sampleFolder = place;
  const chat = await account();
  const file = join(place, 'aliyun/qwen3-tts-flash/wav-24k-v1/芊悦 - Cherry.wav');
  assert.equal((await chat.sample(cherry)).status, 200);
  await writeFile(file, 'not a sound');
  restart();
  assert.deepEqual(Buffer.from(await (await chat.sample(cherry)).arrayBuffer()), wav);
  assert.equal(second.calls.length, 2);
  assert.deepEqual(await readFile(file), wav);

  await chmod(place, 0o500);
  engine.sampleFolder = join(place, 'closed');
  restart();
  assert.equal((await chat.sample(cherry)).status, 200);
  assert.equal(second.calls.length, 3);
  assert.ok(lines.some(line => line.includes('voice_sample_not_kept')));
  assert.ok(!lines.some(line => line.includes(place)));
});

test('411.4 · 同一家换音色，朗读不中断，下一条就用新的', async t => {
  const { account, first } = await setup(t);
  const chat = await account();
  await chat.toggle(true, first.url);
  await chat.hear((await chat.send('今天散步')).reply_id);
  assert.equal((await chat.pick('minimax/three')).status, 200);
  assert.equal((await chat.channels()).speech, true);
  await chat.hear((await chat.send('又去散步了')).reply_id);
  assert.deepEqual(
    first.calls.map(({ body }) => body.voice_setting.voice_id),
    ['one', 'three']
  );
  assert.equal((await (await chat.voices()).json()).selected, 'minimax/three');
});

test('411.5 · 换到另一家时要带上看到的地址，之后只发给新的一家；没带就关掉朗读', async t => {
  const { account, first, second } = await setup(t);
  const chat = await account();
  await chat.toggle(true, first.url);
  const old = await chat.send('今天散步');
  const ticket = await (await chat.issue(old.reply_id)).json();
  assert.equal((await chat.pick(cherry, second.url)).status, 200);
  const { available, speech } = await chat.channels();
  assert.deepEqual([available.speechService, available.speechReceiver, speech], ['aliyun', second.url, true]);
  // The reply was sent to be read by the first service. Neither may have it now.
  assert.equal((await chat.request(`/audio/${ticket.id}`)).status, 404);
  assert.equal(await chat.hear(old.reply_id), 404);
  const reply = await chat.send('又去散步了');
  assert.equal(await chat.hear(reply.reply_id), 200);
  assert.deepEqual([first.calls.length, second.calls.length], [0, 1]);
  assert.equal(second.calls[0].body.input.text, reply.reply);
  assert.equal(second.calls[0].authorization, `Bearer ${speechKey}`);
  assert.deepEqual(
    (await chat.ledger()).map(({ version, outcome }) => [version, outcome]),
    [['aliyun/qwen3-tts-flash/wav-24k-v1', 'success']]
  );

  // Back again, without saying where or with the wrong address: the voice changes and nothing is sent.
  for (const shown of [undefined, second.url]) {
    assert.equal((await chat.pick('minimax/two', shown)).status, 200);
    assert.equal((await chat.channels()).speech, false);
    assert.deepEqual(await chat.query(sql`select speech,speech_target from accounts`), [
      { speech: false, speech_target: null }
    ]);
    assert.equal(await chat.hear((await chat.send('走远了')).reply_id), 404);
    await chat.pick(cherry);
    assert.equal((await chat.toggle(true, first.url)).status, 409);
    assert.equal((await chat.toggle(true, second.url)).status, 204);
  }
  assert.deepEqual([first.calls.length, second.calls.length], [0, 1]);
});

test('411.5 · 运营者撤掉一家后，选过它的账号回到默认音色，朗读先关着', async t => {
  const { connect, account, first, second } = await setup(t);
  const chat = await account();
  await chat.pick(cherry);
  await chat.toggle(true, second.url);
  connect(minimaxAt(first.url));
  const { available, speech } = await chat.channels();
  assert.deepEqual([available.speechService, speech], ['minimax', false]);
  assert.equal(await chat.hear((await chat.send('今天散步')).reply_id), 404);
  assert.deepEqual([first.calls, second.calls], [[], []]);
  // The rest of the profile can still be edited with the voice that is gone.
  const { version } = await chat.profile();
  const renamed = { name: '小满', description: '', style: '', version, voice: cherry };
  assert.equal((await chat.request('/agent', 'PUT', renamed)).status, 200);
});

test('411.6 · 一家读不到音色时另一家照常能挑，再打开时重新读取', async t => {
  const { account, first } = await setup(t);
  const chat = await account();
  first.state.list = res => json(res, { base_resp: { status_code: 1004 } });
  const { groups } = await (await chat.voices()).json();
  assert.deepEqual([groups[0].unavailable, groups[0].voices, groups[1].unavailable], [true, [], undefined]);
  assert.equal((await chat.pick(cherry)).status, 200);
  first.state.list = undefined;
  const again = await (await chat.voices()).json();
  assert.deepEqual([again.groups[0].unavailable, again.groups[0].voices[0].id], [undefined, 'minimax/one']);
});

test('411.7 · 不存在的音色存不进去，原来的不变', async t => {
  const { account } = await setup(t);
  const chat = await account();
  assert.equal((await chat.pick(cherry)).status, 200);
  for (const voice of ['aliyun/Nobody', 'minimax/nobody', 'openai/alloy', 'Cherry'])
    assert.equal((await chat.pick(voice)).status, 400, voice);
  assert.equal((await chat.profile()).voice, cherry);
});
