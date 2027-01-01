import { expect, test } from '@playwright/test';

// MOMO-US-110 AC7 and 111 AC5 in the browser: the memory page with a mocked chat API. Requests are recorded so the
// test can check that every edit names the revision shown, and that "About me" lists only confirmed items.
test.use({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });

const base = {
  id: '',
  revision: 2,
  source_no: 3,
  conversation_id: 'conversation-1',
  created_at: '2026-12-17T00:00:00.000Z',
  decided_at: null,
  expired: false
};
const sister = {
  ...base,
  id: 'person-1',
  kind: 'person',
  state: 'confirmed',
  subject_id: null,
  sources: [3],
  proposal: { name: '林悦', relation: 'sibling', aliases: ['我姐'] }
};
const colleague = {
  ...base,
  id: 'person-2',
  kind: 'person',
  state: 'confirmed',
  revision: 1,
  source_no: 5,
  subject_id: null,
  sources: [5],
  proposal: { name: '小王', relation: 'colleague', aliases: ['同事小王'] }
};
const classmate = {
  ...colleague,
  id: 'person-3',
  revision: 4,
  source_no: 6,
  sources: [6],
  proposal: { name: '小王', relation: 'classmate', aliases: ['大学同学小王'] }
};
const cat = {
  ...base,
  id: 'person-4',
  kind: 'person',
  state: 'confirmed',
  source_no: 8,
  subject_id: null,
  sources: [8],
  proposal: { name: '团子', relation: 'pet', aliases: ['我家猫'] }
};
const night = {
  ...base,
  id: 'trait-1',
  kind: 'trait',
  state: 'confirmed',
  source_no: 9,
  subject_id: null,
  sources: [9, 12],
  uncertain: false,
  proposal: { category: 'routine', value: '夜班', stability: 'recurring' }
};
const pendingTrait = {
  ...base,
  id: 'trait-2',
  kind: 'trait',
  state: 'proposed',
  revision: 0,
  source_no: 13,
  subject_id: null,
  sources: [13],
  proposal: { category: 'diet', value: '不吃辣', stability: 'stated_stable' }
};
const pendingAlias = {
  ...base,
  id: 'change-1',
  kind: 'person',
  state: 'proposed',
  revision: 0,
  source_no: 14,
  subject_id: 'person-1',
  sources: [14],
  proposal: { action: 'alias', alias: '姐姐', name: '林悦', relation: 'sibling' }
};
const about = {
  facts: [{ key: 'name', value: '小雨', sources: [1] }],
  events: [],
  habits: [
    {
      id: 'habit-1',
      state: 'confirmed',
      proposal: { category: 'fewer_questions', scope: 'everyday_sharing' },
      sources: [2]
    }
  ],
  people: [sister, colleague, classmate, cat].map(p => ({
    id: p.id,
    state: p.state,
    proposal: p.proposal,
    sources: p.sources
  })),
  traits: [{ id: night.id, state: 'confirmed', proposal: night.proposal, sources: night.sources }]
};

async function mock(page, conversations: string[] = [], more: object[] = []) {
  const state = { requests: [] as { method: string; path: string; body: any }[] };
  const memory = {
    enabled: true,
    version: 3,
    reflection: true,
    events: false,
    people: true,
    traits: false,
    timezone: 'Asia/Shanghai',
    facts: [],
    candidates: [pendingAlias, pendingTrait, sister, colleague, classmate, cat, night, ...more],
    about
  };
  await page.route('**/api/chat/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/chat', '') || '/';
    const method = request.method();
    const body = request.postData() ? JSON.parse(request.postData()) : undefined;
    if (method !== 'GET') state.requests.push({ method, path, body });
    const json = (value, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(value) });
    if (method === 'GET' && path === '/conversations')
      return json({
        user: 'synthetic-a',
        conversations: conversations.map(id => ({ id, created_at: '2026-12-17T00:00:00Z' }))
      });
    if (method === 'GET' && conversations.some(id => path === `/conversations/${id}/turns`))
      return json({ replies: [], pending: [], cursor: 0, revision: 0, dataVersion: 3, more: false });
    if (method === 'GET' && path === '/channels')
      return json({
        user: 'synthetic-a',
        available: { greeting: false, speech: false },
        greeting: false,
        speech: false,
        paused: false,
        timezone: 'Asia/Shanghai',
        inbox: []
      });
    if (method === 'GET' && path === '/memory') return json(memory);
    if (method === 'PUT' && path === '/memory/features') return route.fulfill({ status: 204 });
    if (method === 'POST' && /^\/(?:candidates|people)\//.test(path))
      return json({ id: 'x', state: 'confirmed', proposal: null, revision: 9 });
    if (method === 'POST' && path === '/deletions/preview')
      return json({
        key: body.key,
        item: body.item,
        items: [body.item],
        revision: 'a'.repeat(64),
        cutoff: 20,
        turns: [5, 6],
        extras: [],
        fragments: [{ source: 5, required: true, snippet: '我同事小王今天升职了' }],
        facts: 0,
        files: 0
      });
    return json({ error: `unmocked ${method} ${path}` }, 404);
  });
  return state;
}

test('110.7, 111.5 · 身边的人可改名、增删称呼、合并、结束和删除，关于我只列已确认内容并能跳转修改', async ({
  page
}) => {
  const state = await mock(page);
  await page.goto('/chat');
  // The desktop chat now keeps memory in the persistent side inspector.
  const inspector = page.getByRole('complementary', { name: '记忆与数据' });
  const panel = inspector.locator('section.memory-panel');

  // Both new switches, off and on as the server reports them.
  await expect(panel.getByLabel('记住我提到的家人、朋友和同事（试验）')).toBeChecked();
  const traits = panel.getByLabel('慢慢了解我的作息和生活习惯（试验）');
  await expect(traits).not.toBeChecked();
  await traits.click();
  await expect.poll(() => state.requests.find(r => r.path === '/memory/features')?.body).toEqual({ traits: true });

  // Pending changes read as plain sentences, with every source.
  const review = panel.locator('#memory-candidates');
  await expect(review.getByText('补充称呼 · 林悦（兄弟姐妹） · 姐姐')).toBeVisible();
  await expect(review.getByText('生活习惯 · 饮食口味：不吃辣')).toBeVisible();
  await review.locator('[data-candidate-state="proposed"]').first().getByRole('button', { name: '确认' }).click();
  await expect
    .poll(() => state.requests.find(r => r.path === '/candidates/change-1/confirm')?.body)
    .toEqual({ revision: 0 });

  // People and pets, each with its own row.
  const people = panel.locator('#memory-people');
  await expect(people.locator('[data-person]')).toHaveCount(4);
  await expect(people.getByRole('heading', { name: '宠物' })).toBeVisible();
  const row = people.locator('[data-person="person-1"]');
  await row.getByLabel('改名').fill('林小悦');
  await row.getByRole('button', { name: '保存' }).click();
  await expect
    .poll(() => state.requests.find(r => r.path === '/people/person-1' && r.body.action === 'rename')?.body)
    .toEqual({ action: 'rename', revision: 2, name: '林小悦' });
  await row.getByRole('button', { name: '移除称呼「我姐」' }).click();
  await expect
    .poll(() => state.requests.find(r => r.body?.action === 'remove_alias')?.body)
    .toEqual({ action: 'remove_alias', revision: 2, alias: '我姐' });
  await row.getByRole('button', { name: '标记关系已结束' }).click();
  await expect
    .poll(() => state.requests.find(r => r.path === '/candidates/person-1/end')?.body)
    .toEqual({ revision: 2 });

  // Merging names both revisions: the user decides, never the extraction.
  const school = people.locator('[data-person="person-3"]');
  await school.getByLabel('合并到…').selectOption('person-2');
  await school.getByRole('button', { name: '合并' }).click();
  await expect
    .poll(() => state.requests.find(r => r.body?.action === 'merge')?.body)
    .toEqual({ action: 'merge', revision: 4, into: 'person-2', intoRevision: 1 });

  // Deleting one person previews its own scope first.
  await people.locator('[data-person="person-2"]').getByRole('button', { name: '删除这个人' }).click();
  await expect
    .poll(() => state.requests.find(r => r.path === '/deletions/preview')?.body)
    .toEqual({ key: 'people', extras: [], item: 'person-2' });
  await expect(panel.getByText('确认删除这一项？')).toBeVisible();
  await panel.getByRole('button', { name: '取消' }).click();

  // About me: every confirmed item by category, sources on expand, a link to where it is changed.
  const aboutMe = panel.getByRole('region', { name: '关于我' });
  await expect(aboutMe.getByText('称呼：小雨')).toBeVisible();
  await expect(aboutMe.getByText('分享日常时不以问题结尾')).toBeVisible();
  await expect(aboutMe.getByText('团子（宠物）')).toBeVisible();
  await expect(aboutMe.getByText('不吃辣')).toHaveCount(0);
  await aboutMe.getByText('作息：夜班').click();
  await expect(aboutMe.getByText('来源消息 #9、#12')).toBeVisible();
  await aboutMe.locator('details[open]').getByRole('link', { name: '去修改' }).click();
  await expect(page).toHaveURL(/#memory-traits$/);
});

test('110.7 · 手动加的人可以并进 Momo 记下的人，反过来不列出来', async ({ page }) => {
  // As the server lists somebody added by hand: no message and no conversation.
  const proposal = { name: '小周', relation: 'friend', aliases: [] };
  const added = { ...sister, id: 'person-9', source_no: 0, sources: [], conversation_id: '', revision: 0, proposal };
  const state = await mock(page, [], [added]);
  await page.goto('/chat');
  const people = page.locator('#memory-people');
  const choices = (id: string) => people.locator(`[data-person="${id}"]`).getByLabel('合并到…');
  await expect(choices('person-9').locator('option')).toHaveText(['合并到…', /林悦/, /小王/, /小王/]);
  await expect(choices('person-1').locator('option')).toHaveText(['合并到…', /小王/, /小王/]);
  await choices('person-9').selectOption('person-1');
  await people.locator('[data-person="person-9"]').getByRole('button', { name: '合并' }).click();
  await expect
    .poll(() => state.requests.find(r => r.body?.action === 'merge'))
    .toMatchObject({ path: '/people/person-9', body: { into: 'person-1', intoRevision: 2 } });
});

test('014.1 · 从身边的人和生活习惯去看来源会话再回来，没发出的草稿还在', async ({ page }) => {
  await mock(page, ['conversation-0', 'conversation-1']);
  await page.goto('/chat/conversation-0');
  const message = page.getByRole('textbox', { name: '消息', exact: true });
  await message.fill('这句还没发出去');
  const people = page.locator('#memory-people');
  for (const row of [people.locator('[data-person="person-1"]'), people.locator('.fact-row', { hasText: '作息' })]) {
    await row.getByRole('link', { name: '查看来源会话' }).click();
    await expect(page).toHaveURL(/\/chat\/conversation-1$/);
    await expect(message).toHaveValue('');
    await page.goBack();
    await expect(message).toHaveValue('这句还没发出去');
  }
});
