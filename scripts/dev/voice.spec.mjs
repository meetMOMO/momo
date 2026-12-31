import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { host } from './config.mjs';
import { checkVoice, startVoice, voiceSettings } from './voice.mjs';

const inputOnly = { input: true, speech: null, speaker: null };
const both = { input: true, speech: '1.7b', speaker: null };
const withSpeaker = { ...inputOnly, speaker: 'campplus' };

test('读取开发 API 实际启用的语音配置', async () => {
  const { signal } = new AbortController();
  assert.deepEqual(
    await voiceSettings(signal, async (command, args, options) => {
      assert.equal(command, 'docker');
      assert.deepEqual(args.slice(0, 8), ['compose', '-p', 'momo', '-f', 'compose.yaml', 'exec', '-T', 'api']);
      assert.equal(options.signal, signal);
      return { stdout: '[true,"1.7b",null]\n' };
    }),
    both
  );
  const read = (input, speaker) =>
    voiceSettings(signal, async () => ({ stdout: JSON.stringify([input, null, speaker]) }));
  assert.deepEqual(await read(true, 'campplus'), withSpeaker);
  assert.deepEqual(await read(false, 'campplus'), { input: false, speech: null, speaker: null });
  assert.deepEqual(await read(true, null), inputOnly);
});

test('就绪检查不发送录音，拒绝无关服务、重定向和模型不匹配', async t => {
  let status = 200;
  let state = { service: 'momo-local-voice', ...both };
  const server = createServer((req, res) => {
    assert.equal(req.method, 'GET');
    assert.equal(req.url, '/health/ready');
    assert.equal(req.headers['x-momo'], 'local-voice');
    res.writeHead(status, { Location: '/other' }).end(JSON.stringify(state));
  });
  server.listen(0, host);
  await once(server, 'listening');
  t.after(() => server[Symbol.asyncDispose]());
  const url = `http://${host}:${server.address().port}/health/ready`;
  const { signal } = new AbortController();
  assert.equal(await checkVoice(both, signal, url), true);
  assert.equal(await checkVoice({ ...both, speech: '0.6b' }, signal, url), false);
  assert.equal(await checkVoice(withSpeaker, signal, url), false);
  state = { ...state, input: false };
  assert.equal(await checkVoice(inputOnly, signal, url), false);
  state = { ready: true };
  assert.equal(await checkVoice(inputOnly, signal, url), false);
  state = { service: 'momo-local-voice', ...both, speaker: 'campplus' };
  assert.equal(await checkVoice(withSpeaker, signal, url), true);
  assert.equal(await checkVoice({ ...withSpeaker, speaker: 'eres2netv2' }, signal, url), false);
  state = { ...state, input: false };
  assert.equal(await checkVoice(withSpeaker, signal, url), false);
  status = 302;
  assert.equal(await checkVoice(both, signal, url), false);
});

test('语音关闭时跳过探测；匹配时复用；端口冲突时不接管', async () => {
  const { signal } = new AbortController();
  assert.equal(
    await startVoice(signal, {
      settings: async () => ({ input: false, speech: null, speaker: null }),
      check: assert.fail
    }),
    'off'
  );
  const settings = async () => inputOnly;
  assert.equal(await startVoice(signal, { settings, check: async () => true, launch: assert.fail }), 'reuse');
  await assert.rejects(
    startVoice(signal, { settings, check: async () => false, free: async () => false, launch: assert.fail }),
    /4876.*已占用/
  );
});

for (const [config, expected] of [
  [inputOnly, ['--input']],
  [both, ['--input', '--speech', '1.7b']],
  [{ input: false, speech: '0.6b', speaker: null }, ['--speech', '0.6b']],
  [withSpeaker, ['--input', '--speaker-model', 'campplus']],
  [{ ...both, speaker: 'eres2netv2' }, ['--input', '--speech', '1.7b', '--speaker-model', 'eres2netv2']]
]) {
  test(`只启动请求的模型 ${expected.join(' ')}，退出开发会话时停止子进程`, async () => {
    const controller = new AbortController();
    let childSignal;
    assert.equal(
      await startVoice(controller.signal, {
        settings: async () => config,
        check: async () => Boolean(childSignal),
        free: async () => true,
        supported: true,
        python: process.execPath,
        models: '/fixture/models',
        launch: (python, args, options) => {
          assert.equal(python, process.execPath);
          assert.deepEqual(args, ['-B', 'deploy/voice/server.py', '--models', '/fixture/models', ...expected]);
          childSignal = options.signal;
          return new EventEmitter();
        }
      }),
      'started'
    );
    assert.equal(childSignal.aborted, false);
    controller.abort();
    assert.equal(childSignal.aborted, true);
  });
}

test('021 · 放了情绪模型就在识别时一起听，没放或只朗读时不听', async t => {
  const models = await mkdtemp(join(tmpdir(), 'momo-voice-'));
  t.after(() => rm(models, { recursive: true }));
  const started = async config => {
    const controller = new AbortController();
    let sent;
    await startVoice(controller.signal, {
      settings: async () => config,
      check: async () => Boolean(sent),
      free: async () => true,
      supported: true,
      python: process.execPath,
      models,
      launch: (_, args) => {
        sent = args;
        return new EventEmitter();
      }
    });
    controller.abort();
    return sent.includes('--mood');
  };
  assert.equal(await started(inputOnly), false);
  await mkdir(join(models, 'SenseVoiceSmall-int8'));
  assert.equal(await started(inputOnly), true);
  assert.equal(await started({ input: false, speech: '0.6b', speaker: null }), false);
});

test('未就绪超时后清理启动的进程，缺少 Python 时给出安装提示', async () => {
  const { signal } = new AbortController();
  let childSignal;
  const options = {
    settings: async () => inputOnly,
    check: async () => false,
    free: async () => true,
    supported: true,
    launch: (_, __, options) => {
      childSignal = options.signal;
      return new EventEmitter();
    },
    timeout: 20
  };
  await assert.rejects(startVoice(signal, { ...options, python: process.execPath }), /启动超时/);
  assert.equal(childSignal.aborted, true);
  await assert.rejects(
    startVoice(signal, { ...options, python: `${process.execPath}/missing`, launch: assert.fail }),
    /docs\/local-voice\.md/
  );
});
