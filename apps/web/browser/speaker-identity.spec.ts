import { expect, test, type Page } from '@playwright/test';
import { active, button, completeEnrollment, enrollSegment, released, setup, signal, start } from './voice-fixture.ts';
import { started } from './conversations.ts';
import { answer } from './overlays.ts';

test.use({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
const speakerData = /speaker|embedding|voiceprint|声纹|score|分数|相似/i;
const vectorLike = /-?\d+\.\d+(\s*,\s*-?\d+\.\d+){7,}/;
const owner = (page: Page) => page.getByRole('checkbox', { name: '只听我的声音' });
const consent = (page: Page) => page.getByRole('checkbox', { name: /我已确认在场参与者/ });
const identity = (page: Page) => page.getByRole('checkbox', { name: '记录新声纹' });
const person = (id: string, name: string, relation: string) => ({
  id,
  kind: 'person',
  state: 'confirmed',
  revision: 2,
  sources: [1],
  source_no: 1,
  subject_id: null,
  proposal: { name, relation, aliases: [name] }
});
const people = [
  person('coworker', '小王', 'colleague'),
  person('classmate', '小王', 'classmate'),
  person('cat', '团子', 'pet')
];

async function authorize(page: Page) {
  await owner(page).check();
  await expect(consent(page)).not.toBeChecked();
  await expect(identity(page)).toBeDisabled();
  await consent(page).check();
  await identity(page).click();
  await expect(identity(page)).toBeChecked();
}

async function summary(page: Page, user = 'local:demo') {
  return page.evaluate(async user => {
    const modulePath: string = '/src/speaker-storage.ts';
    const { speakerSummary }: typeof import('../src/speaker-storage.ts') = await import(modulePath);
    return speakerSummary(user, 'campplus');
  }, user);
}

async function candidate(page: Page) {
  const conversations = ['first', 'second'];
  const state = await setup(page, conversations, false, { speakerModel: 'campplus' });
  state.people = people;
  await authorize(page);
  await completeEnrollment(page);
  await start(page);
  state.speakerMatch = false;
  await signal(page, 'speech');
  await expect(page.getByText('听到一个新声音，是谁？')).toBeVisible();
  await expect(page.getByText(/陌生声音 · 出现 1 次/)).toBeVisible();
  await expect(page.getByText(/挂断后开始计算 24 小时/)).toBeVisible();
  await signal(page, 'duplicate');
  await signal(page, 'speech');
  await expect(page.getByText(/陌生声音 · 出现 2 次/)).toBeVisible();
  expect(state.posts).toEqual([]);
  expect(state.asr).toEqual([]);
  return { state, conversations };
}

test('307 · 确认同名人物后新会话需重新授权，按图谱更新称呼并在删除来源时取消绑定', async ({ page }) => {
  const { state, conversations } = await candidate(page);
  const panel = page.locator('.channel-panel');
  await panel.getByRole('searchbox').fill('小王');
  const who = panel.getByLabel('选择已确认的人');
  await expect(who).toHaveValue('');
  await expect(who.locator('option')).toHaveText(['选择已确认的人', '小王（同事）', '小王（同学）']);
  await who.selectOption('classmate');
  await panel.getByRole('button', { name: '确认并记住' }).click();
  await expect.poll(async () => (await summary(page)).known).toEqual(['classmate']);
  await expect(panel.getByText('小王（同学）', { exact: true })).toBeVisible();
  await button(page, '挂断').click();
  await released(page);
  await expect(owner(page)).not.toBeChecked();
  await button(page, started(1)).click();
  await expect(page).toHaveURL(/\/local\/second$/);
  state.people = [people[0], person('classmate', '王悦', 'classmate')];
  await authorize(page);
  await expect(panel.getByText('王悦（同学）', { exact: true })).toBeVisible();
  state.speakerMatch = true;
  await completeEnrollment(page);
  await start(page);
  state.speakerMatch = false;
  await signal(page, 'speech');
  await expect(panel.getByRole('link', { name: /识别为「王悦（同学）」/ })).toHaveAttribute(
    'href',
    '#person-classmate'
  );
  expect(state.asr).toHaveLength(0);
  await expect.poll(() => summary(page, 'synthetic-a')).toEqual({ known: [], pending: [] });
  await button(page, started(2)).click();
  await released(page);
  await expect(page).toHaveURL(/\/local\/first$/);
  await page.route('**/api/local/conversations/first', route => {
    conversations.shift();
    return route.fulfill({ status: 204 });
  });
  await button(page, '移除本会话').click();
  await answer(page, '移除');
  await expect.poll(() => summary(page)).toEqual({ known: [], pending: [] });
  await page.goto('/local/second');
  await authorize(page);
  await expect(panel.getByText('已关联的声纹')).toHaveCount(0);
});

test('307 · 两个已关联声纹同时接近时要求重说，不自动指认或更新绑定', async ({ page }) => {
  const state = await setup(page, ['first'], false, { speakerModel: 'campplus' });
  const firstPerson = person('sister', '林悦', 'sibling');
  const secondPerson = person('friend', '陈岚', 'friend');
  state.people = [firstPerson, secondPerson];
  await authorize(page);
  state.speakerMatch = true;
  await completeEnrollment(page);
  await start(page);

  const panel = page.locator('.channel-panel');
  // By name, because the list of voices that already belong to somebody looks the same.
  const candidates = page.getByLabel('待确认声音', { exact: true });
  state.speakerVectorIndex = 1;
  await signal(page, 'speech');
  const firstCandidate = candidates.locator('.speaker-candidate');
  await expect(firstCandidate).toHaveCount(1);
  await firstCandidate.getByLabel('选择已确认的人').selectOption(firstPerson.id);
  await firstCandidate.getByRole('button', { name: '确认并记住' }).click();
  await expect.poll(async () => (await summary(page)).known).toEqual([firstPerson.id]);
  await expect(firstCandidate).toHaveCount(0);

  state.speakerVectorIndex = 2;
  await signal(page, 'speech');
  await expect(candidates.locator('.speaker-candidate')).toHaveCount(1);
  const secondCandidate = candidates.locator('.speaker-candidate');
  await secondCandidate.getByLabel('选择已确认的人').selectOption(secondPerson.id);
  await secondCandidate.getByRole('button', { name: '确认并记住' }).click();
  await expect.poll(async () => (await summary(page)).known).toEqual([firstPerson.id, secondPerson.id]);

  const nearBoth = new Array(192).fill(0);
  nearBoth[1] = Math.SQRT1_2;
  nearBoth[2] = Math.SQRT1_2;
  state.speakerVector = nearBoth;
  await signal(page, 'speech');
  await expect(page.getByText('无法确定是哪位说话者，这段声音已丢弃，请单独重说', { exact: true })).toBeVisible();
  await expect(panel.getByRole('link', { name: /识别为「/ })).toHaveCount(0);
  await expect.poll(async () => (await summary(page)).pending).toEqual([]);
  await expect.poll(async () => (await summary(page)).known).toEqual([firstPerson.id, secondPerson.id]);
  expect(state.asr).toEqual([]);
  expect(state.posts).toEqual([]);

  state.speakerVector = undefined;
  state.speakerVectorIndex = 1;
  await signal(page, 'speech');
  await expect(panel.getByRole('link', { name: /识别为「林悦（兄弟姐妹）」/ })).toBeVisible();
  await expect.poll(async () => (await summary(page)).known).toEqual([firstPerson.id, secondPerson.id]);
  expect(state.asr).toEqual([]);
  expect(state.posts).toEqual([]);
  await button(page, '挂断').click();
  await released(page);
});

test('307 · 甲乙甲交替发言时分出两项候选，并只增加甲的出现次数', async ({ page }) => {
  const state = await setup(page, ['first'], false, { speakerModel: 'campplus' });
  await authorize(page);
  await completeEnrollment(page);
  await start(page);
  const panel = page.locator('.speaker-candidates');
  for (const [index, count] of [
    [1, 1],
    [2, 2],
    [1, 2]
  ] as const) {
    state.speakerVectorIndex = index;
    await signal(page, 'speech');
    await expect(panel.locator('.speaker-candidate')).toHaveCount(count);
  }
  await expect(panel.locator('.speaker-candidate')).toHaveCount(2);
  await expect.poll(async () => await panel.getByText(/陌生声音 · 出现 2 次/).count()).toBe(1);
  await expect.poll(async () => await panel.getByText(/陌生声音 · 出现 1 次/).count()).toBe(1);
  await expect.poll(async () => (await summary(page)).pending.map(item => item.count).sort()).toEqual([1, 2]);
  expect(state.posts).toEqual([]);
  expect(state.asr).toEqual([]);
  await button(page, '挂断').click();
  await released(page);
});

test('307 · 忽略并删除立即清除候选，下一次同声只建立新候选', async ({ page }) => {
  const { state } = await candidate(page);
  const panel = page.locator('.channel-panel .speaker-candidates');
  const ignored = (await summary(page)).pending[0]?.id;
  await panel.getByRole('button', { name: '忽略并删除' }).click();
  await expect.poll(() => summary(page)).toEqual({ known: [], pending: [] });
  state.speakerMatch = false;
  await signal(page, 'speech');
  await expect(panel.getByText(/陌生声音 · 出现 1 次/)).toBeVisible();
  const next = (await summary(page)).pending;
  expect(next).toHaveLength(1);
  expect(next[0]?.id).not.toBe(ignored);
  expect(state.posts).toEqual([]);
  expect(state.asr).toEqual([]);
  await button(page, '挂断').click();
  await released(page);
});

test('307 · 关闭身边的人后清除候选并停止后续人物匹配', async ({ page }) => {
  const { state } = await candidate(page);
  await page.getByRole('heading', { name: '记忆与数据', exact: true }).click();
  const memory = page.getByRole('region', { name: '记忆与数据' });
  const people = memory.getByRole('checkbox', { name: '记住我提到的家人、朋友和同事（试验）' });
  await expect(people).toBeChecked();
  await people.click();
  await expect.poll(() => state.featureChanges).toEqual([{ people: false }]);
  await expect(people).not.toBeChecked();
  await expect.poll(() => state.peopleAllowed).toBe(false);
  await expect.poll(() => summary(page)).toEqual({ known: [], pending: [] });
  await expect(identity(page)).not.toBeChecked();
  state.speakerMatch = false;
  await signal(page, 'speech');
  await expect(page.getByText('这段声音未通过本机声纹验证，已丢弃，请重说')).toBeVisible();
  expect(state.asr).toEqual([]);
  expect(state.posts).toEqual([]);
  await button(page, '挂断').click();
  await released(page);
});

test('307 · 关系结束会清除人物声纹绑定，保留已结束的人物节点', async ({ page }) => {
  const state = await setup(page, ['first'], false, { speakerModel: 'campplus' });
  state.people = [person('friend', '林悦', 'friend')];
  await authorize(page);
  await completeEnrollment(page);
  await start(page);
  state.speakerMatch = false;
  await signal(page, 'speech');
  const channels = page.locator('.channel-panel');
  await channels.getByLabel('选择已确认的人').selectOption('friend');
  await channels.getByRole('button', { name: '确认并记住' }).click();
  await expect.poll(async () => (await summary(page)).known).toEqual(['friend']);
  await button(page, '挂断').click();
  await released(page);

  await page.getByRole('heading', { name: '记忆与数据', exact: true }).click();
  const memory = page.getByRole('region', { name: '记忆与数据' });
  const row = memory.locator('#memory-people').locator('[data-person="friend"]');
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: '标记关系已结束' }).click();
  await expect.poll(() => state.people[0]?.state).toBe('ended');
  await expect.poll(() => summary(page)).toEqual({ known: [], pending: [] });
  await expect(row).toContainText('已结束');
  expect(state.posts).toEqual([]);
  expect(state.asr).toEqual([]);
});

test('307 · 挂断后从关系图谱补认、改绑和解绑，无需开麦', async ({ page }) => {
  const { state } = await candidate(page);
  await button(page, '稍后处理').click();
  await button(page, '挂断').evaluate(hangup => {
    hangup.addEventListener('click', () => ((window as any).speakerHangupAt = Date.now()), { once: true });
  });
  await button(page, '挂断').click();
  await released(page);
  const hangupAt = await page.evaluate(() => (window as any).speakerHangupAt as number);
  await expect
    .poll(async () => (await summary(page)).pending[0]?.expiresAt)
    .toBeGreaterThanOrEqual(hangupAt + 86400000);
  const expiry = (await summary(page)).pending[0]?.expiresAt;
  await authorize(page);
  state.speakerMatch = true;
  await completeEnrollment(page);
  await start(page);
  state.speakerMatch = false;
  await signal(page, 'speech');
  await expect(page.getByText(/陌生声音 · 出现 3 次/)).toBeVisible();
  await expect.poll(async () => (await summary(page)).pending[0]?.expiresAt).toBe(expiry);
  expect(state.posts).toEqual([]);
  expect(state.asr).toEqual([]);
  await button(page, '挂断').click();
  await released(page);
  await page.reload();
  const graph = page.getByRole('complementary', { name: '记忆与数据' });
  await graph.getByRole('button', { name: /待确认声音 1/ }).click();
  await graph.getByLabel('选择已确认的人').selectOption('classmate');
  await graph.getByRole('button', { name: '确认并记住' }).click();
  await expect.poll(async () => (await summary(page)).known).toEqual(['classmate']);
  await graph.getByLabel('选择新的关联人物').selectOption('coworker');
  await graph.getByRole('button', { name: '改绑', exact: true }).click();
  await expect.poll(async () => (await summary(page)).known).toEqual(['coworker']);
  await page.evaluate(async () => {
    const modulePath: string = '/src/speaker-storage.ts';
    const storage: typeof import('../src/speaker-storage.ts') = await import(/* @vite-ignore */ modulePath);
    (window as any).staleSpeakerBindingWriter = await storage.openSpeakerIdentity(
      'local:demo',
      'campplus',
      new AbortController().signal
    );
  });
  await graph.getByRole('button', { name: '删除声纹' }).click();
  await expect.poll(() => summary(page)).toEqual({ known: [], pending: [] });
  const staleWrite = await page.evaluate(async () => {
    const writer = (window as any).staleSpeakerBindingWriter;
    return writer.save(writer.state);
  });
  expect(staleWrite).toBe(false);
  await expect.poll(() => summary(page)).toEqual({ known: [], pending: [] });
  await expect(graph.locator('[data-person="coworker"]')).toBeVisible();
  expect(await page.evaluate(() => (window as any).count)).toBe(0);
});

test('307 · 新声音没有可选人物时，取消不建档，重新填写后只建一个并确认关联', async ({ page }) => {
  const state = await setup(page, ['first'], false, { speakerModel: 'campplus' });
  await authorize(page);
  await completeEnrollment(page);
  await start(page);
  state.speakerMatch = false;
  await signal(page, 'speech');
  const panel = page.locator('.speaker-candidates');
  const form = () => panel.locator('.speaker-new-person');
  await expect(panel.getByText('还没有可绑定的人。你也可以添加新人。')).toBeVisible();
  await panel.getByRole('button', { name: '添加新人' }).click();
  await form().getByLabel('姓名').fill('林悦');
  await form().getByLabel('关系').selectOption('sibling');
  await form().getByRole('button', { name: '取消', exact: true }).click();
  expect(state.manualPeople).toEqual([]);
  await panel.getByRole('button', { name: '添加新人' }).click();
  await form().getByLabel('姓名').fill('林悦');
  await form().getByLabel('关系').selectOption('sibling');
  await panel.getByRole('button', { name: '创建并绑定' }).click();
  await expect.poll(() => state.manualPeople).toEqual([{ id: 'manual-person-1', name: '林悦', relation: 'sibling' }]);
  await expect.poll(async () => (await summary(page)).known).toEqual(['manual-person-1']);
  await expect.poll(() => state.posts).toHaveLength(0);
  await expect.poll(() => state.asr).toHaveLength(0);
  await button(page, '挂断').click();
  await released(page);
});

test('307 · 旧页面不能覆盖来源删除或撤回授权，过期时丢弃特征，模型与账号隔离', async ({ page }) => {
  await setup(page);
  const result = await page.evaluate(async () => {
    const path: string = '/src/speaker-storage.ts';
    const storage: typeof import('../src/speaker-storage.ts') = await import(path);
    const user = 'local:demo';
    const open = () => storage.openSpeakerIdentity(user, 'campplus', new AbortController().signal);
    const writer = await open();
    const now = Date.now();
    const embedding = Array(192).fill(0);
    embedding[0] = 1;
    const data = {
      ...writer.state,
      known: [{ personId: 'person-1', label: '不保存名称', conversationId: 'first', embedding }],
      pending: [
        {
          id: 'expired',
          count: 1,
          firstSeen: now - 86400000,
          lastSeen: now - 86400000,
          expiresAt: now,
          embedding,
          conversationId: 'second'
        },
        { id: 'active', count: 1, firstSeen: now, lastSeen: now, expiresAt: 0, embedding, conversationId: 'second' }
      ]
    };
    const saved = await writer.save(data);
    const dbRequest = indexedDB.open('momo-speaker-identities', 2);
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      dbRequest.onsuccess = () => resolve(dbRequest.result);
      dbRequest.onerror = () => reject(dbRequest.error);
    });
    const record = await new Promise<{ id: string; revision: string; iv: number[]; data: ArrayBuffer }>(
      (resolve, reject) => {
        const request = db.transaction('identities').objectStore('identities').get(`${user}/campplus`);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      }
    );
    const key = await new Promise<CryptoKey>((resolve, reject) => {
      const request = db.transaction('keys').objectStore('keys').get('device-key');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    const rawEncrypted = record.data instanceof ArrayBuffer && !JSON.stringify(record).includes('person-1');
    const keyNonExtractable = key.extractable === false;
    const otherModel = await storage.speakerSummary(user, 'eres2netv2');
    const stale = await open();
    const expiredPurged = stale.state.pending.length === 1 && stale.state.pending[0].expiresAt === now + 86400000;
    const keptName = Object.hasOwn(stale.state.known[0], 'label');
    await storage.removeSpeakerIdentityConversation(user, 'first');
    const staleSave = await stale.save(data);
    const afterDelete = await storage.speakerSummary(user, 'campplus');
    const latest = await open();
    await storage.clearSpeakerIdentityUser(user);
    const afterRevoke = await latest.save(data);
    return {
      saved,
      rawEncrypted,
      keyNonExtractable,
      savedConsent: Object.hasOwn(stale.state, 'enabled'),
      otherModel,
      expiredPurged,
      keptName,
      staleSave,
      remaining: afterDelete.pending.length,
      known: afterDelete.known,
      afterRevoke
    };
  });
  expect(result).toEqual({
    saved: true,
    rawEncrypted: true,
    keyNonExtractable: true,
    savedConsent: false,
    otherModel: { known: [], pending: [] },
    expiredPurged: true,
    keptName: false,
    staleSave: false,
    remaining: 1,
    known: [],
    afterRevoke: false
  });
});

test('307 · 存储前发生来源删除时，另一窗口的迟到首次写入也被拒绝', async ({ page }) => {
  await setup(page);
  await page.evaluate(async () => {
    const modulePath: string = '/src/speaker-storage.ts';
    const storage: typeof import('../src/speaker-storage.ts') = await import(/* @vite-ignore */ modulePath);
    (window as any).staleWriter = await storage.openSpeakerIdentity(
      'local:demo',
      'campplus',
      new AbortController().signal
    );
  });
  const other = await page.context().newPage();
  try {
    await other.goto('/local');
    const removed = await other.evaluate(async () => {
      const modulePath: string = '/src/speaker-storage.ts';
      const storage: typeof import('../src/speaker-storage.ts') = await import(/* @vite-ignore */ modulePath);
      await storage.removeSpeakerIdentityConversation('local:demo', 'first');
      return storage.speakerSummary('local:demo', 'campplus');
    });
    expect(removed).toEqual({ known: [], pending: [] });
    const saved = await page.evaluate(async () => {
      const embedding = Array(192).fill(0);
      embedding[0] = 1;
      const writer = (window as any).staleWriter;
      return writer.save({
        ...writer.state,
        pending: [
          {
            id: 'late-first-write',
            count: 1,
            firstSeen: Date.now(),
            lastSeen: Date.now(),
            expiresAt: Date.now() + 86400000,
            conversationId: 'first',
            embedding
          }
        ]
      });
    });
    expect(saved).toBe(false);
    await expect.poll(() => summary(page)).toEqual({ known: [], pending: [] });
  } finally {
    await other.close();
  }
});

test('307 · 合并人物后旧声纹不自动转移，需重新确认归属', async ({ page }) => {
  test.setTimeout(90000);
  const state = await setup(page, ['first', 'second', 'third'], false, { speakerModel: 'campplus' });
  const source = person('source-person', '林悦', 'friend');
  const target = person('target-person', '小王', 'colleague');
  state.people = [source, target];
  await authorize(page);
  state.speakerMatch = true;
  await completeEnrollment(page);
  await start(page);
  state.speakerMatch = false;
  await signal(page, 'speech');
  const channels = page.locator('.channel-panel');
  await expect(channels.getByText('听到一个新声音，是谁？')).toBeVisible();
  await channels.getByLabel('选择已确认的人').selectOption(source.id);
  await channels.getByRole('button', { name: '确认并记住' }).click();
  await expect.poll(async () => (await summary(page)).known).toEqual([source.id]);
  await button(page, '挂断').click();
  await released(page);

  await page.getByRole('heading', { name: '记忆与数据', exact: true }).click();
  const memory = page.getByRole('region', { name: '记忆与数据' });
  const sourceRow = memory.locator('#memory-people').locator(`[data-person="${source.id}"]`);
  await sourceRow.getByLabel('合并到…').selectOption(target.id);
  await sourceRow.getByRole('button', { name: '合并' }).click();
  await expect.poll(async () => (await summary(page)).known).toEqual([]);
  await expect(memory.locator('#memory-people').locator(`[data-person="${source.id}"]`)).toHaveCount(0);
  await expect(memory.locator('#memory-people').locator(`[data-person="${target.id}"]`)).not.toContainText(
    '本机已关联声纹'
  );

  await button(page, started(2)).click();
  await expect(page).toHaveURL(/\/local\/second$/);
  await authorize(page);
  state.speakerMatch = true;
  await completeEnrollment(page);
  await start(page);
  state.speakerMatch = false;
  await signal(page, 'speech');
  await expect(page.locator('.channel-panel').getByText('听到一个新声音，是谁？')).toBeVisible();
  await expect.poll(async () => (await summary(page)).known).toEqual([]);
  await page.locator('.channel-panel').getByLabel('选择已确认的人').selectOption(target.id);
  await page.locator('.channel-panel').getByRole('button', { name: '确认并记住' }).click();
  await expect.poll(async () => (await summary(page)).known).toEqual([target.id]);
  expect(state.asr).toEqual([]);
  expect(state.posts).toEqual([]);
  await button(page, '挂断').click();
  await released(page);

  await authorize(page);
  state.speakerMatch = true;
  await completeEnrollment(page);
  await start(page);
  state.speakerMatch = false;
  await signal(page, 'speech');
  await expect(page.locator('.channel-panel').getByRole('link', { name: /识别为「小王（同事）」/ })).toBeVisible();
  expect(state.asr).toEqual([]);
  expect(state.posts).toEqual([]);
  await button(page, '挂断').click();
  await released(page);
});

// ---------------------------------------------------------------------------------------------------------------
// 2026-12-21 AC1/3/4/10/11/12 additions. Page-side helpers read and write the raw IndexedDB records the way a
// backup restore would. Ciphertext never crosses the Playwright boundary: snapshots stay inside the page.
// ---------------------------------------------------------------------------------------------------------------
const statements = (page: Page) => {
  // Every state-changing API call the page makes, as METHOD path.
  const writes: string[] = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (request.method() !== 'GET' && url.pathname.startsWith('/api/'))
      writes.push(`${request.method()} ${url.pathname.replace(/^\/api\/(local|chat)/, '')}`);
  });
  return writes;
};

async function install(page: Page) {
  await page.evaluate(async () => {
    const scope = window as any;
    const path: string = '/src/speaker-storage.ts';
    scope.storage = await import(/* @vite-ignore */ path);
    // Open the database through the application code first, so every store exists before raw access.
    await scope.storage.speakerSummary('install-probe', 'campplus');
    const wrap = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const done = (tx: IDBTransaction) =>
      new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    const withDb = async <T>(action: (db: IDBDatabase) => Promise<T>) => {
      const db = await wrap(indexedDB.open('momo-speaker-identities', 2));
      try {
        return await action(db);
      } finally {
        db.close();
      }
    };
    const aad = (record: any) =>
      new TextEncoder().encode(
        record.epoch === undefined
          ? `${record.id}/${record.revision}`
          : `${record.id}/${record.revision}/${record.epoch}`
      );
    const deviceKey = () => withDb(db => wrap<CryptoKey>(db.transaction('keys').objectStore('keys').get('device-key')));
    const dump = () =>
      withDb(async db => {
        const records = await wrap<any[]>(db.transaction('identities').objectStore('identities').getAll());
        const names = await wrap<IDBValidKey[]>(db.transaction('epochs').objectStore('epochs').getAllKeys());
        const values = await wrap<unknown[]>(db.transaction('epochs').objectStore('epochs').getAll());
        return { records, epochs: Object.fromEntries(names.map((name, index) => [String(name), values[index]])) };
      });
    const mine = (name: string, users: string[]) =>
      users.some(user => name === user || name.startsWith(`head:${user}/`));
    scope.snaps = {} as Record<string, Awaited<ReturnType<typeof dump>>>;
    scope.raw = {
      // Metadata only: record ids, revisions, epochs and the epoch store.
      list: async () => {
        const { records, epochs } = await dump();
        return { records: records.map(({ id, revision, epoch }) => ({ id, revision, epoch })), epochs };
      },
      snap: async (name: string) => {
        scope.snaps[name] = await dump();
      },
      // Put copies back. `epochs` also restores the epoch and head entries, i.e. a restore of the whole profile.
      restore: (name: string, users: string[], epochs = false) =>
        withDb(async db => {
          const snapshot = scope.snaps[name];
          const tx = db.transaction(['identities', 'epochs'], 'readwrite');
          for (const record of snapshot.records)
            if (users.some(user => record.id.startsWith(`${user}/`))) tx.objectStore('identities').put(record);
          if (epochs) {
            // A restore of the whole profile also puts back the absence of an epoch entry.
            const names = await wrap<IDBValidKey[]>(tx.objectStore('epochs').getAllKeys());
            for (const key of names.map(String))
              if (mine(key, users) && !(key in snapshot.epochs)) tx.objectStore('epochs').delete(key);
            for (const [key, value] of Object.entries(snapshot.epochs))
              if (mine(key, users)) tx.objectStore('epochs').put(value, key);
          }
          await done(tx);
        }),
      // Rewrite the epoch field of a held copy, as someone editing the plaintext field would.
      relabel: async (name: string, user: string, epoch: number) => {
        for (const record of scope.snaps[name].records) if (record.id.startsWith(`${user}/`)) record.epoch = epoch;
      },
      putHead: (key: string, revision: string) =>
        withDb(async db => {
          const tx = db.transaction('epochs', 'readwrite');
          tx.objectStore('epochs').put(revision, key);
          await done(tx);
        }),
      decrypt: async (id: string) => {
        const record = (await dump()).records.find(item => item.id === id);
        return JSON.parse(
          new TextDecoder().decode(
            await crypto.subtle.decrypt(
              { name: 'AES-GCM', iv: Uint8Array.from(record.iv), additionalData: aad(record) },
              await deviceKey(),
              record.data
            )
          )
        );
      },
      // A record in the format written before epochs existed: no epoch field, additional data is id/revision.
      putLegacy: async (id: string, payload: unknown) => {
        // The device key is created by the first write.
        if (!(await deviceKey())) {
          await scope.storage.openSpeakerIdentity('key-probe', 'campplus', new AbortController().signal);
          await scope.storage.clearSpeakerIdentityUser('key-probe');
        }
        const revision = crypto.randomUUID();
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const data = await crypto.subtle.encrypt(
          { name: 'AES-GCM', iv, additionalData: aad({ id, revision }) },
          await deviceKey(),
          new TextEncoder().encode(JSON.stringify(payload))
        );
        await withDb(async db => {
          const tx = db.transaction('identities', 'readwrite');
          tx.objectStore('identities').put({ id, revision, iv: Array.from(iv), data });
          await done(tx);
        });
      },
      // A stored record as plain JSON, to carry it to another browser profile.
      exportRecord: async (id: string) => {
        const record = (await dump()).records.find(item => item.id === id);
        const bytes = new Uint8Array(record.data);
        return { ...record, data: btoa(String.fromCharCode(...bytes)) };
      },
      canDecrypt: async (exported: any) => {
        const record = { ...exported, data: Uint8Array.from(atob(exported.data), char => char.charCodeAt(0)).buffer };
        try {
          await crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: Uint8Array.from(record.iv), additionalData: aad(record) },
            await deviceKey(),
            record.data
          );
          return true;
        } catch {
          return false;
        }
      },
      // The same fixed plaintext under this profile's key: differs between two profiles.
      fingerprint: async () => {
        const data = await crypto.subtle.encrypt(
          { name: 'AES-GCM', iv: new Uint8Array(12) },
          await deviceKey(),
          new TextEncoder().encode('probe')
        );
        return Array.from(new Uint8Array(data), byte => byte.toString(16).padStart(2, '0')).join('');
      }
    };
  });
}
type Listing = { records: Array<{ id: string; revision: string; epoch?: number }>; epochs: Record<string, unknown> };
const listing = (page: Page) => page.evaluate(() => (window as any).raw.list()) as Promise<Listing>;
const idsOf = async (page: Page, user = 'local:demo') =>
  (await listing(page)).records.map(record => record.id).filter(id => id.startsWith(`${user}/`));

// Stored state used by the restore tests: one binding (source `first`) and one candidate (source `second`).
const seedStore = (page: Page, user: string) =>
  page.evaluate(async user => {
    const storage = (window as any).storage;
    const embedding = (index: number) => Array.from({ length: 192 }, (_, i) => (i === index ? 1 : 0));
    const writer = await storage.openSpeakerIdentity(user, 'campplus', new AbortController().signal);
    const now = Date.now();
    await writer.save({
      ...writer.state,
      known: [{ personId: 'p1', label: 'x', conversationId: 'first', embedding: embedding(1) }],
      pending: [
        {
          id: 'c1',
          count: 1,
          firstSeen: now,
          lastSeen: now,
          expiresAt: now + 86400000,
          conversationId: 'second',
          embedding: embedding(2)
        }
      ]
    });
  }, user);

for (const [name, remove] of [
  ['全部删除', () => (window as any).storage.clearSpeakerIdentityUser('local:demo')],
  ['删除来源会话', () => (window as any).storage.removeSpeakerIdentityConversation('local:demo', 'first')],
  ['删除人物', () => (window as any).storage.removeSpeakerIdentityPerson('local:demo', 'p1')],
  [
    '解绑（同一代次内的旧副本）',
    async () => {
      const writer = await (window as any).storage.openSpeakerIdentity(
        'local:demo',
        'campplus',
        new AbortController().signal
      );
      await writer.save({ ...writer.state, known: [] });
    }
  ]
] as const) {
  test(`307 · 恢复${name}前的密文快照后视为不存在并清除，其他账号不受影响`, async ({ page }) => {
    await setup(page);
    await install(page);
    await seedStore(page, 'local:demo');
    await seedStore(page, 'synthetic-a');
    await page.evaluate(() => (window as any).raw.snap('before'));
    const other = (await listing(page)).records.find(record => record.id === 'synthetic-a/campplus');
    expect(await summary(page)).toEqual({
      known: ['p1'],
      pending: [expect.objectContaining({ id: 'c1', count: 1 })]
    });

    await page.evaluate(remove);
    // The pre-delete copy goes back into the store, as a backup restore or a stale file copy would do.
    await page.evaluate(() => (window as any).raw.restore('before', ['local:demo']));
    expect(await idsOf(page)).toEqual(['local:demo/campplus']);
    // First read after the restore: the copy is not the current record, so it is dropped and purged.
    expect(await summary(page)).toEqual({ known: [], pending: [] });
    expect(await idsOf(page)).toEqual([]);
    // A new session starts empty, and the next write does not bring the copy back.
    const reopened = await page.evaluate(async () => {
      const writer = await (window as any).storage.openSpeakerIdentity(
        'local:demo',
        'campplus',
        new AbortController().signal
      );
      return writer.state;
    });
    expect(reopened).toEqual({ embeddingModel: 'campplus', pending: [], known: [] });
    expect(await summary(page)).toEqual({ known: [], pending: [] });
    // Another account is untouched, including its stored record revision.
    expect(await summary(page, 'synthetic-a')).toEqual({
      known: ['p1'],
      pending: [expect.objectContaining({ id: 'c1' })]
    });
    expect((await listing(page)).records.find(record => record.id === 'synthetic-a/campplus')).toEqual(other);
  });
}

test('307 · 旧格式记录仅在账号从未删除时迁移，已有删除代次时清除；篡改代次无法解密', async ({ page }) => {
  await setup(page);
  await install(page);
  const payload = (personId: string) => ({
    embeddingModel: 'campplus',
    known: [{ personId, conversationId: 'first', embedding: Array.from({ length: 192 }, (_, i) => (i === 3 ? 1 : 0)) }],
    pending: []
  });
  // A record from before epochs existed, on an account that has never deleted anything, is accepted and re-sealed.
  await page.evaluate(p => (window as any).raw.putLegacy('legacy-a/campplus', p), payload('old-person'));
  expect((await listing(page)).records.find(record => record.id === 'legacy-a/campplus')?.epoch).toBeUndefined();
  expect(await summary(page, 'legacy-a')).toEqual({ known: ['old-person'], pending: [] });
  expect((await listing(page)).records.find(record => record.id === 'legacy-a/campplus')?.epoch).toBe(0);
  expect(await page.evaluate(() => (window as any).raw.decrypt('legacy-a/campplus'))).toEqual(payload('old-person'));
  // After any deletion the account's epoch is above zero. An old-format copy cannot be told from a pre-delete one.
  await page.evaluate(() => (window as any).storage.clearSpeakerIdentityUser('legacy-b'));
  await page.evaluate(p => (window as any).raw.putLegacy('legacy-b/campplus', p), payload('old-person'));
  expect(await idsOf(page, 'legacy-b')).toEqual(['legacy-b/campplus']);
  expect(await summary(page, 'legacy-b')).toEqual({ known: [], pending: [] });
  expect(await idsOf(page, 'legacy-b')).toEqual([]);

  // Editing the epoch on an older copy does not help: the newest revision is remembered, and the epoch is part
  // of the authenticated data.
  await seedStore(page, 'forge');
  await page.evaluate(() => (window as any).raw.snap('stale'));
  await page.evaluate(() => (window as any).storage.clearSpeakerIdentityUser('forge'));
  const epoch = (await listing(page)).epochs.forge as number;
  expect(epoch).toBe(1);
  await page.evaluate(epoch => (window as any).raw.relabel('stale', 'forge', epoch), epoch);
  await page.evaluate(() => (window as any).raw.restore('stale', ['forge']));
  // The head does not match the old revision, so the forged copy is dropped before decryption.
  expect(await summary(page, 'forge')).toEqual({ known: [], pending: [] });
  expect(await idsOf(page, 'forge')).toEqual([]);
  // Forging the head as well leaves only the authenticated data: the record fails to decrypt and is not used.
  await page.evaluate(() => (window as any).raw.restore('stale', ['forge']));
  const revision = (await listing(page)).records.find(record => record.id === 'forge/campplus')!.revision;
  await page.evaluate(revision => (window as any).raw.putHead('head:forge/campplus', revision), revision);
  const refused = await page.evaluate(() =>
    (window as any).storage.speakerSummary('forge', 'campplus').then(
      () => 'accepted',
      () => 'rejected'
    )
  );
  expect(refused).toBe('rejected');
  // A later delete removes the record that cannot be decrypted instead of re-sealing it.
  await page.evaluate(() => (window as any).storage.clearSpeakerIdentityUser('forge'));
  expect(await idsOf(page, 'forge')).toEqual([]);
});

test('307 · 旧格式记录迁移并写入更新修订后，放回的旧格式副本视为不存在并清除', async ({ page }) => {
  await setup(page);
  await install(page);
  const payload = {
    embeddingModel: 'campplus',
    known: [{ personId: 'old-person', conversationId: 'first', embedding: Array.from({ length: 192 }, () => 0) }],
    pending: []
  };
  await page.evaluate(p => (window as any).raw.putLegacy('legacy-c/campplus', p), payload);
  expect(await summary(page, 'legacy-c')).toEqual({ known: ['old-person'], pending: [] });
  // A newer revision of the migrated record: the account never deleted anything, so its epoch is still 0.
  await page.evaluate(async () => {
    const writer = await (window as any).storage.openSpeakerIdentity(
      'legacy-c',
      'campplus',
      new AbortController().signal
    );
    await writer.save({ ...writer.state, known: [] });
  });
  expect((await listing(page)).epochs['legacy-c']).toBeUndefined();
  expect(await summary(page, 'legacy-c')).toEqual({ known: [], pending: [] });
  // The old-format copy comes back, as a backup restore would do. The head shows it was migrated: it is stale.
  await page.evaluate(p => (window as any).raw.putLegacy('legacy-c/campplus', p), payload);
  expect(await idsOf(page, 'legacy-c')).toEqual(['legacy-c/campplus']);
  expect(await summary(page, 'legacy-c')).toEqual({ known: [], pending: [] });
  expect(await idsOf(page, 'legacy-c')).toEqual([]);
});

test('307 · 已知限制：连同代次与最新修订一并恢复整份浏览器配置时，本机无法分辨', async ({ page }) => {
  await setup(page);
  await install(page);
  await seedStore(page, 'local:demo');
  await page.evaluate(() => (window as any).raw.snap('profile'));
  await page.evaluate(() => (window as any).storage.clearSpeakerIdentityUser('local:demo'));
  expect(await summary(page)).toEqual({ known: [], pending: [] });
  // The operating system puts the whole IndexedDB back, including the epoch and head entries.
  await page.evaluate(() => (window as any).raw.restore('profile', ['local:demo'], true));
  // Nothing inside the browser can tell this from the state before the deletion. The residue is documented
  // in docs/data-lifecycle.md. This test pins the limitation, it does not endorse it.
  expect((await summary(page)).known).toEqual(['p1']);
});

// Hold every GET /memory while armed. confirm, rebind and create all re-read the graph first, so a click made while
// the gate is closed is parked right before it would change a binding, and the test can revoke or delete meanwhile.
async function holdMemory(page: Page) {
  let gate = Promise.withResolvers<void>();
  const gated = { armed: false, held: 0 };
  await page.route('**/api/local/memory', async route => {
    if (gated.armed && route.request().method() === 'GET') {
      gated.held++;
      await gate.promise;
    }
    await route.fallback();
  });
  return {
    get held() {
      return gated.held;
    },
    arm() {
      gated.armed = true;
      gated.held = 0;
      gate = Promise.withResolvers<void>();
    },
    // New requests pass again, requests already parked stay parked.
    open() {
      gated.armed = false;
    },
    release() {
      gated.armed = false;
      gate.resolve();
    }
  };
}
const forbidden = /\/people|\/candidates|\/memory\/features|\/turns|\/transcribe|\/memory$/;

async function deleteEverything(page: Page, state: Awaited<ReturnType<typeof setup>>) {
  await page.route('**/api/local/deletions/**', route =>
    route.fulfill({ json: { complete: false, disabled: true, stages: [] } })
  );
  await page.route('**/api/local/deletions/preview', route =>
    route.fulfill({
      json: {
        key: 'all',
        items: [],
        cutoff: 0,
        revision: 'r1',
        turns: [],
        extras: [],
        fragments: [],
        facts: 0,
        files: 0
      }
    })
  );
  await page.route('**/api/local/deletions', route => {
    state.people = [];
    return route.fulfill({ status: 201, json: { id: 'd1', proof: 'p' } });
  });
  const memory = page.getByRole('region', { name: '记忆与数据' });
  await memory.getByRole('button', { name: '删除全部数据' }).click();
  await memory.getByRole('button', { name: '确认删除' }).click();
}

for (const [name, interrupt] of [
  ['撤回声纹授权', (page: Page) => identity(page).click()],
  ['撤回参与者同意', (page: Page) => consent(page).uncheck()],
  [
    '删除来源会话',
    async (page: Page) => {
      await page.route('**/api/local/conversations/first', route => route.fulfill({ status: 204 }));
      await button(page, '移除本会话').click();
      await answer(page, '移除');
    }
  ],
  ['删除全部数据', async (page: Page, state: Awaited<ReturnType<typeof setup>>) => deleteEverything(page, state)]
] as const) {
  test(`307 · 点击确认的同时${name}：不建立关联、不改人物，其他账号不受影响`, async ({ page }) => {
    test.setTimeout(90000);
    const writes = statements(page);
    const { state } = await candidate(page);
    await install(page);
    await seedStore(page, 'synthetic-a');
    if (name === '删除全部数据') await page.getByRole('heading', { name: '记忆与数据', exact: true }).click();
    const people = structuredClone(state.people);
    const panel = page.locator('.channel-panel');
    await panel.getByLabel('选择已确认的人').selectOption('classmate');
    const hold = await holdMemory(page);
    hold.arm();
    await panel.getByRole('button', { name: '确认并记住' }).click();
    await expect.poll(() => hold.held).toBeGreaterThan(0);

    await interrupt(page, state);
    await expect.poll(() => summary(page)).toEqual({ known: [], pending: [] });
    hold.release();
    // The parked confirm resumes now. Give it time to (wrongly) write, then check again.
    await page.waitForTimeout(600);
    expect(await summary(page)).toEqual({ known: [], pending: [] });
    expect(await idsOf(page)).not.toContain('local:demo/campplus-binding');
    await expect(page.getByText('已关联的声纹')).toHaveCount(0);
    expect(state.manualPeople).toEqual([]);
    if (name !== '删除全部数据') expect(state.people).toEqual(people);
    expect(writes.filter(item => forbidden.test(item))).toEqual([]);
    expect(await summary(page, 'synthetic-a')).toEqual({
      known: ['p1'],
      pending: [expect.objectContaining({ id: 'c1' })]
    });
  });
}

test('307 · 点击改绑的同时撤回声纹授权：不改指向，人物节点保留', async ({ page }) => {
  test.setTimeout(90000);
  const writes = statements(page);
  const { state } = await candidate(page);
  const panel = page.locator('.channel-panel');
  await panel.getByLabel('选择已确认的人').selectOption('classmate');
  await panel.getByRole('button', { name: '确认并记住' }).click();
  await expect.poll(async () => (await summary(page)).known).toEqual(['classmate']);
  const people = structuredClone(state.people);
  await panel.getByLabel('选择新的关联人物').selectOption('coworker');
  const hold = await holdMemory(page);
  hold.arm();
  await panel.getByRole('button', { name: '改绑', exact: true }).click();
  await expect.poll(() => hold.held).toBeGreaterThan(0);
  await identity(page).click();
  await expect.poll(() => summary(page)).toEqual({ known: [], pending: [] });
  hold.release();
  await page.waitForTimeout(600);
  expect(await summary(page)).toEqual({ known: [], pending: [] });
  expect(state.people).toEqual(people);
  expect(writes.filter(item => forbidden.test(item))).toEqual([]);
});

test('307 · 单独撤回声纹授权只清除本机声纹，保留图谱人物，其他账号不受影响', async ({ page }) => {
  const writes = statements(page);
  const { state } = await candidate(page);
  await install(page);
  await seedStore(page, 'synthetic-a');
  const panel = page.locator('.channel-panel');
  await panel.getByLabel('选择已确认的人').selectOption('classmate');
  await panel.getByRole('button', { name: '确认并记住' }).click();
  await expect.poll(async () => (await summary(page)).known).toEqual(['classmate']);
  const people = structuredClone(state.people);
  await identity(page).click();
  await expect(identity(page)).not.toBeChecked();
  await expect.poll(() => summary(page)).toEqual({ known: [], pending: [] });
  expect(await idsOf(page)).toEqual([]);
  expect(state.people).toEqual(people);
  expect(state.featureChanges).toEqual([]);
  // Only the local comparisons of the call itself: no people, memory, candidate or message write.
  expect(writes.filter(item => !item.endsWith('/speaker-embedding'))).toEqual([]);
  await page.getByRole('heading', { name: '记忆与数据', exact: true }).click();
  const row = page
    .getByRole('region', { name: '记忆与数据' })
    .locator('#memory-people')
    .locator('[data-person="classmate"]');
  await expect(row).toBeVisible();
  await expect(row).not.toContainText('本机已关联声纹');
  expect(await summary(page, 'synthetic-a')).toEqual({
    known: ['p1'],
    pending: [expect.objectContaining({ id: 'c1' })]
  });
  await button(page, '挂断').click();
  await released(page);
});

test('307 · 撤回并重连后重放旧确认任务无效，新会话的数据不被覆盖', async ({ page }) => {
  const { state } = await candidate(page);
  const old = await page.context().newPage();
  try {
    await old.goto('/local');
    await install(old);
    // The old window holds a writer from before the revocation and a confirm payload computed from it.
    expect(
      await old.evaluate(async () => {
        const storage = (window as any).storage;
        const writer = await storage.openSpeakerIdentity('local:demo', 'campplus', new AbortController().signal);
        const [first] = writer.state.pending;
        (window as any).replay = () =>
          writer.save({
            ...writer.state,
            known: [{ personId: 'classmate', label: 'x', conversationId: 'first', embedding: first.embedding }],
            pending: []
          });
        return writer.state.pending.length;
      })
    ).toBe(1);

    await identity(page).click();
    await expect.poll(() => summary(page)).toEqual({ known: [], pending: [] });
    expect(await old.evaluate(() => (window as any).replay())).toBe(false);
    expect(await summary(page)).toEqual({ known: [], pending: [] });

    // Reconnect: hang up, authorize again and hear a new stranger. A new session, and a new candidate.
    await button(page, '挂断').click();
    await released(page);
    await page.reload();
    await authorize(page);
    state.speakerMatch = true;
    await completeEnrollment(page);
    await start(page);
    state.speakerMatch = false;
    await signal(page, 'speech');
    await expect(page.getByText(/陌生声音 · 出现 1 次/)).toBeVisible();
    const fresh = await summary(page);
    expect(fresh.pending).toHaveLength(1);
    // Replaying the old task again changes nothing: not the binding, not the new candidate.
    expect(await old.evaluate(() => (window as any).replay())).toBe(false);
    expect(await summary(page)).toEqual(fresh);
    expect(state.posts).toEqual([]);
    expect(state.asr).toEqual([]);
    await button(page, '挂断').click();
    await released(page);
  } finally {
    await old.close();
  }
});

// --- AC1: only 306, no consent, enrolment incomplete, consent withdrawn with a late result ------------------------
const noVoiceprintWork = (state: Awaited<ReturnType<typeof setup>>, writes: string[]) => {
  expect(state.asr).toEqual([]);
  expect(state.posts).toEqual([]);
  expect(state.manualPeople).toEqual([]);
  expect(state.featureChanges).toEqual([]);
  // The only state-changing calls are the local comparisons themselves.
  expect(writes.filter(item => !item.endsWith('/speaker-embedding'))).toEqual([]);
};

test('307 · 只开 306 时旁人语音按 306 丢弃，不形成候选也不写存储', async ({ page }) => {
  const writes = statements(page);
  const state = await setup(page, ['first'], false, { speakerModel: 'campplus' });
  state.people = people;
  await owner(page).check();
  await expect(identity(page)).toBeDisabled();
  await completeEnrollment(page);
  await start(page);
  state.speakerMatch = false;
  await signal(page, 'speech');
  await expect(page.getByText('这段声音未通过本机声纹验证，已丢弃，请重说')).toBeVisible();
  expect(state.speakerEmbeddings).toBe(4);
  await expect(page.getByText('听到一个新声音，是谁？')).toHaveCount(0);
  await expect(page.locator('.speaker-candidates')).toHaveCount(0);
  await install(page);
  expect(await summary(page)).toEqual({ known: [], pending: [] });
  expect(await idsOf(page)).toEqual([]);
  noVoiceprintWork(state, writes);
  // The owner is still heard, and is not recorded either.
  state.speakerMatch = true;
  await signal(page, 'speech');
  await expect.poll(() => state.posts).toHaveLength(1);
  expect(await idsOf(page)).toEqual([]);
  await button(page, '挂断').click();
  await released(page);
});

test('307 · 参与者同意未勾选时无法开启记录，强行点击也不生效，旁人声音不留存', async ({ page }) => {
  const writes = statements(page);
  const state = await setup(page, ['first'], false, { speakerModel: 'campplus' });
  state.people = people;
  await owner(page).check();
  await expect(consent(page)).not.toBeChecked();
  await expect(identity(page)).toBeDisabled();
  await identity(page).click({ force: true });
  await expect(identity(page)).not.toBeChecked();
  await completeEnrollment(page);
  await start(page);
  state.speakerMatch = false;
  await signal(page, 'speech');
  await expect(page.getByText('这段声音未通过本机声纹验证，已丢弃，请重说')).toBeVisible();
  await expect(page.locator('.speaker-candidates')).toHaveCount(0);
  await install(page);
  expect(await summary(page)).toEqual({ known: [], pending: [] });
  expect(await idsOf(page)).toEqual([]);
  noVoiceprintWork(state, writes);
  await button(page, '挂断').click();
  await released(page);
});

test('307 · 本人登记未完成时不能通话，登记片段不形成候选，也不匹配旁人', async ({ page }) => {
  const writes = statements(page);
  const state = await setup(page, ['first'], false, { speakerModel: 'campplus' });
  state.people = people;
  await authorize(page);
  await install(page);
  await expect(button(page, '连续对话')).toBeDisabled();
  state.speakerMatch = false;
  await enrollSegment(page);
  await expect(page.getByText('已完成 1/3 段')).toBeVisible();
  await expect(button(page, '连续对话')).toBeDisabled();
  await enrollSegment(page);
  await expect(page.getByText('已完成 2/3 段')).toBeVisible();
  await expect(button(page, '连续对话')).toBeDisabled();
  await expect(page.locator('.speaker-candidates')).toHaveCount(0);
  expect(await summary(page)).toEqual({ known: [], pending: [] });
  expect(await idsOf(page)).toEqual(['local:demo/campplus']);
  expect((await page.evaluate(() => (window as any).raw.decrypt('local:demo/campplus'))).pending).toEqual([]);
  noVoiceprintWork(state, writes);
});

test('307 · 通话中撤回参与者同意，迟到的比对结果不产生候选、人物变更或新关联', async ({ page }) => {
  const writes = statements(page);
  const state = await setup(page, ['first'], false, { speakerModel: 'campplus' });
  state.people = people;
  await authorize(page);
  await completeEnrollment(page);
  await install(page);
  await start(page);
  const before = structuredClone(state.people);
  const entered = Promise.withResolvers<void>(),
    resume = Promise.withResolvers<void>();
  await page.route('**/speaker-embedding', async route => {
    entered.resolve();
    await resume.promise;
    await route.fallback();
  });
  state.speakerMatch = false;
  await signal(page, 'speech');
  await entered.promise;
  await consent(page).uncheck();
  await expect.poll(() => summary(page)).toEqual({ known: [], pending: [] });
  resume.resolve();
  await page.waitForTimeout(600);
  await expect(page.getByText('听到一个新声音，是谁？')).toHaveCount(0);
  await expect(page.locator('.speaker-candidates')).toHaveCount(0);
  expect(await summary(page)).toEqual({ known: [], pending: [] });
  expect(await idsOf(page)).toEqual([]);
  // Three enrolment clips and the one comparison that was in flight; nothing is compared after the withdrawal.
  expect(state.speakerEmbeddings).toBe(4);
  expect(state.people).toEqual(before);
  noVoiceprintWork(state, writes);
});

// --- AC3: voices that must never create, overwrite or bind a voiceprint ------------------------------------------
const unit = (...entries: Array<[number, number]>) => {
  const vector = Array<number>(192).fill(0);
  for (const [index, value] of entries) vector[index] = value;
  return vector;
};
// Local comparison, transcription and sending a message are what an ordinary call does.
const ordinaryCall = /\/(speaker-embedding|transcribe|turns)$/;
const recordOf = async (page: Page, user = 'local:demo') =>
  (await listing(page)).records.find(record => record.id === `${user}/campplus`);

// A call with the owner enrolled (vector 0) and a stranger (vector 1) confirmed as 小王（同学）.
async function bound(page: Page, options: Parameters<typeof setup>[3] = {}, speech: boolean = false) {
  const state = await setup(page, ['first'], speech, { speakerModel: 'campplus', ...options });
  state.people = people;
  await authorize(page);
  state.speakerMatch = true;
  await completeEnrollment(page);
  await install(page);
  await start(page);
  state.speakerVectorIndex = 1;
  await signal(page, 'speech');
  const panel = page.locator('.channel-panel');
  await panel.getByLabel('选择已确认的人').selectOption('classmate');
  await panel.getByRole('button', { name: '确认并记住' }).click();
  await expect
    .poll(async () => (await summary(page, speech ? 'synthetic-a' : 'local:demo')).known)
    .toEqual(['classmate']);
  state.speakerVectorIndex = undefined;
  return state;
}

test('307 · 本人的声音正常转写，不新建、覆盖或绑定声纹', async ({ page }) => {
  const writes = statements(page);
  const state = await bound(page);
  const stored = await recordOf(page);
  const known = await summary(page);
  const sent = writes.length;
  state.speakerMatch = true;
  await signal(page, 'speech');
  await expect.poll(() => state.posts).toHaveLength(1);
  expect(state.asr).toHaveLength(1);
  await signal(page, 'speech');
  await expect.poll(() => state.posts).toHaveLength(2);
  // Same stored record (no write at all), same binding, no candidate.
  expect(await recordOf(page)).toEqual(stored);
  expect(await summary(page)).toEqual(known);
  expect(known.pending).toEqual([]);
  await expect(page.getByText('听到一个新声音，是谁？')).toHaveCount(0);
  expect(writes.slice(sent).filter(item => !ordinaryCall.test(item))).toEqual([]);
  await button(page, '挂断').click();
  await released(page);
});

test('307 · 过短、分数不确定和本人与旁人混合的片段：不转写、不补发、不新建或改绑声纹', async ({ page }) => {
  const writes = statements(page);
  const state = await bound(page);
  const stored = await recordOf(page);
  const known = await summary(page);
  const notice = page.getByText('无法确定是哪位说话者，这段声音已丢弃，请单独重说', { exact: true });
  const owner = async () => {
    // A clear owner sentence clears the notice, so the next one is known to belong to the next clip.
    state.speakerVector = undefined;
    state.speakerVectorIndex = undefined;
    state.speakerMatch = true;
    const posts = state.posts.length;
    await signal(page, 'speech');
    await expect.poll(() => state.posts.length).toBe(posts + 1);
    await expect(notice).toHaveCount(0);
  };
  await owner();
  const posts = state.posts.length;
  const asr = state.asr.length;
  const sent = writes.length;

  // 1. A short segment: rejected before any comparison.
  const compared = state.speakerEmbeddings;
  await signal(page, 'segment');
  await expect(notice).toBeVisible();
  expect(state.speakerEmbeddings).toBe(compared);

  // 2. Not sure: the score is between the cutoffs (0.6 to the owner, 0.8 to the bound stranger).
  await owner();
  const before = state.speakerEmbeddings;
  state.speakerVector = unit([0, 0.6], [1, 0.8]);
  await signal(page, 'speech');
  await expect.poll(() => state.speakerEmbeddings).toBe(before + 1);
  await expect(notice).toBeVisible();

  // 3. Overlap, as a proxy: one embedding mixed from the owner and the bound stranger (there is no overlap detector,
  // only the fact that a mixed vector scores below the owner cutoff and is refused).
  await owner();
  state.speakerVector = unit([0, 0.55], [1, Math.sqrt(1 - 0.55 ** 2)]);
  await signal(page, 'speech');
  await expect.poll(() => state.speakerEmbeddings).toBe(before + 3);
  await expect(notice).toBeVisible();

  // 4. The owner mixed with a voice that is not recorded: it must not become a candidate either.
  await owner();
  state.speakerVector = unit([0, 0.55], [5, Math.sqrt(1 - 0.55 ** 2)]);
  await signal(page, 'speech');
  await expect.poll(() => state.speakerEmbeddings).toBe(before + 5);
  await expect(notice).toBeVisible();

  await page.waitForTimeout(500);
  // Nothing was transcribed or sent for these four clips (the three owner sentences are the only extra posts).
  expect(state.posts).toHaveLength(posts + 3);
  expect(state.asr).toHaveLength(asr + 3);
  expect(await recordOf(page)).toEqual(stored);
  expect(await summary(page)).toEqual(known);
  await expect(page.getByText('听到一个新声音，是谁？')).toHaveCount(0);
  expect(writes.slice(sent).filter(item => !ordinaryCall.test(item))).toEqual([]);
  await button(page, '挂断').click();
  await released(page);
});

test('307 · Momo 外放及其尾音期间的片段不比对、不建候选，尾音过后恢复处理', async ({ page }) => {
  test.setTimeout(90000);
  await page.addInitScript(() => {
    const browser = window as any;
    // A read-aloud that lasts until the test ends it, so playback and its tail can be placed exactly.
    browser.Audio = class extends window.Audio {
      override async play() {
        browser.speaking = this;
      }
    };
    browser.endSpeech = () => {
      browser.speechEndedAt = performance.now();
      browser.speaking.dispatchEvent(new Event('ended'));
    };
  });
  const state = await setup(page, ['first'], true, { speakerModel: 'campplus' });
  state.people = people;
  await authorize(page);
  state.speakerMatch = true;
  await completeEnrollment(page);
  await install(page);
  await start(page);
  await signal(page, 'speech');
  await expect.poll(() => state.posts.length).toBe(1);
  await page.waitForFunction(() => !!(window as any).speaking, undefined, { timeout: 15000 });
  await expect(button(page, '停止朗读')).toBeVisible();
  const posts = state.posts.length;
  const asr = state.asr.length;

  // During playback: the stranger's clip is not compared at all.
  state.speakerMatch = false;
  const compared = state.speakerEmbeddings;
  await signal(page, 'speech');
  await expect(page.getByText('无法确定是哪位说话者，这段声音已丢弃，请单独重说', { exact: true })).toBeVisible();
  await page.waitForTimeout(300);
  expect(state.speakerEmbeddings).toBe(compared);
  expect(await summary(page, 'synthetic-a')).toEqual({ known: [], pending: [] });

  // Playback ends. A clip sent at once is still inside the tail (clip length plus 864 ms): not compared either.
  await page.evaluate(() => (window as any).endSpeech());
  await expect(button(page, '停止朗读')).toHaveCount(0);
  const offsets: number[] = [];
  const speak = async () =>
    offsets.push(
      await page.evaluate(() => {
        const offset = performance.now() - (window as any).speechEndedAt;
        (window as any).notify('speech');
        return offset;
      })
    );
  await speak();
  expect(offsets[0]).toBeLessThan(2000);
  await page.waitForTimeout(300);
  expect(state.speakerEmbeddings).toBe(compared);
  expect(await summary(page, 'synthetic-a')).toEqual({ known: [], pending: [] });

  // After the tail the same voice is processed again and recorded as a candidate.
  await expect
    .poll(
      async () => {
        await speak();
        return state.speakerEmbeddings;
      },
      { intervals: [500], timeout: 20000 }
    )
    .toBeGreaterThan(compared);
  expect(offsets.filter(offset => offset >= 2864).length).toBeGreaterThan(0);
  // Only clips sent after the tail reached the comparison.
  expect(state.speakerEmbeddings - compared).toBeLessThanOrEqual(offsets.filter(offset => offset >= 2864).length);
  await expect(page.getByText('听到一个新声音，是谁？')).toBeVisible();
  expect(state.posts).toHaveLength(posts);
  expect(state.asr).toHaveLength(asr);
  await button(page, '挂断').click();
  await released(page);
});

// --- AC4: the 24 hour boundary, with the browser's wall clock moved (no timers are faked) -------------------------
const graphPanel = (page: Page) => page.getByRole('complementary', { name: '记忆与数据' });

// Two sightings in a call, then hang up. The review window ends 24 hours after the hangup.
async function hungUp(page: Page) {
  const { state } = await candidate(page);
  await button(page, '挂断').click();
  await released(page);
  await expect.poll(async () => (await summary(page)).pending[0]?.expiresAt).toBeGreaterThan(Date.now());
  const [pending] = (await summary(page)).pending;
  return { state, id: pending!.id, expiresAt: pending!.expiresAt };
}
async function openReview(page: Page) {
  await page.getByRole('heading', { name: '记忆与数据', exact: true }).click();
  const graph = graphPanel(page);
  await graph.getByRole('button', { name: /待确认声音 1/ }).click();
  const row = graph.locator('.speaker-candidate');
  await expect(row).toHaveCount(1);
  await graph.getByLabel('选择已确认的人').selectOption('classmate');
  return { graph, row };
}
const confirmButton = (page: Page) => graphPanel(page).getByRole('button', { name: '确认并记住' });

test('307 · 挂断后 23 小时 59 分仍可见，原账号可补认', async ({ page }) => {
  const { expiresAt } = await hungUp(page);
  await page.clock.setSystemTime(new Date(expiresAt - 60_000));
  expect(await page.evaluate(() => Date.now())).toBeGreaterThanOrEqual(expiresAt - 60_000);
  expect((await summary(page)).pending).toHaveLength(1);
  await openReview(page);
  await confirmButton(page).click();
  await expect.poll(() => summary(page)).toEqual({ known: ['classmate'], pending: [] });
});

test('307 · 24 小时整点击确认被拒绝：候选从界面消失，不建立关联', async ({ page }) => {
  const { state, expiresAt } = await hungUp(page);
  await install(page);
  await page.clock.setSystemTime(new Date(expiresAt - 60_000));
  const { row } = await openReview(page);
  // Park the periodic re-reads so the stale row is still on screen when the time passes and the click lands.
  const hold = await holdMemory(page);
  hold.arm();
  await page.clock.setSystemTime(new Date(expiresAt));
  hold.open();
  await confirmButton(page).click();
  // The next periodic read is up to 3 s away. The refusal itself must take the candidate off the screen.
  await expect(row).toHaveCount(0, { timeout: 1000 });
  hold.release();
  expect(await summary(page)).toEqual({ known: [], pending: [] });
  expect(state.manualPeople).toEqual([]);
  // The expired features are gone from the stored record as well, not only hidden.
  expect((await page.evaluate(() => (window as any).raw.decrypt('local:demo/campplus'))).pending).toEqual([]);
});

test('307 · 到期后不再可见：界面和图谱入口在下一次刷新时一并消失', async ({ page }) => {
  const { expiresAt } = await hungUp(page);
  await page.getByRole('heading', { name: '记忆与数据', exact: true }).click();
  const graph = graphPanel(page);
  await expect(graph.getByRole('button', { name: /待确认声音 1/ })).toBeVisible();
  await page.clock.setSystemTime(new Date(expiresAt));
  await expect(graph.getByRole('button', { name: /待确认声音/ })).toHaveCount(0, { timeout: 15000 });
  expect(await summary(page)).toEqual({ known: [], pending: [] });
});

test('307 · 到期后同一个声音再次出现是新候选，期限从重新记录起算，不匹配旧候选', async ({ page }) => {
  const { state, id, expiresAt } = await hungUp(page);
  await page.clock.setSystemTime(new Date(expiresAt + 1000));
  await authorize(page);
  state.speakerMatch = true;
  await completeEnrollment(page);
  await start(page);
  state.speakerMatch = false;
  await signal(page, 'speech');
  await expect(page.getByText(/陌生声音 · 出现 1 次/)).toBeVisible();
  await expect(page.getByText(/陌生声音 · 出现 2 次/)).toHaveCount(0);
  const { pending } = await summary(page);
  expect(pending).toHaveLength(1);
  expect(pending[0]?.id).not.toBe(id);
  expect(pending[0]?.count).toBe(1);
  expect(pending[0]?.firstSeen).toBeGreaterThan(expiresAt);
  expect(state.posts).toEqual([]);
  expect(state.asr).toEqual([]);
  await button(page, '挂断').click();
  await released(page);
  // The new window runs from this hangup, not from the expired one.
  await expect.poll(async () => (await summary(page)).pending[0]?.expiresAt).toBeGreaterThan(expiresAt + 3600_000);
});

test('307 · 关闭浏览器期间到期：密文留在磁盘，下次读取先清除再使用，离线也成立', async ({ page, context }) => {
  const { expiresAt } = await hungUp(page);
  await install(page);
  const stored = (await listing(page)).records.find(record => record.id === 'local:demo/campplus')!;
  expect((await page.evaluate(() => (window as any).raw.decrypt('local:demo/campplus'))).pending).toHaveLength(1);
  // Nothing is running that could purge it: close the page, then let more than 24 hours pass.
  await page.close();
  await context.clock.setSystemTime(new Date(expiresAt + 3600_000));
  const reopened = await context.newPage();
  try {
    // Same origin, but not the application: nothing reads the record yet.
    await reopened.route('**/__raw', route =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>raw</title>' })
    );
    await reopened.goto('/__raw');
    expect(await reopened.evaluate(() => Date.now())).toBeGreaterThan(expiresAt);
    await install(reopened);
    const untouched = (await listing(reopened)).records.find(record => record.id === 'local:demo/campplus')!;
    expect(untouched.revision).toBe(stored.revision);
    const before = await reopened.evaluate(() => (window as any).raw.decrypt('local:demo/campplus'));
    expect(before.pending).toHaveLength(1);
    expect(before.pending[0].expiresAt).toBeLessThanOrEqual(expiresAt);
    // First read, with the network gone: the expired candidate is not returned and is rewritten out of the record.
    await context.setOffline(true);
    expect(await summary(reopened)).toEqual({ known: [], pending: [] });
    const after = (await listing(reopened)).records.find(record => record.id === 'local:demo/campplus')!;
    expect(after.revision).not.toBe(stored.revision);
    expect((await reopened.evaluate(() => (window as any).raw.decrypt('local:demo/campplus'))).pending).toEqual([]);
  } finally {
    await context.setOffline(false);
    await reopened.close();
  }
});

// --- AC10: accounts, devices and switching authorization off ------------------------------------------------------
test('307 · 同机切换账号：只可选本账号已确认的非宠物人物，不读取、套用或绑定他人的声纹', async ({ page, context }) => {
  test.setTimeout(120000);
  const { state } = await candidate(page);
  const panel = page.locator('.channel-panel');
  await panel.getByLabel('选择已确认的人').selectOption('classmate');
  await panel.getByRole('button', { name: '确认并记住' }).click();
  await expect.poll(async () => (await summary(page)).known).toEqual(['classmate']);
  state.speakerVectorIndex = 2;
  await signal(page, 'speech');
  await expect.poll(async () => (await summary(page)).pending).toHaveLength(1);
  await button(page, '挂断').click();
  await released(page);
  await install(page);
  const accountA = await summary(page);
  const recordA = await recordOf(page);

  // Another account signs in on the same machine and browser profile. Its graph has a pet, an unconfirmed and an
  // ended person next to the one friend it can choose.
  const other = await context.newPage();
  try {
    const writes = statements(other);
    const stateB = await setup(other, ['first'], false, { speakerModel: 'campplus', user: 'local:b' });
    stateB.people = [
      person('b-friend', '小李', 'friend'),
      person('b-cat', '咪咪', 'pet'),
      { ...person('b-draft', '小张', 'friend'), state: 'pending' },
      { ...person('b-gone', '老赵', 'friend'), state: 'ended' }
    ];
    expect(await summary(other, 'local:b')).toEqual({ known: [], pending: [] });
    await authorize(other);
    stateB.speakerMatch = true;
    await completeEnrollment(other);
    await start(other);
    // The same voice that account A bound to 小王（同学）: for account B it is a stranger.
    stateB.speakerVectorIndex = 1;
    await signal(other, 'speech');
    const bPanel = other.locator('.channel-panel');
    await expect(bPanel.getByText('听到一个新声音，是谁？')).toBeVisible();
    await expect(bPanel.getByText(/陌生声音 · 出现 1 次/)).toBeVisible();
    await expect(bPanel.getByRole('link', { name: /识别为「/ })).toHaveCount(0);
    await expect(bPanel.getByLabel('选择已确认的人').locator('option')).toHaveText(['选择已确认的人', '小李（朋友）']);
    await expect.poll(async () => (await summary(other, 'local:b')).pending).toHaveLength(1);

    // Force a person of account A into the list and confirm: the current graph does not contain it.
    await other.evaluate(() => {
      const select = document.querySelector('.channel-panel .speaker-candidate select') as HTMLSelectElement;
      select.append(new Option('小王（同学）', 'classmate'));
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, 'classmate');
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await bPanel.getByRole('button', { name: '确认并记住' }).click();
    await other.waitForTimeout(500);
    expect((await summary(other, 'local:b')).known).toEqual([]);
    await expect(bPanel.getByText('已关联的声纹')).toHaveCount(0);
    expect(stateB.manualPeople).toEqual([]);
    expect(writes.filter(item => forbidden.test(item))).toEqual([]);
    await button(other, '挂断').click();
    await released(other);
  } finally {
    await other.close();
  }
  // Back to account A: nothing of it was read, changed or replaced.
  expect(await summary(page)).toEqual(accountA);
  expect(await recordOf(page)).toEqual(recordA);
  expect(await idsOf(page, 'local:b')).toEqual(['local:b/campplus']);
});

test('307 · 同账号换设备：另一台设备读不到也套用不了本机声纹，两台的密钥各自独立', async ({ page, browser }) => {
  test.setTimeout(120000);
  const { state } = await candidate(page);
  await page.locator('.channel-panel').getByLabel('选择已确认的人').selectOption('classmate');
  await page.locator('.channel-panel').getByRole('button', { name: '确认并记住' }).click();
  await expect.poll(async () => (await summary(page)).known).toEqual(['classmate']);
  await button(page, '挂断').click();
  await released(page);
  await install(page);
  const exported = await page.evaluate(() => (window as any).raw.exportRecord('local:demo/campplus'));
  const keyOne = await page.evaluate(() => (window as any).raw.fingerprint());
  expect(state.people).toEqual(people);

  // A second browser profile is a second device: its own IndexedDB and its own non-extractable key.
  const device = await browser.newContext({
    baseURL: test.info().project.use.baseURL,
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai'
  });
  try {
    const second = await device.newPage();
    const stateTwo = await setup(second, ['first'], false, { speakerModel: 'campplus' });
    stateTwo.people = people;
    await install(second);
    expect(await summary(second)).toEqual({ known: [], pending: [] });
    expect(await idsOf(second)).toEqual([]);
    await authorize(second);
    stateTwo.speakerMatch = true;
    await completeEnrollment(second);
    await start(second);
    // The voice bound on the first device is a stranger here: no match, a new candidate.
    stateTwo.speakerVectorIndex = 1;
    await signal(second, 'speech');
    await expect(second.getByText(/陌生声音 · 出现 1 次/)).toBeVisible();
    await expect(second.locator('.channel-panel').getByRole('link', { name: /识别为「/ })).toHaveCount(0);
    expect((await summary(second)).known).toEqual([]);
    expect(await second.evaluate(() => (window as any).raw.fingerprint())).not.toBe(keyOne);
    // The record of the first device cannot be opened with the second device's key.
    expect(await second.evaluate(record => (window as any).raw.canDecrypt(record), exported)).toBe(false);
    expect(await page.evaluate(record => (window as any).raw.canDecrypt(record), exported)).toBe(true);
    expect(stateTwo.posts).toEqual([]);
    expect(stateTwo.asr).toEqual([]);
    await button(second, '挂断').click();
    await released(second);
  } finally {
    await device.close();
  }
  expect((await summary(page)).known).toEqual(['classmate']);
});

for (const [name, turnOff] of [
  ['关闭记录新声纹', (page: Page) => identity(page).click()],
  [
    '关闭身边的人',
    async (page: Page) => {
      await page.getByRole('heading', { name: '记忆与数据', exact: true }).click();
      const memory = page.getByRole('region', { name: '记忆与数据' });
      await memory.getByRole('checkbox', { name: '记住我提到的家人、朋友和同事（试验）' }).click();
    }
  ]
] as const) {
  test(`307 · ${name}时仍在途的比对结果不写回，之后也不再匹配旁人`, async ({ page }) => {
    const writes = statements(page);
    const state = await setup(page, ['first'], false, { speakerModel: 'campplus' });
    state.people = people;
    await authorize(page);
    state.speakerMatch = true;
    await completeEnrollment(page);
    await install(page);
    await start(page);
    const entered = Promise.withResolvers<void>(),
      resume = Promise.withResolvers<void>();
    await page.route('**/speaker-embedding', async route => {
      entered.resolve();
      await resume.promise;
      await route.fallback();
    });
    state.speakerMatch = false;
    await signal(page, 'speech');
    await entered.promise;
    await turnOff(page);
    await expect(identity(page)).not.toBeChecked();
    await expect.poll(() => summary(page)).toEqual({ known: [], pending: [] });
    resume.resolve();
    await page.waitForTimeout(600);
    await expect(page.getByText('听到一个新声音，是谁？')).toHaveCount(0);
    expect(await summary(page)).toEqual({ known: [], pending: [] });
    // Whatever record remains holds no candidate and no binding.
    for (const id of await idsOf(page)) {
      const stored = await page.evaluate(id => (window as any).raw.decrypt(id), id);
      expect([stored.known, stored.pending]).toEqual([[], []]);
    }
    // Later strangers are neither recorded nor matched, only refused as under 306.
    const compared = state.speakerEmbeddings;
    await signal(page, 'speech');
    await expect(page.getByText('这段声音未通过本机声纹验证，已丢弃，请重说')).toBeVisible();
    expect(state.speakerEmbeddings).toBe(compared + 1);
    expect(await summary(page)).toEqual({ known: [], pending: [] });
    expect(state.asr).toEqual([]);
    expect(state.posts).toEqual([]);
    expect(writes.filter(item => forbidden.test(item) && !item.includes('/memory/features'))).toEqual([]);
    await button(page, '挂断').click();
    await released(page);
  });
}

// --- AC12: privacy audit ------------------------------------------------------------------------------------------
// Two voices with unmistakable numbers, so a copy of either one anywhere (request, log, web storage) is found by text.
function distinctVoices() {
  const wave = (phase: number, rate: number) => Array.from({ length: 192 }, (_, i) => Math.sin(i * rate + phase));
  const norm = (v: number[]) => Math.sqrt(v.reduce((sum, x) => sum + x * x, 0));
  const dot = (a: number[], b: number[]) => a.reduce((sum, x, i) => sum + x * b[i]!, 0);
  const owner = wave(0.3, 0.37).map(x => x / norm(wave(0.3, 0.37)));
  const raw = wave(1.1, 0.91);
  const along = dot(raw, owner);
  const orthogonal = raw.map((x, i) => x - along * owner[i]!);
  const stranger = orthogonal.map(x => x / norm(orthogonal));
  const round = (v: number[]) => v.map(x => Math.round(x * 1e6) / 1e6);
  return { owner: round(owner), stranger: round(stranger) };
}

async function webStorage(page: Page) {
  return page.evaluate(async () => {
    const dump = (area: Storage) => Object.fromEntries(Object.keys(area).map(key => [key, area.getItem(key)]));
    const open = async (name: string) => {
      const request = indexedDB.open(name);
      return new Promise<IDBDatabase>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    };
    const names = (await indexedDB.databases()).map(({ name }) => name!);
    const databases: Record<string, Record<string, unknown[]>> = {};
    for (const name of names) {
      const db = await open(name);
      databases[name] = {};
      for (const store of [...db.objectStoreNames]) {
        databases[name]![store] = await new Promise<unknown[]>((resolve, reject) => {
          const request = db.transaction(store).objectStore(store).getAll();
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
      }
      db.close();
    }
    const summarize = (value: unknown) =>
      value instanceof CryptoKey
        ? { cryptoKey: true, extractable: value.extractable }
        : value && typeof value === 'object'
          ? Object.fromEntries(
              Object.entries(value).map(([key, item]) => [
                key,
                item instanceof ArrayBuffer ? { bytes: item.byteLength } : item
              ])
            )
          : value;
    return {
      local: dump(localStorage),
      session: dump(sessionStorage),
      caches: await caches.keys(),
      workers: (await navigator.serviceWorker?.getRegistrations?.())?.length ?? 0,
      names,
      stores: Object.fromEntries(
        Object.entries(databases).map(([name, stores]) => [
          name,
          Object.fromEntries(Object.entries(stores).map(([store, rows]) => [store, rows.map(summarize)]))
        ])
      )
    };
  });
}

for (const model of ['本机', 'OpenAI'] as const)
  test(`307 AC12 · 选择${model}聊天模型：正常、失败、取消和删除路径上，声纹与候选只在本机密文中，不出现在请求、日志和浏览器存储里`, async ({
    page,
    context
  }) => {
    test.setTimeout(180000);
    const origin = new URL(test.info().project.use.baseURL!).origin;
    const voices = distinctVoices();
    const needles = [...voices.owner, ...voices.stranger]
      .map(String)
      .filter(text => text.replace('-', '').length >= 8)
      .slice(0, 40);
    expect(needles.length).toBeGreaterThan(20);
    const sent: Array<{ method: string; url: URL; text: string; type: string; turn?: Record<string, unknown> }> = [];
    const logs: string[] = [];
    const errors: string[] = [];
    const sockets: string[] = [];
    page.on('request', request => {
      const url = new URL(request.url());
      sent.push({
        method: request.method(),
        url,
        type: request.resourceType(),
        text: `${request.url()}\n${JSON.stringify(request.headers())}\n${request.postDataBuffer()?.toString('latin1') ?? ''}`,
        turn: request.method() === 'POST' && url.pathname.endsWith('/turns') ? request.postDataJSON() : undefined
      });
    });
    page.on('console', message => logs.push(`${message.type()} ${message.text()}`));
    page.on('pageerror', error => errors.push(error.message));
    page.on('websocket', socket => sockets.push(socket.url()));

    const state = await setup(page, ['first', 'second'], false, { speakerModel: 'campplus', openai: true });
    state.people = people;
    if (model === 'OpenAI') await page.getByRole('combobox', { name: '聊天模型' }).first().selectOption('openai');
    await install(page);
    const ids: string[] = [];
    const attackText = () => JSON.stringify([logs, errors]);
    // The state of the browser at one moment. A record may exist; it must be sealed and its payload minimal.
    async function audit(label: string, expectRecord: boolean) {
      const found = await webStorage(page);
      const plain = JSON.stringify([found.local, found.session]);
      expect(plain, label).not.toMatch(speakerData);
      expect(plain, label).not.toMatch(vectorLike);
      for (const needle of needles) expect(plain, label).not.toContain(needle);
      expect(found.caches, label).toEqual([]);
      expect(found.workers, label).toBe(0);
      expect(JSON.stringify(await context.cookies()), label).not.toMatch(speakerData);
      expect(found.names, label).toEqual(['momo-speaker-identities']);
      const database = found.stores['momo-speaker-identities']!;
      expect(Object.keys(database).sort(), label).toEqual(['epochs', 'identities', 'keys']);
      // The key cannot be exported. Records are ciphertext with bookkeeping fields only.
      expect(database.keys!.length, label).toBeLessThanOrEqual(1);
      for (const key of database.keys!) expect(key, label).toEqual({ cryptoKey: true, extractable: false });
      const rows = database.identities!.filter((row: any) => row.id.startsWith('local:demo/'));
      expect(rows.length > 0, label).toBe(expectRecord);
      for (const row of rows as any[]) {
        expect(Object.keys(row).sort(), label).toEqual(['data', 'epoch', 'id', 'iv', 'revision']);
        expect(typeof row.data.bytes, label).toBe('number');
        expect(JSON.stringify(row), label).not.toMatch(/embedding|voiceprint|声纹|classmate/i);
        for (const needle of needles) expect(JSON.stringify(row), label).not.toContain(needle);
      }
      // The epoch store holds an integer per account and a revision id per record, nothing else.
      for (const row of database.epochs!) expect(['number', 'string'], label).toContain(typeof row);
      if (expectRecord) {
        const payload = await page.evaluate(() => (window as any).raw.decrypt('local:demo/campplus'));
        expect(Object.keys(payload).sort(), label).toEqual(['embeddingModel', 'known', 'pending']);
        for (const item of payload.known)
          expect(Object.keys(item).sort(), label).toEqual(['conversationId', 'embedding', 'personId']);
        for (const item of payload.pending)
          expect(Object.keys(item).sort(), label).toEqual([
            'conversationId',
            'count',
            'embedding',
            'expiresAt',
            'firstSeen',
            'id',
            'lastSeen'
          ]);
        for (const item of [...payload.known, ...payload.pending]) expect(item.embedding, label).toHaveLength(192);
        return payload as { known: Array<{ personId: string }>; pending: unknown[] };
      }
      expect(JSON.stringify(database.epochs), label).not.toMatch(/head:/);
    }

    // Opening the database for the probe creates it empty. That is not a record.
    await audit('authorization not given', false);
    await authorize(page);
    state.speakerVector = voices.owner;
    await completeEnrollment(page);
    state.transcribe = async () => ({ json: { text: '你好呀' } });
    await start(page);
    state.speakerVector = voices.stranger;
    await signal(page, 'speech');
    await expect(page.getByText(/陌生声音 · 出现 1 次/)).toBeVisible();
    await signal(page, 'speech');
    await expect(page.getByText(/陌生声音 · 出现 2 次/)).toBeVisible();
    ids.push(...(await summary(page)).pending.map(item => item.id));
    expect(ids).toHaveLength(1);
    await audit('candidate', true);
    const panel = page.locator('.channel-panel');
    await panel.getByLabel('选择已确认的人').selectOption('classmate');
    await panel.getByRole('button', { name: '确认并记住' }).click();
    await expect.poll(async () => (await summary(page)).known).toEqual(['classmate']);
    const bound = await audit('confirmed', true);
    expect(bound?.known.map(item => item.personId)).toEqual(['classmate']);
    // The owner speaks: the chat model gets text only. Then the bound voice is recognized and not transcribed.
    state.speakerVector = voices.owner;
    await signal(page, 'speech');
    await expect.poll(() => state.posts.length).toBe(1);
    state.speakerVector = voices.stranger;
    await signal(page, 'speech');
    await expect(panel.getByRole('link', { name: /识别为「小王（同学）」/ })).toBeVisible();
    expect(state.asr).toHaveLength(1);

    // Failure: the voice service answers 503. The call ends, nothing about the voices changes.
    const revision = (await recordOf(page))!.revision;
    await page.route('**/speaker-embedding', route => route.fulfill({ status: 503 }), { times: 1 });
    await signal(page, 'speech');
    await released(page);
    await expect(page.getByText(/声纹模型不可用/)).toBeVisible();
    await audit('after failure', true);

    // Cancel: authorize again, start a new enrolment sample and cancel it.
    await authorize(page);
    await page.evaluate(() => ((window as any).previousWorker = (window as any).worker));
    await button(page, '录入声音').click();
    await expect.poll(() => active(page)).toBe('live');
    await button(page, '取消录入').click();
    await released(page);
    expect((await recordOf(page))!.revision).toBe(revision);
    await audit('after cancel', true);

    // Delete: withdraw the saving authorization. No record and no head remain, the person is untouched.
    await identity(page).click();
    await expect(identity(page)).not.toBeChecked();
    await expect.poll(() => summary(page)).toEqual({ known: [], pending: [] });
    expect(await idsOf(page)).toEqual([]);
    await audit('after delete', false);

    // Network: loopback only, and only the local comparison, the local transcription and a text message are sent.
    expect(sent.filter(item => item.url.origin !== origin).map(item => item.url.href)).toEqual([]);
    expect(sockets.filter(url => !url.startsWith(origin.replace(/^http/, 'ws') + '/'))).toEqual([]);
    expect(sent.filter(item => item.type === 'ping')).toEqual([]);
    const writes = sent
      .filter(item => item.url.pathname.startsWith('/api/') && item.method !== 'GET')
      .map(
        item =>
          `${item.method} ${item.url.pathname.replace(/^\/api\/local/, '').replace(/conversations\/[^/]+/, 'conversations/*')}`
      );
    expect(new Set(writes)).toEqual(
      new Set(['POST /speaker-embedding', 'POST /transcribe', 'POST /conversations/*/turns'])
    );
    for (const item of sent.filter(item => item.url.pathname.endsWith('/speaker-embedding'))) {
      expect(item.method).toBe('POST');
      expect(item.url.search).toBe('');
    }
    // No outbound request, header or body holds a copy of either voice, a candidate id, the person bound to a voice,
    // or any voiceprint wording. (Audio clips go to the same-origin endpoints above and are binary.)
    const outbound = sent.filter(item => item.url.pathname.startsWith('/api/')).map(item => item.text);
    for (const text of outbound) {
      expect(text).not.toMatch(vectorLike);
      expect(text).not.toMatch(/embedding"|voiceprint|声纹|classmate/i);
      for (const needle of needles) expect(text).not.toContain(needle);
      for (const id of ids) expect(text).not.toContain(id);
    }
    const turns = sent.map(item => item.turn).filter(Boolean) as Array<Record<string, unknown>>;
    expect(turns).toHaveLength(1);
    expect(Object.keys(turns[0]!).sort()).toEqual(
      model === 'OpenAI' ? ['client_message_id', 'externalModel', 'input'] : ['client_message_id', 'input']
    );
    expect(turns[0]!.input).toBe('你好呀');
    // Console and page errors.
    expect(errors).toEqual([]);
    expect(logs.filter(line => speakerData.test(line) || vectorLike.test(line))).toEqual([]);
    const text = attackText();
    for (const needle of needles) expect(text).not.toContain(needle);
    for (const id of ids) expect(text).not.toContain(id);
  });
