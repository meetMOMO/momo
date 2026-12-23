import { expect, test, type Page } from '@playwright/test';
import type { AgentProfile } from '@meetmomo/momo-contract';

test.use({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } });

async function mockProfileApi(page: Page, initial?: AgentProfile) {
  let profile = initial;
  const saved: AgentProfile[] = [];
  await page.route('**/api/chat/**', route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/conversations'))
      return route.fulfill({ json: { user: 'synthetic-a', agent: profile, conversations: [] } });
    if (path.endsWith('/agent') && request.method() === 'PUT' && profile) {
      const draft = request.postDataJSON() as AgentProfile;
      saved.push(draft);
      profile = { ...draft, version: profile.version + 1 };
      return route.fulfill({ json: profile });
    }
    if (path.endsWith('/channels'))
      return route.fulfill({ json: { user: 'synthetic-a', available: { greeting: false, speech: false } } });
    return route.fulfill({ status: 404 });
  });
  return saved;
}

test('开发模拟聊天可从右侧智能体设定保存资料与朗读音色', async ({ page }) => {
  const saved = await mockProfileApi(page, { name: 'Momo', description: '', style: '', version: 0 });
  await page.goto('/chat');
  const card = page.getByRole('complementary', { name: '记忆与设计' }).getByRole('button', { name: /Momo/ });
  await card.click();
  const dialog = page.getByRole('dialog', { name: '智能体设置' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('智能体名称').fill('松果');
  await dialog.getByLabel('角色介绍').fill('旅行搭档');
  await dialog.getByLabel('说话风格').fill('简洁');
  await dialog.getByRole('combobox', { name: /朗读音色/ }).selectOption('Vivian');
  await dialog.getByRole('button', { name: '保存设置' }).click();
  await expect(dialog).toHaveCount(0);
  expect(saved).toEqual([{ name: '松果', description: '旅行搭档', style: '简洁', voice: 'Vivian', version: 0 }]);
  const updated = page.getByRole('complementary', { name: '记忆与设计' }).getByRole('button', { name: /松果/ });
  await expect(updated).toContainText('简洁');
  await page.reload();
  await updated.click();
  await expect(dialog.getByLabel('智能体名称')).toHaveValue('松果');
  await expect(dialog.getByRole('combobox', { name: /朗读音色/ })).toHaveValue('Vivian');
});

test('未开放智能体编辑的模拟入口显示静态资料', async ({ page }) => {
  await mockProfileApi(page);
  await page.goto('/chat');
  const inspector = page.getByRole('complementary', { name: '记忆与设计' });
  await expect(inspector.getByText('Momo', { exact: true })).toBeVisible();
  await expect(inspector.getByRole('button', { name: /Momo/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '智能体设置' })).toHaveCount(0);
});

test('角色颜色设置区分手动、对话记忆和默认值，并清除旧记忆', async ({ page }) => {
  const saved = await mockProfileApi(page, {
    name: 'Momo',
    description: '',
    style: '',
    rememberedFavoriteColor: '蓝色',
    rememberedFavoriteColorSource: 3,
    version: 0
  });
  await page.goto('/chat');
  const card = page.getByRole('complementary', { name: '记忆与设计' }).getByRole('button', { name: /Momo/ });
  await card.click();
  const dialog = page.getByRole('dialog', { name: '智能体设置' });
  const color = dialog.getByLabel('Momo 最喜欢的颜色（手动设置）');
  await expect(color).toHaveValue('');
  await expect(dialog.getByText('对话记忆：蓝色')).toBeVisible();
  await color.fill('绿色');
  page.once('dialog', dialogPrompt => dialogPrompt.accept());
  await dialog.getByRole('button', { name: '保存设置' }).click();
  await expect(dialog).toHaveCount(0);
  expect(saved).toHaveLength(1);
  expect(saved[0]).toMatchObject({ favoriteColor: '绿色' });
  expect(saved[0]).not.toHaveProperty('rememberedFavoriteColor');
  expect(saved[0]).not.toHaveProperty('rememberedFavoriteColorSource');
});

test('010 · 改名不隐式清除角色颜色，显式清除可以取消或确认', async ({ page }) => {
  const original = { name: 'Momo', description: '', style: '', version: 0 };
  const saved: AgentProfile[] = [];
  let learned = false;
  await page.route('**/api/local/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/conversations')) {
      const agent = {
        ...original,
        ...(learned ? { rememberedFavoriteColor: '绿色', rememberedFavoriteColorSource: 7 } : {})
      };
      return route.fulfill({ json: { user: 'local:test', agent, conversations: [] } });
    }
    if (path.endsWith('/agent')) {
      const edit = route.request().postDataJSON();
      saved.push(edit);
      if (edit.favoriteColor === null) learned = false;
      Object.assign(original, { name: edit.name, version: edit.version + 1 });
      return route.fulfill({ json: original });
    }
    return route.fulfill({ status: 404 });
  });
  await page.goto('/local');
  const settings = page.getByRole('button', { name: '智能体设置' });
  await expect(settings).toBeVisible();
  learned = true;
  await settings.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('对话记忆：绿色')).toBeVisible();
  await dialog.getByLabel('智能体名称').fill('小满');
  const save = dialog.getByRole('button', { name: '保存设置' });
  await save.click();
  await expect(dialog).toHaveCount(0);
  expect(saved).toEqual([{ name: '小满', description: '', style: '', voice: 'Serena', version: 0 }]);
  await settings.click();
  await dialog.getByRole('button', { name: '清除角色颜色' }).click();
  page.once('dialog', prompt => prompt.dismiss());
  await save.click();
  await expect(dialog).toBeVisible();
  expect(saved).toHaveLength(1);
  page.once('dialog', prompt => prompt.accept());
  await save.click();
  await expect(dialog).toHaveCount(0);
  expect(saved[1]).toMatchObject({ favoriteColor: null, version: 1 });
  await settings.click();
  await expect(dialog.getByText('角色默认：蓝色')).toBeVisible();
});
