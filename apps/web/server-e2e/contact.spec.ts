import { expect, test, type Page } from '@playwright/test';
import { clean } from './clean';
import { mockServer } from './mock';
import { alert, toast } from '../browser/overlays.ts';

// MOMO-US-404: the emergency contact after signup, on the built server page.
const given = { name: '小林', phone: '13800000000', changed_at: null, check: false };
async function enter(page: Page, contact?: typeof given) {
  const state = await mockServer(page);
  state.onboarding = 'done';
  state.contact = contact;
  await page.goto('/');
  await page.getByLabel('账号', { exact: true }).fill('xiaoyu');
  await page.getByLabel('口令', { exact: true }).fill('sample-password');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page.getByRole('button', { name: '投诉与退出' })).toBeVisible();
  return state;
}
const panel = (page: Page) => page.getByRole('dialog', { name: '紧急联系人' });

test('404.7 · 从「投诉与退出」换紧急联系人：先写明要告诉对方，写错的留在表单里，答复丢了可以再点一次', async ({
  page
}) => {
  const state = await enter(page, given);
  await page.getByRole('button', { name: '投诉与退出' }).click();
  await page.getByRole('button', { name: '查看或更换' }).click();
  const form = panel(page);
  await expect(form.getByLabel('姓名或称呼')).toHaveValue('小林');
  await expect(form.getByLabel('电话')).toHaveValue('13800000000');
  await expect(form).toContainText('请先告诉对方，并征得同意');
  await expect(form).not.toContainText('上次更换');
  await expect(form).not.toContainText('备份');
  await clean(page, 'emergency contact');
  const save = form.getByRole('button', { name: '保存', exact: true });

  // The browser keeps back what signup would not take either: nothing, a wrong number, or no yes.
  await form.getByLabel('姓名或称呼').fill('小周');
  await form.getByLabel('电话').fill('');
  await save.click();
  await form.getByLabel('电话').fill('12');
  await form.getByRole('checkbox').check();
  await save.click();
  await form.getByLabel('电话').fill('139 0000 0000');
  await form.getByRole('checkbox').uncheck();
  await save.click();
  expect(state.contacts).toEqual([]);
  await form.getByRole('checkbox').check();
  // The server has the last word.
  await form.getByLabel('电话').evaluate(field => field.removeAttribute('pattern'));
  await form.getByLabel('电话').fill('没有');
  await save.click();
  await expect(alert(page)).toContainText('没有保存，原来的联系人没有变');
  await form.getByLabel('电话').fill('139 0000 0000');
  state.lost = ['PUT /contact'];
  await save.click();
  await expect(alert(page)).toContainText('不确定保存成功没有');
  await save.click();
  await expect(toast(page, '紧急联系人已经保存。')).toBeVisible();
  await expect(form).toHaveCount(0);
  expect(state.contacts.at(-1)).toEqual({ contact: { name: '小周', phone: '139 0000 0000' }, agreed: true });

  await page.getByRole('button', { name: '投诉与退出' }).click();
  await page.getByRole('button', { name: '查看或更换' }).click();
  await expect(form.getByLabel('姓名或称呼')).toHaveValue('小周');
  await expect(form).toContainText('上次更换：');
  expect(state.unexpected).toEqual([]);
});

test('404.7 · 恢复备份以后，聊天页请人核对联系人，核对过就不再问', async ({ page }) => {
  const state = await enter(page, { ...given, check: true });
  const asked = toast(page, /你的紧急联系人可能变回了以前的/);
  await expect(asked).toBeVisible();
  await asked.getByRole('button', { name: '以后再说' }).click();
  await expect(asked).toHaveCount(0);
  // Later is not never.
  await page.reload();
  await asked.getByRole('button', { name: '去核对' }).click();
  const form = panel(page);
  await expect(form.getByRole('note')).toContainText('这里可能变回了以前的联系人');
  await expect(asked).toHaveCount(0);
  await form.getByRole('checkbox').check();
  await form.getByRole('button', { name: '保存', exact: true }).click();
  await expect(toast(page, '紧急联系人已经保存。')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: '投诉与退出' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(asked).toHaveCount(0);
  expect(state.unexpected).toEqual([]);
});

test('404.7 · 注册时没有填过紧急联系人的账号看不到这一项', async ({ page }) => {
  await enter(page);
  await page.getByRole('button', { name: '投诉与退出' }).click();
  await expect(page.getByRole('region', { name: '退出与数据' })).toBeVisible();
  await expect(page.getByRole('button', { name: '查看或更换' })).toHaveCount(0);
});
