import { expect, test, type Page, type Route } from '@playwright/test';
import {
  active,
  button,
  completeEnrollment,
  draft,
  enrollSegment,
  released,
  setup,
  signal,
  start
} from './voice-fixture.ts';

type State = Awaited<ReturnType<typeof setup>>;
const owner = (page: Page) => page.getByRole('checkbox', { name: '只听我的声音' });
async function enabled(page: Page, options: Parameters<typeof setup>[3] = {}) {
  const state = await setup(page, ['first', 'second'], false, { speakerModel: 'campplus', ...options });
  await owner(page).check();
  await draft(page).fill('未发送的文字');
  return state;
}

// Scripted 192-dimension vectors. Enrolment uses unit vector 0, so the cosine to the template is the first entry.
const unit = (...entries: Array<[number, number]>) => {
  const vector = Array<number>(192).fill(0);
  for (const [index, value] of entries) vector[index] = value;
  return vector;
};
const self = unit([0, 1]);
const other = unit([1, 1]);
const uncertain = unit([0, 0.6], [1, 0.8]); // cosine 0.6, between reject 0.5025 and accept 0.7005
const mixed = unit([0, 0.9], [2, Math.sqrt(1 - 0.81)]); // cosine 0.9
const english = unit([0, 0.8], [3, 0.6]); // cosine 0.8

// Send one clip with a scripted vector and wait until the model request that will use it has arrived.
async function say(page: Page, state: State, vector: number[], name = 'speech') {
  const before = state.speakerEmbeddings;
  state.speakerVector = vector;
  await signal(page, name);
  await expect.poll(() => state.speakerEmbeddings).toBe(before + 1);
}
const settle = (page: Page) => page.waitForTimeout(300);
async function chooseMenuItem(page: Page, name: string | RegExp) {
  // The sidebar is always open on a wide window and behind a menu button on a narrow one.
  const menu = button(page, '会话与设置');
  if (await menu.isVisible()) await menu.click();
  await page.getByRole('button', { name }).click();
}

// Everything the page sends or logs, so each scenario can assert where data went and what stayed out.
function monitor(page: Page) {
  const origin = new URL(test.info().project.use.baseURL!).origin;
  const requests: Array<{ method: string; url: URL; type: string; turn?: Record<string, unknown> }> = [];
  const logs: string[] = [];
  const errors: string[] = [];
  const sockets: string[] = [];
  page.on('request', request => {
    const url = new URL(request.url());
    requests.push({
      method: request.method(),
      url,
      type: request.resourceType(),
      turn: request.method() === 'POST' && url.pathname.endsWith('/turns') ? request.postDataJSON() : undefined
    });
  });
  page.on('console', message => logs.push(`${message.type()} ${message.text()}`));
  page.on('pageerror', error => errors.push(error.message));
  page.on('websocket', socket => sockets.push(socket.url()));
  const socketOrigin = origin.replace(/^http/, 'ws') + '/';
  const web = () => requests.filter(item => item.url.protocol.startsWith('http'));
  const writes = () =>
    web()
      .filter(item => item.url.pathname.startsWith('/api/') && item.method !== 'GET')
      .map(
        item =>
          `${item.method} ${item.url.pathname.replace(/^\/api\/local/, '').replace(/conversations\/[^/]+/, 'conversations/*')}`
      );
  return {
    requests,
    logs,
    errors,
    sockets,
    socketOrigin,
    writes,
    turns: () => web().filter(item => item.turn),
    external: () => web().filter(item => item.url.origin !== origin),
    speaker: () => web().filter(item => item.url.pathname.endsWith('/speaker-embedding'))
  };
}
type Monitor = ReturnType<typeof monitor>;

async function storage(page: Page) {
  return page.evaluate(async () => {
    const dump = (area: Storage) => Object.fromEntries(Object.keys(area).map(key => [key, area.getItem(key)]));
    return {
      local: dump(localStorage),
      session: dump(sessionStorage),
      // Count every record in every store, so an empty identity database from the 307 code path is not data.
      databases: await Promise.all(
        (await indexedDB.databases()).map(async ({ name = '' }) => {
          const db = await new Promise<IDBDatabase>((resolve, reject) => {
            const request = indexedDB.open(name);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
          });
          const stores = [...db.objectStoreNames];
          const records = stores.length
            ? await new Promise<number>((resolve, reject) => {
                const transaction = db.transaction(stores, 'readonly');
                let total = 0;
                for (const store of stores) {
                  const count = transaction.objectStore(store).count();
                  count.onsuccess = () => (total += count.result);
                }
                transaction.oncomplete = () => resolve(total);
                transaction.onerror = () => reject(transaction.error);
              })
            : 0;
          db.close();
          return { name, records };
        })
      ),
      caches: await caches.keys()
    };
  });
}
const speakerData = /speaker|embedding|voiceprint|声纹|score|分数|相似/i;
const vectorLike = /-?\d+\.\d+(\s*,\s*-?\d+\.\d+){7,}/;
async function expectNoSpeakerStorage(page: Page) {
  const found = await storage(page);
  const text = JSON.stringify([found.local, found.session]);
  expect(text).not.toMatch(speakerData);
  expect(text).not.toMatch(vectorLike);
  expect(found.databases.filter(database => database.records > 0)).toEqual([]);
  expect(found.caches).toEqual([]);
}
function expectLocalOnly(watch: Monitor) {
  expect(watch.external().map(item => item.url.href)).toEqual([]);
  // Only the dev server's own hot-reload channel may be open.
  expect(watch.sockets.filter(url => !url.startsWith(watch.socketOrigin))).toEqual([]);
  expect(watch.requests.filter(item => item.type === 'ping')).toEqual([]);
  expect(watch.errors).toEqual([]);
  expect(watch.logs.filter(line => speakerData.test(line) || vectorLike.test(line))).toEqual([]);
}

test('306 · 没有声纹模型时不允许回退到原型，普通通话和单段录音保持可用', async ({ page }) => {
  const state = await setup(page);
  await expect(owner(page)).toBeDisabled();
  await expect(owner(page)).not.toBeChecked();
  await start(page);
  await signal(page, 'segment');
  await expect.poll(() => state.posts.length).toBe(1);
  await button(page, '挂断').click();
  await start(page, '录音');
  await signal(page, 'segment');
  await button(page, '结束录音').click();
  await expect.poll(() => state.posts.length).toBe(2);
  expect(state.flow).toEqual(['transcribe', 'transcribe']);
});

test('306 · 短录音不计入登记，取消时丢弃迟到的模型结果', async ({ page }) => {
  const state = await enabled(page);
  await enrollSegment(page, 'segment');
  await expect(page.getByText(/没有录到 3–5 秒/)).toBeVisible();
  expect(state.speakerEmbeddings).toBe(0);
  await enrollSegment(page);
  await expect(page.getByText('已完成 1/3 段')).toBeVisible();
  const entered = Promise.withResolvers<void>(),
    resume = Promise.withResolvers<void>();
  await page.route('**/speaker-embedding', async route => {
    entered.resolve();
    await resume.promise;
    await route.fulfill({ json: { model: 'campplus', embedding: Array(192).fill(1) } });
  });
  await enrollSegment(page);
  await entered.promise;
  await button(page, '取消录入').click();
  resume.resolve();
  await released(page);
  await expect(page.getByText('已完成 0/3 段')).toBeVisible();
  await expect(button(page, '连续对话')).toBeDisabled();
  expect(state.flow).toEqual(['speaker']);
  await expect(draft(page)).toHaveValue('未发送的文字');
});

// A request that never answers; the page's own 5 s limit has to end it.
const hold = { promise: new Promise<void>(() => {}) };
for (const [reason, respond, notice] of [
  ['模型丢失', (route: Route) => route.fulfill({ status: 503 }), /声纹模型不可用/],
  ['服务超时', (route: Route) => route.fulfill({ status: 504 }), /声纹验证超时/],
  [
    '模型错配',
    (route: Route) => route.fulfill({ json: { model: 'eres2netv2', embedding: Array(192).fill(1) } }),
    /声纹模型不可用/
  ],
  [
    '无效向量',
    (route: Route) => route.fulfill({ json: { model: 'campplus', embedding: Array(192).fill(0) } }),
    /声纹模型不可用/
  ],
  ['服务中断', (route: Route) => route.abort('connectionreset'), /声纹模型不可用/],
  [
    '客户端超时',
    async (route: Route) => {
      await hold.promise;
      await route.abort().catch(() => {});
    },
    /声纹验证超时/
  ]
] as const)
  test(`306 · ${reason}时立即停收，不能跳过验证、重试或改投云端，草稿和打字保留`, async ({ page }) => {
    const watch = monitor(page);
    const state = await enabled(page, { openai: true });
    await completeEnrollment(page);
    await start(page);
    const release = Promise.withResolvers<void>();
    hold.promise = release.promise;
    await page.evaluate(shorten => {
      // The call site keeps its 5 s limit. Shorten only that timer so the test does not sleep.
      const scope = window as any;
      const original = AbortSignal.timeout.bind(AbortSignal);
      scope.timeouts = [] as number[];
      AbortSignal.timeout = (ms: number) => {
        if (!new Error().stack?.includes('localSpeakerEmbedding')) return original(ms);
        scope.timeouts.push(ms);
        return original(shorten ? 150 : ms);
      };
    }, reason === '客户端超时');
    let calls = 0;
    await page.route('**/speaker-embedding', route => {
      calls++;
      return respond(route);
    });
    await signal(page, 'speech');
    await released(page);
    await expect(page.getByText(notice)).toBeVisible();
    expect(await page.evaluate(() => (window as any).timeouts)).toEqual([5000]);
    release.resolve();
    await expect(owner(page)).not.toBeChecked();
    await owner(page).check();
    await expect(page.getByText('已完成 0/3 段')).toBeVisible();
    await expect(button(page, '连续对话')).toBeDisabled();
    await settle(page);
    expect(calls).toBe(1);
    expect(state.asr).toHaveLength(0);
    expect(state.posts).toHaveLength(0);
    expect(watch.turns()).toHaveLength(0);
    expect(watch.external()).toHaveLength(0);
    await expect(draft(page)).toHaveValue('未发送的文字');
    // Typing keeps working and uses the ordinary send path.
    await button(page, '发送').click();
    await expect.poll(() => state.posts.map(post => post.input)).toEqual(['未发送的文字']);
    expect(watch.turns()).toHaveLength(1);
    expectLocalOnly(watch);
  });

test('306 · 静音和挂断废弃在途验证，恢复后重新比对，短句和分数不确定时不转写', async ({ page }) => {
  const state = await enabled(page);
  await completeEnrollment(page);
  await start(page);
  await signal(page, 'segment');
  await expect(page.getByText(/无法确定是哪位说话者/)).toBeVisible();
  expect(state.speakerEmbeddings).toBe(3);
  const uncertain = Array(192).fill(0);
  uncertain[0] = 0.6;
  uncertain[1] = 0.8;
  await page.route(
    '**/speaker-embedding',
    route => route.fulfill({ json: { model: 'campplus', embedding: uncertain } }),
    { times: 1 }
  );
  const reply = page.waitForResponse(res => res.url().endsWith('/speaker-embedding'));
  await signal(page, 'speech');
  await reply;
  await expect(page.getByText('通话中')).toBeVisible();
  for (const action of ['静音', '挂断']) {
    const entered = Promise.withResolvers<void>(),
      resume = Promise.withResolvers<void>();
    await page.route(
      '**/speaker-embedding',
      async route => {
        entered.resolve();
        await resume.promise;
        const embedding = Array(192).fill(0);
        embedding[0] = 1;
        await route.fulfill({ json: { model: 'campplus', embedding } });
      },
      { times: 1 }
    );
    await signal(page, 'speech');
    await entered.promise;
    await button(page, action).click();
    await released(page);
    resume.resolve();
    if (action === '静音') {
      await start(page, '取消静音');
      await signal(page, 'speech');
      await expect.poll(() => state.posts.length).toBe(1);
    }
  }
  await expect(owner(page)).not.toBeChecked();
  expect(state.asr).toHaveLength(1);
  expect(state.posts).toHaveLength(1);
  await expect(draft(page)).toHaveValue('未发送的文字');
});

test('307 · 参与者撤回后，拒绝中的声纹不得写回，仍只转写本人', async ({ page }) => {
  const state = await enabled(page);
  const consent = page.getByRole('checkbox', { name: /我已确认在场参与者/ });
  await consent.check();
  const record = page.getByRole('checkbox', { name: '记录新声纹' });
  await record.click();
  await expect(record).toBeChecked();
  await completeEnrollment(page);
  await start(page);
  const entered = Promise.withResolvers<void>(),
    release = Promise.withResolvers<void>();
  await page.route(
    '**/speaker-embedding',
    async route => {
      entered.resolve();
      await release.promise;
      const embedding = Array(192).fill(0);
      embedding[1] = 1;
      await route.fulfill({ json: { model: 'campplus', embedding } });
    },
    { times: 1 }
  );
  await signal(page, 'speech');
  await entered.promise;
  await consent.uncheck();
  release.resolve();
  await expect(page.getByText(/未通过本机声纹验证/)).toBeVisible();
  await expect(record).not.toBeChecked();
  await expect(page.getByText('听到一个新声音，是谁？')).toHaveCount(0);
  await signal(page, 'speech');
  await expect.poll(() => state.posts.length).toBe(1);
  expect(state.asr).toHaveLength(1);
  await button(page, '挂断').click();
  await released(page);
});

// ---- 306 AC1 to AC9: call behaviour with scripted voiceprints ----

test('306 AC1 · 有声纹模型时默认关闭：连续对话和单段录音都不登记、不比对，沿用原有发送方式', async ({ page }) => {
  const watch = monitor(page);
  const state = await setup(page, ['first'], false, { speakerModel: 'campplus' });
  await expect(owner(page)).toBeVisible();
  await expect(owner(page)).toBeEnabled();
  await expect(owner(page)).not.toBeChecked();
  await expect(page.getByText(/已完成 \d\/3 段/)).toHaveCount(0);
  await expect(button(page, '录入声音')).toHaveCount(0);
  await expect(button(page, '连续对话')).toBeEnabled();
  await expect(page.locator('.voice-notice')).toHaveText(/转写文字自动发给本机.*可能收录旁人的话/);
  await start(page);
  await signal(page, 'segment');
  await expect.poll(() => state.posts.length).toBe(1);
  await button(page, '挂断').click();
  await released(page);
  await start(page, '录音');
  await signal(page, 'segment');
  await button(page, '结束录音').click();
  await expect.poll(() => state.posts.length).toBe(2);
  await released(page);
  expect(state.speakerEmbeddings).toBe(0);
  expect(watch.speaker()).toHaveLength(0);
  expect(state.flow).toEqual(['transcribe', 'transcribe']);
  expect(state.asr).toEqual([8192 * 4, 8192 * 4]);
  expect(state.posts.map(post => Object.keys(post).sort())).toEqual([
    ['client_message_id', 'input'],
    ['client_message_id', 'input']
  ]);
  await expect(owner(page)).not.toBeChecked();
  // A new page load starts with the switch off again.
  await owner(page).check();
  await page.reload();
  await expect(owner(page)).not.toBeChecked();
  expect(watch.writes()).toEqual([
    'POST /transcribe',
    'POST /conversations/*/turns',
    'POST /transcribe',
    'POST /conversations/*/turns'
  ]);
  expectLocalOnly(watch);
});

test('306 AC1 · 已登记声纹时单段录音仍按原方式转写，不比对声纹', async ({ page }) => {
  const state = await enabled(page);
  await completeEnrollment(page);
  expect(state.speakerEmbeddings).toBe(3);
  await start(page, '录音');
  await signal(page, 'segment');
  await button(page, '结束录音').click();
  await expect.poll(() => state.posts.map(post => post.input)).toEqual(['第1段']);
  await released(page);
  expect(state.speakerEmbeddings).toBe(3);
  expect(state.flow).toEqual(['speaker', 'speaker', 'speaker', 'transcribe']);
  await expect(page.getByText('已完成 3/3 段')).toHaveCount(0);
  await expect(page.getByText('声纹已就绪。连续对话只会转写通过验证的声音。')).toBeVisible();
});

test('306 AC2 · 录入前说明用途、本机处理、清除时间和混说风险，三段登记不转写、不发送、不写记忆', async ({ page }) => {
  const watch = monitor(page);
  const state = await setup(page, ['first'], false, { speakerModel: 'campplus' });
  // The explanation is on screen before the switch is turned on and before any sample is recorded.
  const note = page.locator('.speaker-description').first();
  await expect(note).toContainText('用途是连续对话时只转写你的声音，跳过旁人');
  await expect(note).toContainText('录音只交给本机服务比对');
  await expect(note).toContainText('挂断、取消、切换会话或模型、退出账号时清除本人声纹');
  await expect(note).toContainText('重叠说话仍可能混入旁人');
  await owner(page).check();
  await expect(page.getByText(/请说三句不同的话，每句 3–5 秒。登记语音不会转写或发给聊天模型/)).toBeVisible();
  await expect(page.getByText('已完成 0/3 段')).toBeVisible();
  await expect(button(page, '连续对话')).toBeDisabled();
  expect(state.speakerEmbeddings).toBe(0);
  await enrollSegment(page);
  await expect(page.getByText('已完成 1/3 段')).toBeVisible();
  await enrollSegment(page);
  await expect(page.getByText('已完成 2/3 段')).toBeVisible();
  await enrollSegment(page);
  await expect(page.getByText('声纹已就绪。连续对话只会转写通过验证的声音。')).toBeVisible();
  await expect(button(page, '连续对话')).toBeEnabled();
  await released(page);
  await settle(page);
  expect(state.flow).toEqual(['speaker', 'speaker', 'speaker']);
  expect(state.asr).toHaveLength(0);
  expect(state.posts).toHaveLength(0);
  // Enrolment wrote nothing anywhere: only the three local comparisons, no turn, no memory change.
  expect(watch.writes()).toEqual(Array(3).fill('POST /speaker-embedding'));
  expect(watch.requests.filter(item => item.url.pathname.includes('/memory') && item.method !== 'GET')).toEqual([]);
  await start(page);
  await expect(page.locator('.voice-notice')).toHaveText(/已启用本机声纹验证.*交叠说话仍可能混入旁人/);
  await button(page, '挂断').click();
  await released(page);
  expectLocalOnly(watch);
});

test('306 AC2 · 英文界面同样在录入前说明用途、本机处理、清除时间和混说风险', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('momo.ui.language', 'en'));
  await setup(page, ['first'], false, { speakerModel: 'campplus' });
  const note = page.locator('.speaker-description').first();
  await expect(note).toContainText('continuous conversation transcribes only your voice');
  await expect(note).toContainText('compared only on this device');
  await expect(note).toContainText('Overlapping speech may still be included');
  await expect(note).toContainText('Hangup, cancel, changing chats or model, or signing out clears enrollment');
  await page.getByRole('checkbox', { name: 'Only listen to my voice' }).check();
  await expect(page.getByText(/without transcription or sharing with the chat model/)).toBeVisible();
});

test('306 AC3 · 静音、低音量和过短片段不计入登记，取消后释放麦克风并清除，不转入普通通话', async ({ page }) => {
  const watch = monitor(page);
  const state = await enabled(page);
  let opened = 0;
  for (const clip of ['silence', 'quiet', 'segment']) {
    await enrollSegment(page, clip);
    opened++;
    await expect(page.getByText(/没有录到 3–5 秒清晰语音，请重录这一段/)).toBeVisible();
    await expect(page.getByText('已完成 0/3 段')).toBeVisible();
    await released(page);
  }
  expect(state.speakerEmbeddings).toBe(0);
  await enrollSegment(page);
  opened++;
  await expect(page.getByText('已完成 1/3 段')).toBeVisible();
  await enrollSegment(page, 'silence');
  opened++;
  await expect(page.getByText('已完成 1/3 段')).toBeVisible();
  expect(state.speakerEmbeddings).toBe(1);
  // Start another sample, then cancel before finishing it.
  await page.evaluate(() => ((window as any).previousWorker = (window as any).worker));
  await button(page, '录入声音').click();
  opened++;
  await expect.poll(() => active(page)).toBe('live');
  await button(page, '取消录入').click();
  await released(page);
  await expect(page.getByText('已完成 0/3 段')).toBeVisible();
  await expect(button(page, '连续对话')).toBeDisabled();
  await expect(page.getByText('通话中')).toHaveCount(0);
  // Cancelling did not turn into an ordinary call: no extra microphone, no ASR, no message.
  expect(await page.evaluate(() => (window as any).count)).toBe(opened);
  expect(state.flow).toEqual(['speaker']);
  expect(state.asr).toHaveLength(0);
  expect(state.posts).toHaveLength(0);
  expect(watch.turns()).toHaveLength(0);
  expect(watch.writes()).toEqual(['POST /speaker-embedding']);
  await expect(draft(page)).toHaveValue('未发送的文字');
  // The earlier sample was cleared: three fresh samples are needed again.
  await enrollSegment(page);
  await expect(page.getByText('已完成 1/3 段')).toBeVisible();
});

test('306 AC4 · 本人中文、旁人插话、本人混说和英文：只发三条本人发言，通话保持接通', async ({ page }) => {
  const watch = monitor(page);
  const state = await enabled(page);
  const texts = ['我搬到杭州了', '最近在 learn Rust 啦', 'I still work from home'];
  state.transcribe = async index => ({ json: { text: texts[index - 1] ?? '' } });
  await completeEnrollment(page);
  await start(page);
  await say(page, state, self);
  await expect.poll(() => state.posts.map(post => post.input)).toEqual([texts[0]]);
  // A neighbour interjects: no transcription, no message, the call stays up.
  await say(page, state, other);
  await expect(page.getByText(/未通过本机声纹验证/)).toBeVisible();
  await expect(page.getByText('通话中')).toBeVisible();
  expect(await active(page)).toBe('live');
  expect(state.asr).toHaveLength(1);
  expect(state.posts).toHaveLength(1);
  await say(page, state, mixed);
  await expect.poll(() => state.posts.map(post => post.input)).toEqual(texts.slice(0, 2));
  await say(page, state, english);
  await expect.poll(() => state.posts.map(post => post.input)).toEqual(texts);
  await settle(page);
  expect(state.posts).toHaveLength(3);
  expect(state.asr).toEqual([32000 * 4, 32000 * 4, 32000 * 4]);
  expect(state.flow).toEqual([
    ...Array(3).fill('speaker'),
    'speaker',
    'transcribe',
    'speaker',
    'speaker',
    'transcribe',
    'speaker',
    'transcribe'
  ]);
  expect(await active(page)).toBe('live');
  await expect(page.locator('.mine')).toHaveText(texts.map(text => new RegExp(`识别文字：${text}$`)));
  // Same endpoint and body shape as a typed message, so review and memory authorization are unchanged.
  await draft(page).fill('打字消息');
  await button(page, '发送').click();
  await expect.poll(() => state.posts.length).toBe(4);
  expect(new Set(state.posts.map(post => Object.keys(post).sort().join()))).toEqual(
    new Set(['client_message_id,input'])
  );
  expect(new Set(watch.turns().map(item => item.url.pathname))).toEqual(
    new Set(['/api/local/conversations/first/turns'])
  );
  // As in 303/304, sending a typed message ends the voice call, and the voiceprint goes with it.
  await released(page);
  await expect(owner(page)).not.toBeChecked();
  expectLocalOnly(watch);
});

// The two cases show the same prompt, so each runs alone: a notice left over from the other cannot satisfy it.
for (const reply of ['短回应', '分数不确定'] as const)
  test(`306 AC5 · ${reply}时不转写、提示重说，下一段通过后只发送新的一条`, async ({ page }) => {
    const state = await enabled(page);
    await completeEnrollment(page);
    await start(page);
    await expect(page.getByText(/无法确定是哪位说话者/)).toHaveCount(0);
    if (reply === '短回应') {
      // A one-word reply is too short to compare, so no model request is made at all.
      await signal(page, 'segment');
      await expect(page.getByText(/无法确定是哪位说话者/)).toBeVisible();
      await settle(page);
      expect(state.speakerEmbeddings).toBe(3);
    } else {
      // A score between the reject and accept thresholds, as overlapping voices would give.
      await say(page, state, uncertain);
      await expect(page.getByText(/无法确定是哪位说话者/)).toBeVisible();
      await settle(page);
      expect(state.speakerEmbeddings).toBe(4);
    }
    expect(state.asr).toHaveLength(0);
    expect(state.posts).toHaveLength(0);
    expect(await active(page)).toBe('live');
    // The next clear sentence is sent alone: the payload is exactly one clip, never old audio plus new.
    state.transcribe = async index => ({ json: { text: `新的一句${index}` } });
    await say(page, state, self);
    await expect.poll(() => state.posts.map(post => post.input)).toEqual(['新的一句1']);
    await settle(page);
    expect(state.asr).toEqual([32000 * 4]);
    expect(state.posts).toHaveLength(1);
    await expect(page.getByText(/无法确定是哪位说话者/)).toHaveCount(0);
    await button(page, '挂断').click();
    await released(page);
  });

const expired = (route: Route) => route.fulfill({ status: 401, json: {} });
const stops = ['关闭验证', '切换会话', '切换模型', '退出账号', '撤销麦克风权限'] as const;
for (const action of stops)
  for (const stage of ['比对中', '转写中'] as const)
    test(`306 AC6 · ${stage}时${action}：释放麦克风、清除声纹，迟到结果不发送，需重新登记`, async ({ page }) => {
      const watch = monitor(page);
      const state = await enabled(page, { openai: true });
      await completeEnrollment(page);
      await start(page);
      const entered = Promise.withResolvers<void>(),
        late = Promise.withResolvers<void>();
      if (stage === '比对中')
        await page.route(
          '**/speaker-embedding',
          async route => {
            entered.resolve();
            await late.promise;
            await route.fulfill({ json: { model: 'campplus', embedding: self } }).catch(() => {});
          },
          { times: 1 }
        );
      else
        state.transcribe = async () => {
          entered.resolve();
          await late.promise;
          return { json: { text: '迟到的结果' } };
        };
      state.speakerVector = self;
      await signal(page, 'speech');
      await entered.promise;
      const transcribedBefore = state.asr.length;
      if (action === '关闭验证') await owner(page).uncheck();
      else if (action === '切换会话') {
        await chooseMenuItem(page, /^会话 1/);
        await expect(page).toHaveURL(/\/local\/second$/);
      } else if (action === '切换模型')
        await page.getByRole('combobox', { name: '聊天模型' }).first().selectOption('openai');
      else if (action === '退出账号') {
        await page.route('**/api/local/logout', route => route.fulfill({ status: 204 }));
        await page.route('**/api/local/conversations', expired);
        await chooseMenuItem(page, '退出 demo');
        await expect(page.locator('.login-panel')).toBeVisible();
      } else await page.evaluate(() => (window as any).track.dispatchEvent(new Event('ended')));
      await released(page);
      late.resolve();
      await settle(page);
      // The late answer is dropped and nothing new was sent to ASR or to the chat model.
      expect(state.posts).toHaveLength(0);
      expect(watch.turns()).toHaveLength(0);
      expect(state.asr).toHaveLength(stage === '比对中' ? 0 : transcribedBefore);
      expect(watch.external()).toHaveLength(0);
      if (action === '退出账号') {
        // Signing in again starts from an empty verifier: the old voiceprint is gone with the account.
        await page.unroute('**/api/local/conversations', expired);
        await page.route('**/api/local/login', route => route.fulfill({ status: 204 }));
        await page.locator('input[name="user"]').fill('demo');
        await page.locator('input[name="password"]').fill('local-pass-1');
        await page.locator('.login-panel .btn.primary').click();
        await expect(page.locator('.login-panel')).toHaveCount(0);
      }
      if (action === '切换会话' || action === '退出账号') {
        await chooseMenuItem(page, /^会话 2/);
        await expect(page).toHaveURL(/\/local\/first$/);
      }
      await expect(owner(page)).toBeEnabled();
      await expect(owner(page)).not.toBeChecked();
      await owner(page).check();
      await expect(page.getByText('已完成 0/3 段')).toBeVisible();
      await expect(button(page, '连续对话')).toBeDisabled();
      expect(state.posts).toHaveLength(0);
    });

test('306 AC6 · 静音丢弃在途验证，恢复后仍逐段验证本人', async ({ page }) => {
  const state = await enabled(page);
  await completeEnrollment(page);
  await start(page);
  const entered = Promise.withResolvers<void>(),
    late = Promise.withResolvers<void>();
  await page.route(
    '**/speaker-embedding',
    async route => {
      entered.resolve();
      await late.promise;
      await route.fulfill({ json: { model: 'campplus', embedding: self } }).catch(() => {});
    },
    { times: 1 }
  );
  await signal(page, 'speech');
  await entered.promise;
  await button(page, '静音').click();
  await released(page);
  late.resolve();
  await settle(page);
  expect(state.asr).toHaveLength(0);
  expect(state.posts).toHaveLength(0);
  await start(page, '取消静音');
  await expect(owner(page)).toBeChecked();
  await expect(page.getByText('声纹已就绪。连续对话只会转写通过验证的声音。')).toBeVisible();
  // Unmuting does not skip verification: a neighbour is still rejected and the owner is still heard.
  await say(page, state, other);
  await expect(page.getByText(/未通过本机声纹验证/)).toBeVisible();
  await settle(page);
  expect(state.asr).toHaveLength(0);
  await say(page, state, self);
  await expect.poll(() => state.posts.map(post => post.input)).toEqual(['第1段']);
  expect(state.asr).toEqual([32000 * 4]);
  await button(page, '挂断').click();
  await released(page);
});

for (const stage of ['空闲', '比对中'] as const)
  test(`306 AC8 · 通话${stage}时模板丢失：停止收音并提示原因，不绕过验证发送`, async ({ page }) => {
    const watch = monitor(page);
    const state = await enabled(page, { openai: true });
    await completeEnrollment(page);
    await start(page);
    const entered = Promise.withResolvers<void>(),
      late = Promise.withResolvers<void>();
    if (stage === '比对中') {
      await page.route(
        '**/speaker-embedding',
        async route => {
          entered.resolve();
          await late.promise;
          await route.fulfill({ json: { model: 'campplus', embedding: self } }).catch(() => {});
        },
        { times: 1 }
      );
      await signal(page, 'speech');
      await entered.promise;
    }
    // Drop the voiceprint while the call is up.
    await button(page, '重新录入').click();
    await released(page);
    await expect(page.getByText(/本机声纹模型不可用，已停止收音/)).toBeVisible();
    late.resolve();
    await settle(page);
    await expect(owner(page)).not.toBeChecked();
    await owner(page).check();
    await expect(page.getByText('已完成 0/3 段')).toBeVisible();
    await expect(button(page, '连续对话')).toBeDisabled();
    expect(state.asr).toHaveLength(0);
    expect(state.posts).toHaveLength(0);
    expect(watch.turns()).toHaveLength(0);
    expect(watch.external()).toHaveLength(0);
    await expect(draft(page)).toHaveValue('未发送的文字');
    expectLocalOnly(watch);
  });

test('306 AC8 · 登记时模型服务中断：停止收音、清除已录内容，不转入普通通话', async ({ page }) => {
  const watch = monitor(page);
  const state = await enabled(page);
  await enrollSegment(page);
  await expect(page.getByText('已完成 1/3 段')).toBeVisible();
  await page.route('**/speaker-embedding', route => route.abort('connectionreset'), { times: 1 });
  await enrollSegment(page);
  await released(page);
  await expect(page.getByText(/本机声纹录入中断，已清除本次录入/)).toBeVisible();
  await expect(page.getByText('已完成 0/3 段')).toBeVisible();
  await expect(button(page, '连续对话')).toBeDisabled();
  expect(state.asr).toHaveLength(0);
  expect(state.posts).toHaveLength(0);
  expect(watch.turns()).toHaveLength(0);
  await expect(draft(page)).toHaveValue('未发送的文字');
  expectLocalOnly(watch);
});

test('306 AC7 · 同账号双窗口和另一账号各自登记，交叉发言互不放行，挂断不牵连，重连须重新登记', async ({
  page,
  context,
  browser
}, info) => {
  const second = await context.newPage();
  const stranger = await browser.newContext({ baseURL: info.project.use.baseURL, locale: 'zh-CN' });
  const third = await stranger.newPage();
  const a = await enabled(page);
  const b = await enabled(second);
  const c = await enabled(third, { user: 'local:other' });
  const voices = { a: unit([0, 1]), b: unit([1, 1]), c: unit([2, 1]), a2: unit([3, 1]) };
  for (const [window, state, voice] of [
    [page, a, voices.a],
    [second, b, voices.b],
    [third, c, voices.c]
  ] as const) {
    state.speakerVector = voice;
    await completeEnrollment(window);
    await start(window);
  }
  // Each call accepts only its own voice.
  for (const [window, state, voice, foreign] of [
    [page, a, voices.a, [voices.b, voices.c]],
    [second, b, voices.b, [voices.a, voices.c]],
    [third, c, voices.c, [voices.a, voices.b]]
  ] as const) {
    for (const stray of foreign) {
      await say(window, state, stray);
      await expect(window.getByText(/未通过本机声纹验证/)).toBeVisible();
      await settle(window);
      expect(state.posts).toHaveLength(0);
    }
    await say(window, state, voice);
    await expect.poll(() => state.posts.length).toBe(1);
    expect(state.asr).toEqual([32000 * 4]);
  }
  expect(a.postConversations).toEqual(['first']);
  // Hanging up the first window leaves the other two live and verifying.
  await button(page, '挂断').click();
  await released(page);
  expect(await active(second)).toBe('live');
  expect(await active(third)).toBe('live');
  await say(second, b, voices.b);
  await expect.poll(() => b.posts.length).toBe(2);
  await say(second, b, voices.a);
  await settle(second);
  expect(b.posts).toHaveLength(2);
  await say(third, c, voices.c);
  await expect.poll(() => c.posts.length).toBe(2);
  // Reconnecting needs a fresh choice and a fresh enrolment; the old voiceprint no longer works.
  await expect(owner(page)).not.toBeChecked();
  await owner(page).check();
  await expect(page.getByText('已完成 0/3 段')).toBeVisible();
  await expect(button(page, '连续对话')).toBeDisabled();
  a.speakerVector = voices.a2;
  await completeEnrollment(page);
  await start(page);
  await say(page, a, voices.a);
  await expect(page.getByText(/未通过本机声纹验证/)).toBeVisible();
  await settle(page);
  expect(a.posts).toHaveLength(1);
  await say(page, a, voices.a2);
  await expect.poll(() => a.posts.length).toBe(2);
  // The other windows were not disturbed by the reconnect.
  await say(second, b, voices.b);
  await expect.poll(() => b.posts.length).toBe(3);
  await say(third, c, voices.c);
  await expect.poll(() => c.posts.length).toBe(3);
  for (const window of [page, second, third]) await button(window, '挂断').click();
  await stranger.close();
});

for (const model of ['本机', 'OpenAI'] as const)
  test(`306 AC9 · 选择${model}聊天模型时，登记、匹配、拒绝、取消和失败只走本机，不留存声纹，聊天模型只收文字`, async ({
    page
  }) => {
    const watch = monitor(page);
    const state = await enabled(page, { openai: true });
    if (model === 'OpenAI') await page.getByRole('combobox', { name: '聊天模型' }).first().selectOption('openai');
    await expectNoSpeakerStorage(page);
    // Enrolment: a clip that is too quiet, a cancelled sample, then three accepted samples.
    await enrollSegment(page, 'silence');
    await expect(page.getByText(/没有录到 3–5 秒清晰语音/)).toBeVisible();
    await page.evaluate(() => ((window as any).previousWorker = (window as any).worker));
    await button(page, '录入声音').click();
    await expect.poll(() => active(page)).toBe('live');
    await button(page, '取消录入').click();
    await released(page);
    await completeEnrollment(page);
    await expectNoSpeakerStorage(page);
    // Match, reject and uncertain results.
    state.transcribe = async () => ({ json: { text: '你好呀' } });
    await start(page);
    await say(page, state, self);
    await expect.poll(() => state.posts.length).toBe(1);
    await say(page, state, other);
    await expect(page.getByText(/未通过本机声纹验证/)).toBeVisible();
    await say(page, state, uncertain);
    await expect(page.getByText(/无法确定是哪位说话者/)).toBeVisible();
    await settle(page);
    await expectNoSpeakerStorage(page);
    // Failure stops the call.
    await page.route('**/speaker-embedding', route => route.fulfill({ status: 503 }), { times: 1 });
    await signal(page, 'speech');
    await released(page);
    await expect(page.getByText(/声纹模型不可用/)).toBeVisible();
    await expectNoSpeakerStorage(page);
    // Network: loopback only, and only the allowed endpoints are ever written to.
    expectLocalOnly(watch);
    expect(new Set(watch.writes())).toEqual(
      new Set(['POST /speaker-embedding', 'POST /transcribe', 'POST /conversations/*/turns'])
    );
    expect(watch.writes().filter(write => write.endsWith('/transcribe'))).toHaveLength(1);
    // The chat model gets the transcript and nothing derived from the voiceprint.
    const turns = watch.turns().map(item => item.turn!);
    expect(turns).toHaveLength(1);
    expect(Object.keys(turns[0]!).sort()).toEqual(
      model === 'OpenAI' ? ['client_message_id', 'externalModel', 'input'] : ['client_message_id', 'input']
    );
    expect(turns[0]!.input).toBe('你好呀');
    expect(turns[0]!.externalModel).toBe(model === 'OpenAI' ? 'cloud-model' : undefined);
    expect(JSON.stringify(turns)).not.toMatch(speakerData);
    // Model requests carry raw clips only to the same-origin local endpoint, never in the URL.
    for (const item of watch.speaker()) {
      expect(item.url.search).toBe('');
      expect(item.method).toBe('POST');
    }
    expect(watch.speaker().length).toBe(state.speakerEmbeddings + 1);
  });
