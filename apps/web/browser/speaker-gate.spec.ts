import { expect, test, type Page } from '@playwright/test';
import { button, completeEnrollment, draft, enrollSegment, released, setup, signal, start } from './voice-fixture.ts';

const owner = (page: Page) => page.getByRole('checkbox', { name: '只听我的声音' });
async function enabled(page: Page) {
  const state = await setup(page, ['first', 'second'], false, { speakerModel: 'campplus' });
  await owner(page).check();
  await draft(page).fill('未发送的文字');
  return state;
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

for (const [reason, response] of [
  ['模型丢失', { status: 503 }],
  ['服务超时', { status: 504 }],
  ['模型错配', { json: { model: 'eres2netv2', embedding: Array(192).fill(1) } }],
  ['无效向量', { json: { model: 'campplus', embedding: Array(192).fill(0) } }]
] as const)
  test(`306 · ${reason}时立即停收，不能跳过验证或继续用原模板`, async ({ page }) => {
    const state = await enabled(page);
    await completeEnrollment(page);
    await start(page);
    let calls = 0;
    await page.route('**/speaker-embedding', route => {
      calls++;
      return route.fulfill(response);
    });
    await signal(page, 'speech');
    await released(page);
    await expect(page.getByText(reason === '服务超时' ? /声纹验证超时/ : /声纹模型不可用/)).toBeVisible();
    await expect(owner(page)).not.toBeChecked();
    await owner(page).check();
    await expect(page.getByText('已完成 0/3 段')).toBeVisible();
    await expect(button(page, '连续对话')).toBeDisabled();
    expect(calls).toBe(1);
    expect(state.asr).toHaveLength(0);
    expect(state.posts).toHaveLength(0);
    await expect(draft(page)).toHaveValue('未发送的文字');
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
