import { expect, test, type Page } from '@playwright/test';
import { button, completeEnrollment, released, setup, signal, start } from './voice-fixture.ts';

test.use({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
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
  await button(page, '会话 1').click();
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
  await button(page, '会话 2').click();
  await released(page);
  await expect(page).toHaveURL(/\/local\/first$/);
  await page.route('**/api/local/conversations/first', route => {
    conversations.shift();
    return route.fulfill({ status: 204 });
  });
  page.once('dialog', dialog => dialog.accept());
  await button(page, '移除本会话').click();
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
  const candidates = page.locator('.speaker-candidates');
  state.speakerVectorIndex = 1;
  await signal(page, 'speech');
  const firstCandidate = candidates.locator('.speaker-candidate');
  await expect(firstCandidate).toHaveCount(1);
  await firstCandidate.getByLabel('选择已确认的人').selectOption(firstPerson.id);
  await firstCandidate.getByRole('button', { name: '确认并记住' }).click();
  await expect.poll(async () => (await summary(page)).known).toEqual([firstPerson.id]);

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
  await page.getByText('记忆与数据', { exact: true }).click();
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

  await page.getByText('记忆与数据', { exact: true }).click();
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
  const graph = page.getByRole('complementary', { name: '记忆与设计' });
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

  await page.getByText('记忆与数据', { exact: true }).click();
  const memory = page.getByRole('region', { name: '记忆与数据' });
  const sourceRow = memory.locator('#memory-people').locator(`[data-person="${source.id}"]`);
  await sourceRow.getByLabel('合并到…').selectOption(target.id);
  await sourceRow.getByRole('button', { name: '合并' }).click();
  await expect.poll(async () => (await summary(page)).known).toEqual([]);
  await expect(memory.locator('#memory-people').locator(`[data-person="${source.id}"]`)).toHaveCount(0);
  await expect(memory.locator('#memory-people').locator(`[data-person="${target.id}"]`)).not.toContainText(
    '本机已关联声纹'
  );

  await button(page, '会话 2').click();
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
