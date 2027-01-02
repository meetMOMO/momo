import { expect, test, type Page } from '@playwright/test';
import { problems, toast } from './overlays.ts';

// MOMO-US-115 in the browser, with a mocked chat API: from the reply that says what was kept to that entry on the memory
// page, rewording it, being told why a rewording was refused, and forgetting it. What the server keeps and gives to the
// model is covered by notes.integration.ts.
test.use({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: { width: 1280, height: 800 } });

async function mock(page: Page) {
  const server = {
    notes: [] as any[],
    candidates: [] as any[],
    facts: [] as any[],
    named: undefined as any[] | undefined,
    others: undefined as boolean | undefined,
    refuse: undefined as string | undefined,
    ...{ down: 0, enabled: true },
    // How often the list was read, and what its answer or that of a deletion waits for.
    ...{ reads: 0, reading: undefined as Promise<void> | undefined, deleting: undefined as Promise<void> | undefined },
    // How many times the export is asked for before it is there, and how often it was. `lost` answers one of those.
    ...{
      ready: Infinity,
      asked: 0,
      exports: 0,
      gone: false,
      lost: undefined as ((asked: number) => unknown) | undefined
    },
    requests: [] as { path: string; body: any }[],
    replies: [] as any[]
  };
  await page.addInitScript(() => {
    window.EventSource = class extends EventTarget {
      readyState = 1;
      close() {
        this.readyState = 2;
      }
    } as any;
  });
  await page.route('**/api/chat/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/chat', '') || '/';
    const method = request.method();
    const body = method === 'GET' ? undefined : request.postDataJSON();
    const json = (value: unknown, status = 200) => route.fulfill({ status, json: value as object });
    if (body) server.requests.push({ path, body });
    if (path === '/conversations')
      return json({
        user: 'synthetic-a',
        conversations: ['c1', 'c2'].map(id => ({ id, created_at: '2026-12-21T00:00:00Z' }))
      });
    if (path === '/channels')
      return json({ user: 'synthetic-a', available: { input: false, greeting: false, speech: false } });
    if (path === '/memory' && method === 'GET') {
      server.reads++;
      await server.reading;
      if (server.down) return json({ error: 'unavailable' }, server.down);
    }
    if (path === '/exports') {
      server.exports++;
      server.gone = false;
      return json({ id: 'e1' }, 201);
    }
    if (path === '/exports/e1') {
      if (server.gone) return json({ error: 'unavailable' }, 404);
      server.asked++;
      const lost = server.lost?.(server.asked);
      if (lost) return lost === 'no answer' ? route.abort() : json({ error: 'unavailable' }, 503);
      return server.asked < server.ready ? json({ status: 'pending' }, 202) : json({});
    }
    if (path === '/memory' && method === 'PUT') {
      server.enabled = body.enabled;
      server.gone = true;
      return json({});
    }
    if (path === '/memory')
      return json({
        enabled: server.enabled,
        version: 1,
        ...{ reflection: false, events: false, people: false, traits: false },
        timezone: 'Asia/Shanghai',
        facts: server.facts,
        candidates: server.candidates,
        about: { facts: [], events: [], habits: [], people: [], traits: [] },
        notes: server.notes
      });
    if (path === '/notes/n1') {
      const [note] = server.notes;
      if (server.refuse) return json({ id: 'n1', text: note.text, revision: note.revision, refused: server.refuse });
      server.notes = [
        { ...note, text: body.text, revision: note.revision + 1, edited_at: '2026-12-24T09:00:00.000Z' },
        ...server.notes.slice(1)
      ];
      return json({ id: 'n1', text: body.text, revision: note.revision + 1 });
    }
    const decided = path.match(/^\/candidates\/(\w+)\/(confirm|reject)$/);
    if (decided) {
      const [, id, action] = decided;
      const plan = server.candidates.find(item => item.id === id && item.state === 'held');
      if (plan) {
        server.candidates = server.candidates.flatMap(item =>
          item !== plan ? [item] : action === 'confirm' ? [{ ...plan, state: 'confirmed', revision: 3 }] : []
        );
        return json({ id, state: action === 'confirm' ? 'confirmed' : 'rejected', proposal: null, revision: 3 });
      }
      const correction = server.candidates.find(item => item.id === id);
      server.candidates = server.candidates.filter(item => item !== correction);
      server.notes = server.notes.flatMap(note => {
        if (correction ? correction.proposal.item !== note.id : note.id !== id) return [note];
        if (!correction) return action === 'confirm' ? [{ ...note, held: undefined }] : [];
        const sources = [note.source_no, correction.source_no];
        return [action === 'confirm' ? { ...note, text: correction.proposal.after, sources } : note];
      });
      return json({ id, state: action === 'confirm' ? 'confirmed' : 'rejected', proposal: null, revision: 1 });
    }
    if (path === '/deletions/preview')
      return json({
        ...{ key: body.key, item: body.item, items: [], revision: 'a'.repeat(64), cutoff: 20 },
        ...{ turns: server.named ? [1, 2, 3] : [1], extras: [], facts: 1, files: 0 },
        ...{ named: server.named, others: server.others },
        fragments: [{ source: 1, required: true, snippet: '记住我周末常去河边跑步' }]
      });
    if (path === '/deletions') {
      await server.deleting;
      server.notes = server.notes.filter(note => note.id !== body.item);
      server.gone = true;
      return json({ id: 'receipt-1', proof: 'p'.repeat(32) }, 201);
    }
    if (path === '/conversations/c1/turns' && method === 'POST') {
      const text = body.input.replace('记住', '');
      const id = `n${server.replies.length + 1}`;
      server.notes = [
        ...server.notes,
        {
          ...{ id, text, revision: 0, source_no: 1, conversation_id: 'c1' },
          ...{ created_at: '2026-12-24T08:00:00.000Z', edited_at: null }
        }
      ];
      server.replies.push({
        ...{ client_message_id: body.client_message_id, reply_id: `r${id}`, input: body.input },
        ...{ reply: `记下了：「${text}」。`, kind: 'normal', noted: [id] }
      });
      return json({ id: body.client_message_id, state: 'committed' }, 202);
    }
    if (path === '/conversations/c1/turns')
      return json({
        ...{ replies: server.replies, pending: [], more: false },
        ...{ cursor: server.replies.length, revision: server.replies.length, dataVersion: 1 }
      });
    if (path === '/conversations/c2/turns')
      return json({
        ...{ replies: [earlier], pending: [], more: false, cursor: 1, revision: 1, dataVersion: 1 }
      });
    return route.fulfill({ status: 404, json: { error: `unmocked ${method} ${path}` } });
  });
  return server;
}
const earlier = {
  ...{ client_message_id: 'm1', reply_id: 'r1', input: '记住我养了两盆茉莉' },
  ...{ reply: '记下了：「我养了两盆茉莉」。', kind: 'normal' }
};
const panel = (page: Page) => page.locator('section.memory-panel');
const say = async (page: Page, text: string) => {
  const message = page.getByRole('textbox', { name: '消息', exact: true });
  await message.fill(text);
  await message.press('Enter');
};

test('115.1 115.7 · 从回复打开刚记下的那条，改写，再忘记', async ({ page }) => {
  const server = await mock(page);
  await page.goto('/chat/c1');
  await expect(panel(page).getByText('还没有。在聊天里说「帮我记住……」')).toBeVisible();
  await say(page, '记住我周末常去河边跑步');
  await say(page, '记住我养了两盆茉莉');
  const reply = page.locator('[data-reply-id="rn1"]');
  await expect(reply).toContainText('记下了：「我周末常去河边跑步」');
  await reply.getByRole('button', { name: '查看这条记忆' }).click();
  const note = page.locator('#pending-n1');
  await expect(note).toBeFocused();
  await expect(note).toContainText('我周末常去河边跑步');
  await expect(note).toContainText('来源消息 #1');

  // Refused: the reason is shown, and what was typed is still there to fix.
  await note.getByRole('button', { name: '改写' }).click();
  const words = note.getByRole('textbox', { name: '内容' });
  await words.fill('我的工资是一万二');
  server.refuse = 'sensitive';
  await note.getByRole('button', { name: '保存修改' }).click();
  await expect(note.getByRole('alert')).toContainText('没有改。健康、财务');
  await expect(words).toHaveValue('我的工资是一万二');
  server.refuse = undefined;
  await words.fill('我周末常去公园散步');
  await note.getByRole('button', { name: '保存修改' }).click();
  await expect(note.locator('strong')).toHaveText('我周末常去公园散步');
  await expect(note).toContainText('你改写过');
  assertRequest(server.requests.findLast(r => r.path === '/notes/n1')!.body, {
    revision: 0,
    text: '我周末常去公园散步'
  });

  await note.getByRole('button', { name: '忘记这条' }).click();
  await expect(panel(page).getByText('确认删除这一项？')).toBeVisible();
  // What they wrote in the settings of their Momo is not part of it (MOMO-US-103).
  await expect(page.getByRole('dialog')).toContainText(
    '你在「智能体设置」里写的字不会跟着删。那里也写了的话，Momo 还会照着用，要自己去改。'
  );
  await expect(page.getByRole('dialog')).not.toContainText('账号名会留下');
  await panel(page).getByRole('button', { name: '确认删除' }).click();
  await expect(note).toHaveCount(0);
  await expect(page.locator('#pending-n2')).toContainText('我养了两盆茉莉');
  assertRequest(server.requests.find(r => r.path === '/deletions')!.body, { key: 'notes', item: 'n1' });
});
const assertRequest = (body: object, part: Record<string, unknown>) => expect(body).toMatchObject(part);

test('115.1 · 手机宽度也能从回复打开并看清楚', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await mock(page);
  await page.goto('/chat/c1');
  await say(page, '记住我周末常去河边跑步');
  await page.getByRole('button', { name: '查看这条记忆' }).click();
  const note = page.locator('#pending-n1');
  await expect(note).toBeInViewport();
  await note.getByRole('button', { name: '改写' }).click();
  await expect(note.getByRole('textbox', { name: '内容' })).toBeInViewport();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/notes-phone.png` });
});

// MOMO-US-119. What a correction may change, and when, is covered by amend.integration.ts.
const kept = (id: string, text: string, more: object = {}) => ({
  ...{ id, text, revision: 0, source_no: 1, conversation_id: 'c1' },
  ...{ created_at: '2026-12-24T08:00:00.000Z', edited_at: null, ...more }
});

test('119.1 119.2 · 记忆页写明原来的和要改成的，确认后还是那一条', async ({ page }) => {
  const server = await mock(page);
  const correction = (id: string, item: string, before: string, after: string, source_no: number) => ({
    ...{ id, kind: 'correction', state: 'proposed', revision: 0, source_no, conversation_id: 'c1' },
    ...{ created_at: '2026-12-24T09:00:00.000Z', decided_at: null, expired: false },
    proposal: { of: 'note', item, label: before, field: 'text', before, after }
  });
  server.notes = [kept('n1', '我周末常去河边跑步'), kept('n2', '我养了两盆茉莉')];
  server.candidates = [
    correction('k1', 'n1', '我周末常去河边跑步', '我周末常去公园跑步', 5),
    correction('k2', 'n2', '我养了两盆茉莉', '我养了三盆茉莉', 7)
  ];
  await page.goto('/chat/c1');
  const first = page.locator('#pending-k1');
  await expect(first).toContainText('更正');
  await expect(first).toContainText('河边');
  await expect(first).toContainText('公园');
  await first.getByRole('button', { name: '确认', exact: true }).click();
  await expect(first).toHaveCount(0);
  const note = page.locator('#pending-n1');
  await expect(note.locator('strong')).toHaveText('我周末常去公园跑步');
  await expect(note).toContainText('来源消息 #1 · 来源消息 #5');
  await page.locator('#pending-k2').getByRole('button', { name: '拒绝', exact: true }).click();
  await expect(page.locator('#pending-k2')).toHaveCount(0);
  await expect(page.locator('#pending-n2 strong')).toHaveText('我养了两盆茉莉');
  await expect(page.locator('[data-note]')).toHaveCount(2);
  expect(server.requests.filter(r => r.path.startsWith('/candidates/')).map(r => [r.path, r.body])).toEqual([
    ['/candidates/k1/confirm', { revision: 0 }],
    ['/candidates/k2/reject', { revision: 0 }]
  ]);
});

test('119.8 · 停用的那条写明原因，由用户决定继续用还是删掉，手机宽度也放得下', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  const server = await mock(page);
  server.notes = [kept('n1', '我周末常去河边跑步', { held: true }), kept('n2', '我养了两盆茉莉', { held: true })];
  const plan = (id: string, title: string) => ({
    ...{ id, kind: 'event', state: 'held', proposal: { title, date: '2027-01-02' }, revision: 2, source_no: 3 },
    ...{ conversation_id: 'c1', created_at: '2026-12-21T00:00:00Z', decided_at: null, expired: false }
  });
  server.candidates = [plan('e1', '看牙'), plan('e2', '参加面试')];
  await page.goto('/chat/c1');
  await page.getByRole('button', { name: '会话与设置', exact: true }).click();
  await page.getByRole('button', { name: '记忆与数据' }).click();
  const note = page.locator('#pending-n1');
  await expect(note).toContainText('这条先停用，等你决定');
  await note.getByRole('button', { name: '继续用这条' }).click();
  await expect(note).not.toContainText('停用');
  await expect(note.getByRole('button', { name: '忘记这条' })).toBeVisible();
  await page.locator('#pending-n2').getByRole('button', { name: '删掉这条' }).click();
  await expect(page.locator('#pending-n2')).toHaveCount(0);
  // A plan on hold says the same and offers the same.
  const dentist = page.locator('.fact-row', { hasText: '看牙' });
  await expect(dentist).toContainText('这条先停用，等你决定');
  await expect(dentist).not.toContainText('已撤回');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/held-phone.png` });
  await dentist.getByRole('button', { name: '继续用这条' }).click();
  await expect(dentist).not.toContainText('停用');
  await expect(dentist.getByRole('button', { name: '撤回' })).toBeVisible();
  await page.locator('.fact-row', { hasText: '参加面试' }).getByRole('button', { name: '删掉这条' }).click();
  await expect(page.locator('.fact-row', { hasText: '参加面试' })).toHaveCount(0);
});

test('106.11 · 原话里的安排后来变了，记忆页在那条下面写明现在是怎样，手机宽度也放得下', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  const server = await mock(page);
  server.notes = [
    kept('n1', '下周五家长会带上成绩册', { now: [{ title: '去开家长会', date: '2026-12-26' }] }),
    kept('n2', '周日去爬山', { now: ['waits'] }),
    kept('n3', '周六公司年会', { now: ['off'] }),
    kept('n4', '我养了两盆茉莉'),
    kept('n5', '周六爬山 周日家庭聚餐', { now: [{ title: '爬山', off: true }] })
  ];
  await page.goto('/chat/c1');
  await page.getByRole('button', { name: '会话与设置', exact: true }).click();
  await page.getByRole('button', { name: '记忆与数据' }).click();
  await expect(page.locator('#pending-n5')).toContainText('里面的「爬山」后来没有留下，不再当成要做的事。');
  await expect(page.locator('#pending-n1')).toContainText('下周五家长会带上成绩册');
  await expect(page.locator('#pending-n1')).toContainText(
    '里面的安排后来改了，现在是 2026-12-26「去开家长会」，以这个为准。'
  );
  await expect(page.locator('#pending-n2')).toContainText('里面的安排后来改过，新的内容在等你确认。');
  await expect(page.locator('#pending-n3')).toContainText('里面的安排后来没有留下，不再当成要做的事。');
  await expect(page.locator('#pending-n4')).not.toContainText('后来');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/note-now-phone.png` });
});

test('115.7 · 记忆有一次没读到，正在改写的那条和安排的新标题都还在', async ({ page }) => {
  const server = await mock(page);
  server.notes = [kept('n1', '我周末常去河边跑步')];
  server.candidates = [
    {
      ...{ id: 'e1', kind: 'event', state: 'proposed', proposal: { title: '看牙', date: '2027-01-02' }, revision: 0 },
      ...{ source_no: 3, conversation_id: 'c1', created_at: '2026-12-21T00:00:00Z', decided_at: null, expired: false }
    }
  ];
  await page.goto('/chat/c1');
  const words = page.locator('#pending-n1').getByRole('textbox', { name: '内容' });
  await page.locator('#pending-n1').getByRole('button', { name: '改写' }).click();
  await words.fill('我周末常去公园');
  const title = page.locator('#pending-e1').getByRole('textbox', { name: '内容' });
  await title.fill('陪妈妈看牙');
  server.down = 503;
  const unread = panel(page).getByRole('alert');
  await expect(unread).toHaveText('暂时读不到记忆，稍后会自动再读。');
  await expect(words).toHaveValue('我周末常去公园');
  await expect(title).toHaveValue('陪妈妈看牙');
  server.down = 0;
  await expect(unread).toHaveCount(0);
  await expect(words).toHaveValue('我周末常去公园');
  await expect(title).toHaveValue('陪妈妈看牙');
  // Only a clear refusal is about the login.
  server.down = 403;
  await expect(unread).toHaveText('无法访问记忆，请返回聊天确认登录状态。');
});

test('103.7 · 删除要等很久时写明正在删除，按钮看得出按不了；这时读不到列表不算出错', async ({ page }) => {
  await page.clock.install();
  const server = await mock(page);
  server.notes = [kept('n1', '我周末常去河边跑步')];
  await page.goto('/chat/c1');
  await page.locator('#pending-n1').getByRole('button', { name: '忘记这条' }).click();
  const question = page.getByRole('dialog');
  const confirm = question.getByRole('button', { name: '确认删除' });
  await expect(confirm).toHaveCSS('opacity', '1');
  await expect(question.getByRole('status')).toHaveCount(0);
  // One reading of the list is under way when the deletion starts. The server holds it up and then gives it up.
  const read = Promise.withResolvers<void>();
  const deleted = Promise.withResolvers<void>();
  server.reading = read.promise;
  server.deleting = deleted.promise;
  const { reads } = server;
  await page.clock.fastForward(3000);
  await expect.poll(() => server.reads).toBe(reads + 1);
  await confirm.click();
  await expect(question.getByRole('status')).toHaveText('正在删除，消息很多时要多等一会儿。');
  await expect(confirm).toBeDisabled();
  await expect(confirm).toHaveCSS('opacity', '0.5');
  server.down = 503;
  const refused = page.waitForResponse(answer => answer.status() === 503);
  read.resolve();
  await refused;
  await page.clock.fastForward(12_000);
  await expect(panel(page).getByRole('alert')).toHaveCount(0);
  expect(server.reads).toBe(reads + 1);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/deleting.png` });
  server.down = 0;
  deleted.resolve();
  await expect(toast(page, '已停止使用相关数据')).toBeVisible();
  await expect(question).toHaveCount(0);
  await expect(page.locator('#pending-n1')).toHaveCount(0);
});

test('014.1 · 去看一眼来源会话再回来，没发出的草稿还在；手机上面板自己关上，看得到那段对话', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  const server = await mock(page);
  const from = { source_no: 1, conversation_id: 'c2' };
  server.notes = [kept('n1', '我养了两盆茉莉', from)];
  server.facts = [
    {
      ...{ fact_key: 'name', item: '', value: '小雨', turn_id: 't1', state: 'confirmed', ...from },
      ...{ valid_from: '2026-12-24T08:00:00.000Z', valid_until: null },
      ...{ overdue: false, active: true, uncertain: false, latest: true }
    }
  ];
  const plan = (id: string, state: string, title: string) => ({
    ...{ id, kind: 'event', state, proposal: { title, date: '2027-01-09' }, revision: 0, ...from },
    ...{ created_at: '2026-12-21T00:00:00Z', decided_at: null, expired: false }
  });
  server.candidates = [plan('e1', 'proposed', '看牙'), plan('e2', 'confirmed', '参加面试')];
  await page.goto('/chat/c1');
  const message = page.getByRole('textbox', { name: '消息', exact: true });
  await message.fill('这句还没发出去');
  for (const row of ['我养了两盆茉莉', '小雨', '看牙', '参加面试']) {
    await page.getByRole('button', { name: '会话与设置', exact: true }).click();
    await page.getByRole('button', { name: '记忆与数据' }).click();
    await page.locator('.fact-row', { hasText: row }).getByRole('link', { name: '查看来源会话' }).click();
    await expect(page).toHaveURL(/\/chat\/c2$/);
    await expect(panel(page)).not.toBeInViewport();
    await expect(page.getByRole('log').getByText('记下了：「我养了两盆茉莉」')).toBeInViewport();
    await expect(message).toHaveValue('');
    await page.goBack();
    await expect(page).toHaveURL(/\/chat\/c1$/);
    await expect(message).toHaveValue('这句还没发出去');
  }
});

test('103.1 · 忘记称呼以前，先看到会删掉的每一样叫什么，也说明为什么还有别的消息，手机宽度也放得下', async ({
  page
}) => {
  await page.setViewportSize({ width: 375, height: 740 });
  const server = await mock(page);
  server.facts = [
    {
      ...{ fact_key: 'name', item: '', value: '小雨', source_no: 1, turn_id: 't1', conversation_id: 'c1' },
      ...{ state: 'confirmed', valid_from: '2026-12-24T08:00:00.000Z', valid_until: null },
      ...{ overdue: false, active: true, uncertain: false, latest: true }
    }
  ];
  server.named = [
    { kind: 'name', name: '小雨' },
    { kind: 'city', name: '上海' },
    { kind: 'event', name: '参加面试', date: '2027-01-08' },
    { kind: 'event', name: '参加面试', date: '2027-01-09', state: 'superseded' },
    { kind: 'note', name: '我周三下午去游泳，游完再去接孩子放学，然后一起回家做饭' },
    { kind: 'person', name: '林悦' }
  ];
  server.others = true;
  await page.goto('/chat/c1');
  await page.getByRole('button', { name: '会话与设置', exact: true }).click();
  await page.getByRole('button', { name: '记忆与数据' }).click();
  await panel(page).getByRole('button', { name: '忘记称呼' }).click();
  const question = page.getByRole('dialog', { name: '确认删除称呼？' });
  await expect(question).toContainText('将清除 1 条事实、3 轮相关对话');
  await expect(question).toContainText(
    '其他消息提到过要忘记的内容，或者回复时用到过，也会一起删掉，别的会话里的也一样。'
  );
  await expect(question.getByRole('listitem')).toHaveText([
    '称呼 · 小雨',
    '居住地 · 上海',
    '安排 · 2027-01-08 · 参加面试',
    '安排 · 2027-01-09 · 参加面试 · 已改期',
    '让我记住的事 · 我周三下午去游泳，游完再去接孩子放学，然后一起回家做饭',
    '身边的人 · 林悦'
  ]);
  // A screen reader starts at the top and says what goes, not at the first button below it.
  await expect(question).toBeFocused();
  await expect(question).toHaveAccessibleDescription(/其他消息提到过.*居住地 · 上海.*身边的人 · 林悦/);
  await expect(question.getByRole('listitem').first()).toBeInViewport();
  // Long ones wrap, so each has to be told from the next.
  await expect(question.getByRole('list')).toHaveCSS('list-style-type', 'disc');
  await expect(question.getByRole('button', { name: '确认删除' })).toBeInViewport();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/forget-name-phone.png` });
  expect(server.requests.some(r => r.path === '/deletions')).toBe(false);

  // A server that does not say what goes: the question as before.
  await question.getByRole('button', { name: '取消' }).click();
  server.named = server.others = undefined;
  await panel(page).getByRole('button', { name: '忘记称呼' }).click();
  await expect(question).toContainText('1 轮相关对话');
  await expect(question.getByRole('listitem')).toHaveCount(0);
  await expect(question).not.toContainText('会删掉');
  await expect(question).not.toContainText('回复时用到过');
});

test('103.1 · 删除全部数据以前写明账号名和处理记录会留下，不写设定不会跟着删', async ({ page }) => {
  const server = await mock(page);
  await page.goto('/chat/c1');
  await panel(page).getByRole('button', { name: '删除全部数据' }).click();
  const question = page.getByRole('dialog');
  await expect(question).toContainText(
    '这会停用当前账号并退出所有窗口，无法撤销。账号名会留下，自己起的不能再拿来注册。有过危机处理、投诉或者工作人员查看聊天的，这些记录也会留下，里面没有聊天内容。'
  );
  await expect(question).not.toContainText('不会跟着删');
  await question.getByRole('button', { name: '取消' }).click();
  expect(server.requests.some(r => r.path === '/deletions')).toBe(false);
});

test('103.1 · 导出排队半分钟也等得到，等的时候别的照常能用', async ({ page }) => {
  await page.clock.install();
  const server = await mock(page);
  server.ready = 30;
  await page.goto('/chat/c1');
  const create = panel(page).getByRole('button', { name: '创建导出' });
  await create.click();
  await expect(panel(page).getByRole('status')).toHaveText('正在准备，通常要几秒到一分钟…');
  await expect(create).toBeDisabled();
  await expect(panel(page).getByRole('button', { name: '删除全部数据' })).toBeEnabled();
  while (server.asked < server.ready) {
    const { asked } = server;
    await page.clock.fastForward(1000);
    await expect.poll(() => server.asked).toBeGreaterThan(asked);
  }
  const link = panel(page).getByRole('link', { name: /下载 JSON/ });
  await expect(link).toHaveAttribute('href', '/api/chat/exports/e1');
  await expect(panel(page).getByRole('status')).toHaveCount(0);
  await expect(toast(page)).toHaveCount(0);
  expect(server.exports).toBe(1);
});

test('103.1 · 等导出时忘了一条或关掉长期记忆，写明导出取消了，不说成刚才的操作没成功', async ({ page }) => {
  const server = await mock(page);
  server.notes = [kept('n1', '我周末常去河边跑步'), kept('n2', '我养了两盆茉莉')];
  await page.goto('/chat/c1');
  const create = panel(page).getByRole('button', { name: '创建导出' });
  const line = panel(page).getByRole('status');
  const start = async () => {
    await create.click();
    await expect(line).toHaveText(/^正在准备/);
  };
  const stopped = async () => {
    await expect(line).toHaveText('数据有变化，准备中的导出已取消。需要时请再点一次「创建导出」。');
    await expect(create).toBeEnabled();
    // The next question to the server would have come by now.
    const { asked } = server;
    await page.waitForTimeout(1500);
    expect(server.asked).toBe(asked);
    await expect(problems(page)).toHaveCount(0);
  };
  await start();
  await page.locator('#pending-n1').getByRole('button', { name: '忘记这条' }).click();
  await page.getByRole('button', { name: '确认删除' }).click();
  await expect(toast(page, '已停止使用相关数据')).toBeVisible();
  await expect(page.locator('#pending-n1')).toHaveCount(0);
  await stopped();

  await start();
  await panel(page).getByRole('checkbox', { name: '允许长期记忆' }).click();
  await stopped();

  // Something was deleted on another device.
  await start();
  server.gone = true;
  await stopped();
});

test('103.1 · 在别处又做了一份导出后，这里的旧链接点了会说已经失效，不只是下载失败', async ({ page }) => {
  const server = await mock(page);
  server.ready = 1;
  await page.goto('/chat/c1');
  await panel(page).getByRole('button', { name: '创建导出' }).click();
  const link = panel(page).getByRole('link', { name: /下载 JSON/ });
  const press = async () => {
    const checked = page.waitForResponse(answer => answer.request().method() === 'HEAD');
    await link.click();
    return (await checked).status();
  };
  expect(await press()).toBe(200);
  await expect(toast(page)).toHaveCount(0);
  await expect(link).toBeVisible();
  server.gone = true;
  expect(await press()).toBe(404);
  await expect(toast(page, '这份导出已经失效')).toBeVisible();
  await expect(link).toHaveCount(0);
});

test('103.1 · 等导出时断了一下网或服务器在重启，接着等；90 秒还没有才说没完成', async ({ page }) => {
  await page.clock.install();
  const server = await mock(page);
  server.ready = 6;
  server.lost = asked => (asked === 2 ? 'no answer' : asked === 4 && 'restarting');
  await page.goto('/chat/c1');
  const create = panel(page).getByRole('button', { name: '创建导出' });
  const link = panel(page).getByRole('link', { name: /下载 JSON/ });
  const next = async () => {
    const { asked } = server;
    await page.clock.fastForward(1000);
    await expect.poll(() => server.asked).toBeGreaterThan(asked);
  };
  await create.click();
  await expect.poll(() => server.asked).toBe(1);
  while (server.asked < server.ready) await next();
  await expect(link).toBeVisible();
  await expect(toast(page)).toHaveCount(0);

  Object.assign(server, { ready: Infinity, asked: 0, lost: () => 'restarting' });
  await create.click();
  await expect.poll(() => server.asked).toBe(1);
  // The server dropped the file that link led to.
  await expect(link).toHaveCount(0);
  await next();
  await expect(toast(page)).toHaveCount(0);
  await page.clock.fastForward(90_000);
  await expect(toast(page, '导出没有完成')).toBeVisible();
  await expect(create).toBeEnabled();
  expect(server.exports).toBe(2);
});
