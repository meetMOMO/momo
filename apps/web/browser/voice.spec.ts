import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import {
  active,
  button,
  completeEnrollment,
  draft,
  released,
  setup,
  signal,
  start,
  workerReady
} from './voice-fixture.ts';
import { started } from './conversations.ts';
import { problems, toast } from './overlays.ts';

test.use({ locale: 'zh-CN', viewport: { width: 360, height: 730 } });

test('303 · 结束长录音后直接发送，立即显示完整回复并可回听录音和查看识别文字', async ({ page }) => {
  const state = await setup(page);
  state.transcribe = async () => ({ json: { text: '录音里的识别文字' } });
  await button(page, '录音').click();
  await expect.poll(() => workerReady(page)).toBe(true);
  // The manual recorder joins sixteen 512 ms segments into a single 8.192 s recording.
  for (let i = 0; i < 16; i++) await signal(page, 'segment');
  await button(page, '结束录音').click();
  await expect.poll(() => state.posts.map(post => post.input)).toEqual(['录音里的识别文字']);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByText('识别文字：录音里的识别文字')).toBeVisible();
  await expect(page.getByText('0:00 / 0:08')).toBeVisible();
  // Once metadata arrives, the reply must stay complete even as playback advances.
  const reply = page.locator('.reply-row p');
  expect(await reply.textContent()).toBe('已接收');
  await button(page, '回听我的录音').click();
  await expect.poll(async () => Number(await page.getByLabel('录音进度').inputValue())).toBeGreaterThan(0);
  await button(page, '暂停录音').click();
  expect(await reply.textContent()).toBe('已接收');
  await released(page);
});

test('开发测试会话使用本机朗读，播放新回复并且不会再次朗读已播放回复', async ({ page }) => {
  await page.addInitScript(() => {
    const browser = window as any;
    const NativeAudio = window.Audio;
    browser.Audio = class extends NativeAudio {
      constructor(...args) {
        super(...args);
        browser.beforeSpeech = document.querySelector('.reply-row p')?.textContent;
        this.addEventListener('ended', () => (browser.speechEnded = true));
      }
      override async play() {
        await super.play();
        const pauseHalfway = () => {
          if (this.currentTime < this.duration / 2) return requestAnimationFrame(pauseHalfway);
          this.pause();
          browser.resumeSpeech = () => super.play();
        };
        requestAnimationFrame(pauseHalfway);
      }
    };
    window.addEventListener('momo-speech-sample', () => (browser.speechPlayable = true));
  });
  await setup(page, ['first'], true);
  await button(page, '会话与设置').click();
  await button(page, '智能体设置').click();
  await expect(page.getByRole('checkbox', { name: '本机自动朗读新回复' })).toBeChecked();
  await button(page, '关闭设置').click();
  await page.getByRole('textbox', { name: '消息' }).fill('你好');
  await button(page, '发送').click();
  await expect.poll(() => page.evaluate(() => (window as any).speechPlayable)).toBe(true);
  expect(await page.evaluate(() => (window as any).beforeSpeech)).toBe('已');
  await page.waitForFunction(() => !!(window as any).resumeSpeech, undefined, { timeout: 5000 });
  await expect(page.locator('.reply-row p')).toHaveText('已接');
  await page.evaluate(() => (window as any).resumeSpeech());
  await expect.poll(() => page.evaluate(() => (window as any).speechEnded)).toBe(true);
  await expect(page.locator('.reply-row p')).toHaveText('已接收');
  await expect(button(page, '朗读回复')).toHaveCount(0);
});

test('朗读跟随 AI 音频进度逐字显示，停止或失败时补全回复', async ({ page }) => {
  await page.addInitScript(() => {
    const browser = window as any;
    browser.Audio = class extends window.Audio {
      override async play() {
        // Advance the media clock independently of the time spent waiting for speech.
        browser.advanceSpeech = (currentTime: number, duration: number) => {
          Object.defineProperties(this, {
            currentTime: { configurable: true, value: currentTime },
            duration: { configurable: true, value: duration }
          });
          this.dispatchEvent(new Event('timeupdate'));
        };
      }
    };
  });
  const state = await setup(page, ['first'], true);
  state.reply = '👋🏽今天想聊点什么';
  const send = async () => {
    await page.getByRole('textbox', { name: '消息' }).fill('你好');
    await button(page, '发送').click();
  };
  const advance = (time: number, duration: number) =>
    page.evaluate(([t, d]) => (window as any).advanceSpeech(t, d), [time, duration]);
  await expect(button(page, '录音')).toBeVisible();
  await send();
  await page.waitForFunction(() => !!(window as any).advanceSpeech);
  const reply = page.locator('.reply-row p').first();
  await expect(reply).toHaveText('👋🏽');
  await expect(reply).toHaveAttribute('aria-label', state.reply);
  await advance(0.5, Infinity);
  await expect(reply).toHaveText('👋🏽今');
  // A late duration should change the pace without jumping from two to four characters.
  await advance(0.5, 1);
  await expect(reply).toHaveText('👋🏽今');
  await advance(0.75, 1);
  await expect(reply).toHaveText('👋🏽今天想聊');
  await button(page, '停止朗读').click();
  await expect(reply).toHaveText(state.reply);
  // The second speech ticket is unavailable.
  await send();
  await expect(toast(page, '语音暂不可用')).toBeVisible();
  await expect(page.locator('.reply-row p')).toHaveText([state.reply, state.reply]);
});

test('304 · 电话图标启动连续对话，多个片段分别直接发送，挂断结束收音', async ({ page }) => {
  const state = await setup(page);
  await button(page, '连续对话').click();
  await expect.poll(() => workerReady(page)).toBe(true);
  await signal(page, 'segment');
  await expect.poll(() => state.posts.map(post => post.input)).toEqual(['第1段']);
  await signal(page, 'segment');
  await expect.poll(() => state.posts.map(post => post.input)).toEqual(['第1段', '第2段']);
  await button(page, '挂断').click();
  await released(page);
});

test('021 · 听起来的情绪只跟着说出来的那句发出，识别服务没给就不带，打字也不带', async ({ page }) => {
  const state = await setup(page);
  const heard = [{ text: '没事', mood: 'sad' }, { text: '我到家了' }];
  state.transcribe = async index => ({ json: heard[index - 1]! });
  await button(page, '连续对话').click();
  await expect.poll(() => active(page)).toBe('live');
  for (const count of [1, 2]) {
    await signal(page, 'segment');
    await expect.poll(() => state.posts.length).toBe(count);
  }
  await draft(page).fill('打字消息');
  await button(page, '发送').click();
  await expect.poll(() => state.posts.length).toBe(3);
  expect(state.posts.map(({ input, mood }) => [input, mood])).toEqual([
    ['没事', 'sad'],
    ['我到家了', undefined],
    ['打字消息', undefined]
  ]);
});

test('015.4 · 连续对话里说「不聊了」，收到告别后自己停止收音，不再转写后面的声音', async ({ page }) => {
  const state = await setup(page);
  await start(page);
  await signal(page, 'segment');
  await expect.poll(() => state.posts.length).toBe(1);
  await expect(page.getByText('已接收')).toBeVisible();
  expect(await active(page)).toBe('live');
  state.leaving = true;
  await signal(page, 'segment');
  await released(page);
  await expect(button(page, '连续对话')).toBeVisible();
  await expect(problems(page)).toHaveCount(0);
  // 之前的告别不影响再打一次。
  state.leaving = false;
  await start(page);
  await signal(page, 'segment');
  await expect.poll(() => state.posts.length).toBe(3);
  expect(await active(page)).toBe('live');
});

test('306 · pinned local model embeddings are requested before ASR and rejected speech is never transcribed', async ({
  page
}) => {
  const state = await setup(page, ['first'], false, { speakerModel: 'campplus' });
  await button(page, '会话与设置').click();
  await page.getByRole('checkbox', { name: '只听我的声音' }).check();
  await completeEnrollment(page);
  expect(state.speakerEmbeddings).toBe(3);
  await start(page);
  await expect(page.getByText('通话中')).toBeVisible();

  state.speakerMatch = false;
  await signal(page, 'speech');
  await expect.poll(() => state.speakerEmbeddings).toBe(4);
  await expect(page.getByText('这段声音未通过本机声纹验证，已丢弃，请重说')).toBeVisible();
  expect(state.asr).toHaveLength(0);
  expect(state.posts).toHaveLength(0);

  state.speakerMatch = true;
  await signal(page, 'speech');
  await expect.poll(() => state.posts.map(post => post.input)).toEqual(['第1段']);
  expect(state.flow).toEqual(['speaker', 'speaker', 'speaker', 'speaker', 'speaker', 'transcribe']);
  await button(page, '挂断').click();
  await released(page);
});

test('306 · 声纹验证默认关闭，开启后显示本机录入流程', async ({ page }) => {
  await setup(page, ['first'], false, { speakerModel: 'eres2netv2' });
  await button(page, '会话与设置').click();
  const toggle = page.getByRole('checkbox', { name: '只听我的声音' });
  await expect(toggle).toBeVisible();
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await expect(page.getByText('请确认你同意录入自己的声音')).toBeVisible();
  await expect(page.getByText('已完成 0/3 段')).toBeVisible();
  const identity = page.getByRole('checkbox', { name: '记录新声纹' });
  await expect(identity).not.toBeChecked();
  await page.getByRole('checkbox', { name: '我已确认在场参与者同意记录其声音，并理解只保存在本机。' }).check();
  await identity.click();
  await expect(identity).toBeChecked();
  await expect(page.getByText('旁人声音才会形成待确认候选')).toBeVisible();
  await expect(button(page, '连续对话')).toBeDisabled();
});

test('连续对话可在后台继续，侧栏标记通话，新通话接管麦克风', async ({ page }) => {
  const state = await setup(page, ['second', 'first']);
  const openConversation = async (name: 1 | 2) => {
    await button(page, '会话与设置').click();
    await button(page, started(name)).click();
    await expect(page).toHaveURL(new RegExp(`/local/${name === 1 ? 'first' : 'second'}$`));
  };

  await button(page, '连续对话').click();
  await expect.poll(() => workerReady(page)).toBe(true);
  await page.evaluate(() => {
    const browser = window as any;
    browser.firstTrack = browser.track;
    browser.firstWorker = browser.worker;
  });
  await signal(page, 'segment');
  await expect.poll(() => state.postConversations).toEqual(['first']);
  await openConversation(2);
  await button(page, '会话与设置').click();
  await expect(page.getByTitle('通话中')).toHaveCount(1);
  await button(page, started(2)).click();
  expect(await active(page)).toBe('live');

  // The active call receives another segment while the other transcript is open.
  await signal(page, 'segment');
  await expect.poll(() => state.postConversations).toEqual(['first', 'first']);
  await expect(page.getByText('识别文字：第2段')).toBeHidden();
  await openConversation(1);
  await expect(button(page, '挂断')).toBeVisible();
  await expect(page.getByText('识别文字：第2段')).toBeVisible();

  await openConversation(2);
  await button(page, '连续对话').click();
  await button(page, '会话与设置').click();
  await expect(page.getByTitle('通话中')).toHaveCount(1);
  await button(page, started(2)).click();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const browser = window as any;
        return (
          browser.firstTrack.readyState === 'ended' &&
          browser.track !== browser.firstTrack &&
          browser.track.readyState === 'live' &&
          browser.worker !== browser.firstWorker &&
          typeof browser.worker.onmessage === 'function'
        );
      })
    )
    .toBe(true);
  await signal(page, 'segment');
  await expect.poll(() => state.postConversations).toEqual(['first', 'first', 'second']);
  await expect.poll(() => state.posts.map(post => post.input)).toEqual(['第1段', '第2段', '第3段']);
  await button(page, '挂断').click();
  await released(page);
  await button(page, '会话与设置').click();
  await expect(page.getByTitle('通话中')).toHaveCount(0);
});

test('303/304 · 等待渠道状态及关闭时均不申请麦克风，使用中撤权立即停止', async ({ page }) => {
  const channels = Promise.withResolvers<void>();
  const state = await setup(page, ['first'], false, { input: false, channelsReady: channels.promise });
  const disabled = async () => {
    for (const name of ['录音', '连续对话']) {
      await expect(button(page, name)).toBeDisabled();
      await button(page, name).evaluate((el: HTMLButtonElement) => el.click());
    }
    expect(await page.evaluate(() => (window as any).count)).toBe(0);
    expect(state.asr).toHaveLength(0);
  };
  await disabled();
  const loaded = page.waitForEvent('requestfinished', request => request.url().endsWith('/channels'));
  channels.resolve();
  await loaded;
  await disabled();

  state.input = true;
  await start(page);
  const late = Promise.withResolvers<void>();
  state.transcribe = async () => {
    await late.promise;
    return { json: { text: '已撤权' } };
  };
  await signal(page, 'segment');
  await expect.poll(() => state.asr.length).toBe(1);
  state.input = false;
  await released(page);
  late.resolve();
  await expect(button(page, '连续对话')).toBeDisabled();
  expect(state.posts).toHaveLength(0);
});

for (const mode of ['录音', '连续对话'] as const) {
  const manual = mode === '录音';
  const id = manual ? '303' : '304';
  test(id + ' · 等待授权时取消，迟到的麦克风授权不能恢复收音', async ({ page }) => {
    const state = await setup(page);
    await draft(page).fill('还没发');
    await page.evaluate(() => ((window as any).deferMic = true));
    await button(page, mode).click();
    await page.waitForFunction(() => !!(window as any).grant);
    await button(page, manual ? '取消录音' : '挂断').click();
    await page.evaluate(() => (window as any).grant());
    await released(page);
    await expect(button(page, mode)).toBeEnabled();
    await expect(draft(page)).toHaveValue('还没发');
    expect(state.asr).toHaveLength(0);
    expect(state.posts).toHaveLength(0);
  });

  test(id + ' · 拒绝和撤销麦克风权限、设备不支持和检测器故障都保留打字功能', async ({ page }) => {
    const state = await setup(page);
    await draft(page).fill('可以打字');
    await page.evaluate(() => ((window as any).denied = true));
    await button(page, mode).click();
    await expect(page.getByText('麦克风不可用')).toBeVisible();
    await page.evaluate(() => ((window as any).denied = false));
    await start(page, mode);
    await page.evaluate(() => (window as any).track.dispatchEvent(new Event('ended')));
    await released(page);
    await expect(page.getByText('麦克风不可用')).toBeVisible();
    await page.evaluate(() => {
      const browser = window as any;
      browser.supported = browser.AudioWorkletNode;
      browser.AudioWorkletNode = undefined;
    });
    await button(page, mode).click();
    await expect(page.getByText('浏览器不支持录音')).toBeVisible();
    await page.evaluate(() => {
      const browser = window as any;
      browser.AudioWorkletNode = browser.supported;
      browser.Worker = class {
        constructor() {
          throw new DOMException('', 'NotSupportedError');
        }
      };
    });
    await button(page, mode).click();
    await expect(page.getByText('语音检测不可用')).toBeVisible();
    expect(await page.evaluate(() => (window as any).count)).toBe(2);
    expect(state.asr).toHaveLength(0);
    await expect(draft(page)).toHaveValue('可以打字');
    await button(page, '发送').click();
    await expect.poll(() => state.posts.map(p => p.input)).toEqual(['可以打字']);
  });

  test(id + ' · 转写服务离线、超时和 2001 字转写均关麦，不重试或截断发送', async ({ page }) => {
    const state = await setup(page);
    await draft(page).fill('保留');
    for (const [status, notice] of [
      [503, '语音识别失败'],
      [504, '语音识别超时'],
      [200, '识别文字超过 2000 字']
    ] as const) {
      state.transcribe = async () => ({ status, json: { text: '字'.repeat(2001) } });
      await start(page, mode);
      await signal(page, 'segment');
      if (manual) await button(page, '结束录音').click();
      await expect(page.getByText(notice)).toBeVisible();
      await released(page);
      await expect(draft(page)).toHaveValue('保留');
    }
    expect(state.asr).toHaveLength(3);
    expect(state.posts).toHaveLength(0);
    await button(page, '发送').click();
    await expect.poll(() => state.posts.map(p => p.input)).toEqual(['保留']);
  });
}

test('303 · 收音中取消即丢弃，结束后转写期间也可取消，迟到结果不发送', async ({ page }) => {
  const state = await setup(page);
  await draft(page).fill('原有草稿');
  await start(page, '录音');
  await signal(page, 'segment');
  await button(page, '取消录音').click();
  await released(page);
  expect(state.asr).toHaveLength(0);

  const late = Promise.withResolvers<void>();
  state.transcribe = async () => {
    await late.promise;
    return { json: { text: '不要发送' } };
  };
  await start(page, '录音');
  await signal(page, 'segment');
  await button(page, '结束录音').click();
  await released(page);
  await expect.poll(() => state.asr.length).toBe(1);
  await expect(page.getByText('识别中', { exact: true })).toBeVisible();
  await button(page, '取消录音').click();
  late.resolve();
  await expect(button(page, '录音')).toBeEnabled();
  await expect(draft(page)).toHaveValue('原有草稿');
  expect(state.posts).toHaveLength(0);
});

test('303 · 转写中继续编辑草稿，恰好 2000 字的转写原样独立发送', async ({ page }) => {
  const state = await setup(page);
  const text = '语'.repeat(2000);
  const ready = Promise.withResolvers<void>();
  state.transcribe = async () => {
    await ready.promise;
    return { json: { text } };
  };
  await draft(page).fill('我的');
  await start(page, '录音');
  await signal(page, 'segment');
  await button(page, '结束录音').click();
  await expect.poll(() => state.asr.length).toBe(1);
  await released(page);
  await draft(page).fill('我的草稿');
  ready.resolve();
  await expect.poll(() => state.posts.map(p => p.input)).toEqual([text]);
  await expect(draft(page)).toHaveValue('我的草稿');
});

test('304 · 逆序返回时仍按发言顺序发送，重复结束事件不重复转写，首轮回复不阻塞后续发送', async ({ page }) => {
  const state = await setup(page);
  state.accepted = false;
  const first = Promise.withResolvers<void>();
  state.transcribe = async index => {
    if (index === 1) await first.promise;
    return { json: { text: '第' + index + '段' } };
  };
  await draft(page).fill('保留');
  await start(page);
  await signal(page, 'segment');
  await expect.poll(() => state.asr.length).toBe(1);
  const second = page.waitForEvent('requestfinished', request => request.url().endsWith('/transcribe'));
  await signal(page, 'duplicate');
  await signal(page, 'segment');
  await second;
  expect(state.posts).toHaveLength(0);
  first.resolve();
  await expect.poll(() => state.posts.map(p => p.input)).toEqual(['第1段', '第2段']);
  expect(state.asr).toHaveLength(2);
  expect(new Set(state.posts.map(post => post.client_message_id)).size).toBe(2);
  state.replies = state.posts.map((post, i) => ({
    ...post,
    conversation: 'first',
    reply_id: 'r' + i,
    reply: '回复' + i,
    kind: 'normal'
  }));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('.reply-row p')).toHaveText(['回复0', '回复1']);
  await expect(draft(page)).toHaveValue('保留');
  await button(page, '挂断').click();
  await released(page);
});

for (const action of ['静音', '挂断'] as const) {
  test('304 · ' + action + '时丢弃队列与迟到的转写，重新收音只发送新片段', async ({ page }) => {
    const state = await setup(page);
    const late = Promise.withResolvers<void>();
    state.transcribe = async index => {
      if (index === 1) await late.promise;
      return { json: { text: '第' + index + '段' } };
    };
    await draft(page).fill('未发送');
    await start(page);
    await signal(page, 'segment');
    await signal(page, 'segment');
    await expect.poll(() => state.asr.length).toBe(2);
    await button(page, action).click();
    await released(page);
    if (action === '静音') await expect(page.getByText('已静音', { exact: true })).toBeVisible();
    await start(page, action === '静音' ? '取消静音' : '连续对话');
    late.resolve();
    await signal(page, 'segment');
    await expect.poll(() => state.posts.map(post => post.input)).toEqual(['第3段']);
    await expect(draft(page)).toHaveValue('未发送');
    await button(page, '挂断').click();
    await released(page);
  });
}

test('304 · 提交后待回执时挂断，已派发的消息保留一次，积压内容不补发', async ({ page }) => {
  const state = await setup(page);
  const ack = Promise.withResolvers<void>();
  state.acknowledgement = ack.promise;
  await start(page);
  await signal(page, 'segment');
  await expect.poll(() => state.posts.length).toBe(1);
  await signal(page, 'segment');
  await expect.poll(() => state.asr.length).toBe(2);
  await button(page, '挂断').click();
  await released(page);
  ack.resolve();
  await expect(page.getByText('识别文字：第1段')).toBeVisible();
  await expect(button(page, '连续对话')).toBeEnabled();
  expect(state.posts.map(post => post.input)).toEqual(['第1段']);
});

test('303/304 · 静音、实录键盘声和误触发不转写，空结果不提交，通话可接着说', async ({ page }) => {
  test.setTimeout(45000);
  const state = await setup(page);
  const clip = await readFile(new URL('./fixtures/keyboard.ogg', import.meta.url), 'base64');
  await draft(page).fill('已有草稿');
  const keyboard = async () => {
    const result = await page.evaluate(async encoded => {
      const { sink, worker } = window as any;
      const context: AudioContext = sink.context;
      const buffer = await context.decodeAudioData(Uint8Array.from(atob(encoded), c => c.charCodeAt(0)).buffer);
      const source = context.createBufferSource();
      source.buffer = buffer;
      const volume = context.createGain();
      volume.gain.value = 0.25;
      source.connect(volume).connect(sink);
      const samples = buffer.getChannelData(0);
      const power = samples.reduce((sum, x) => sum + x * x, 0) / samples.length;
      let frames = 0;
      let confirmed = 0;
      worker.addEventListener('message', ({ data }) => {
        if (data.type === 'frame') frames++;
        if (data.type === 'event' && data.name === 'speech_confirmed') confirmed++;
      });
      await new Promise<void>(resolve => {
        source.onended = () => resolve();
        source.start();
      });
      // Wait for more than the 864 ms end-of-speech window before inspecting the detector.
      await new Promise(resolve => setTimeout(resolve, 1500));
      return { frames, confirmed, seconds: buffer.duration, dbfs: 10 * Math.log10(power * volume.gain.value ** 2) };
    }, clip);
    expect(result.seconds).toBeCloseTo(3.8, 1);
    expect(result.dbfs).toBeGreaterThan(-45);
    expect(result.frames).toBeGreaterThan(140);
    expect(result.confirmed).toBe(0);
    expect(await active(page)).toBe('live');
  };

  for (const input of ['静音', '键盘', '误触发', '空白转写']) {
    await start(page, '录音');
    if (input === '键盘') await keyboard();
    if (input === '误触发') {
      await signal(page, 'speech_candidate');
      await signal(page, 'misfire');
    }
    if (input === '空白转写') {
      state.transcribe = async () => ({ json: { text: '   ' } });
      await signal(page, 'segment');
    }
    await button(page, '结束录音').click();
    await released(page);
    await expect(page.getByText('没有听清，请重新录音')).toBeVisible();
    expect(state.asr).toHaveLength(input === '空白转写' ? 1 : 0);
    await expect(draft(page)).toHaveValue('已有草稿');
    expect(state.posts).toHaveLength(0);
  }

  await start(page);
  await keyboard();
  await signal(page, 'speech_candidate');
  await signal(page, 'misfire');
  expect(state.asr).toHaveLength(1);
  await signal(page, 'segment');
  await expect.poll(() => state.asr.length).toBe(2);
  await expect(page.getByText('通话中', { exact: true })).toBeVisible();
  expect(await active(page)).toBe('live');
  expect(state.posts).toHaveLength(0);
  state.transcribe = async () => ({ json: { text: '继续说话' } });
  await signal(page, 'segment');
  await expect.poll(() => state.posts.map(p => p.input)).toEqual(['继续说话']);
  await expect(draft(page)).toHaveValue('已有草稿');
  await button(page, '挂断').click();
  await released(page);
});
