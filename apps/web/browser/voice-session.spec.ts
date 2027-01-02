import { expect, test, type Page } from '@playwright/test';
import { active, button, draft, released, setup, signal, start } from './voice-fixture.ts';
import { started, startedWithDraft } from './conversations.ts';
import { answer, toast } from './overlays.ts';

test.use({ locale: 'zh-CN', viewport: { width: 360, height: 730 } });

const refreshHistory = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('focus')));

async function chooseMenuItem(page: Page, name: string | RegExp) {
  await button(page, '会话与设置').click();
  await button(page, name).click();
}

test('303/304 · 收音关闭时仍能打字，重新开放也不自动收音', async ({ page }) => {
  const state = await setup(page, ['first'], false, { input: false });
  await expect(button(page, '录音')).toBeDisabled();
  await draft(page).fill('打字聊天');
  await button(page, '发送').click();
  await expect(page.locator('.mine')).toHaveText('打字聊天');
  state.input = true;
  await expect(button(page, '连续对话')).toBeEnabled();
  expect(await active(page)).toBeUndefined();
  expect(state.asr).toHaveLength(0);
});

test('303 · 录音途中关闭输入后立即放弃该段', async ({ page }) => {
  const state = await setup(page);
  await start(page, '录音');
  await signal(page, 'segment');
  state.input = false;
  await released(page);
  await expect(button(page, '录音')).toBeDisabled();
  expect(state.asr).toHaveLength(0);
  expect(state.posts).toHaveLength(0);
});

test('304 · 授权失效通知先停收，等待历史核对时不允许重启', async ({ page }) => {
  const state = await setup(page);
  await start(page);
  await signal(page, 'segment');
  const player = page.locator('.voice-player audio');
  await expect(player).toHaveAttribute('src', /^blob:/);
  const url = (await player.getAttribute('src'))!;
  const read = Promise.withResolvers<void>();
  await page.route(
    '**/api/local/conversations/first/turns?*',
    async route => {
      await read.promise;
      return route.fulfill({ status: 401, json: {} });
    },
    { times: 1 }
  );
  await page.evaluate(() => (window as any).events.dispatchEvent(new Event('unavailable')));
  await released(page);
  await expect(button(page, '连续对话')).toBeDisabled();
  await expect(player).toHaveCount(0);
  expect(await playable(page, url)).toBe(false);
  read.resolve();
  await expect(button(page, '连续对话')).toBeEnabled();
  expect(state.posts).toHaveLength(1);
  expect(await active(page)).toBe('ended');
});

test('303 · 浏览另一会话立即放弃单段录音，迟到的转写不进入新通话', async ({ page }) => {
  const state = await setup(page, ['second', 'first']);
  await draft(page).fill('会话一的草稿');
  await start(page, '录音');
  await signal(page, 'segment');
  await chooseMenuItem(page, started(2));
  await released(page);
  expect(state.asr).toEqual([]);
  await chooseMenuItem(page, startedWithDraft(1));
  await expect(draft(page)).toHaveValue('会话一的草稿');

  const late = Promise.withResolvers<void>();
  state.transcribe = async index => {
    if (index === 1) await late.promise;
    return { json: { text: index === 1 ? '旧片段' : '新片段' } };
  };
  await start(page, '录音');
  await signal(page, 'segment');
  await button(page, '结束录音').click();
  await expect.poll(() => state.asr.length).toBe(1);
  await chooseMenuItem(page, started(2));
  await start(page);
  late.resolve();
  await signal(page, 'segment');
  await expect.poll(() => state.posts.map(post => post.input)).toEqual(['新片段']);
  expect(state.postConversations).toEqual(['second']);
  await button(page, '挂断').click();
});

for (const mode of ['录音', '连续对话'] as const) {
  test(`303/304 · ${mode}途中切换模型，作废旧结果`, async ({ page }) => {
    const state = await setup(page, ['first'], false, { openai: true });
    await draft(page).fill('保留在这里');
    const late = Promise.withResolvers<void>();
    state.transcribe = async index => {
      if (index === 1) await late.promise;
      return { json: { text: '第' + index + '段' } };
    };
    await start(page, mode);
    await signal(page, 'segment');
    if (mode === '录音') await button(page, '结束录音').click();
    await expect.poll(() => state.asr.length).toBe(1);
    // On a phone the model is chosen in the menu.
    await button(page, '会话与设置').click();
    await page.getByRole('combobox', { name: '聊天模型' }).selectOption('openai');
    await released(page);
    // The page says why it stopped, over the button of the menu.
    await expect(toast(page, '会话内容或设置有变化，已停止收音。没发出去的已丢弃。')).toBeVisible();
    await button(page, '关闭通知').click();
    await button(page, '会话与设置').click();
    await expect(button(page, '连续对话')).toBeEnabled();
    late.resolve();
    await start(page);
    await signal(page, 'segment');
    await expect(page.locator('.voice-transcript')).toHaveText('识别文字：第2段');
    expect(state.posts).toEqual([
      { input: '第2段', externalModel: 'cloud-model', client_message_id: expect.any(String) }
    ]);
    await expect(draft(page)).toHaveValue('保留在这里');
    await button(page, '挂断').click();
  });
}

test('304 · 后台通话转写中由另一会话开始录音，只提交新录音', async ({ page }) => {
  const state = await setup(page, ['second', 'first']);
  const late = Promise.withResolvers<void>();
  state.transcribe = async index => {
    if (index === 1) await late.promise;
    return { json: { text: '片段' + index } };
  };
  await start(page);
  await signal(page, 'segment');
  await expect.poll(() => state.asr.length).toBe(1);
  await chooseMenuItem(page, started(2));
  await page.evaluate(() => ((window as any).oldTrack = (window as any).track));
  await start(page, '录音');
  expect(await page.evaluate(() => (window as any).oldTrack.readyState)).toBe('ended');
  late.resolve();
  await signal(page, 'segment');
  await button(page, '结束录音').click();
  await expect(page.locator('.voice-transcript:visible')).toHaveText('识别文字：片段2');
  expect(state.postConversations).toEqual(['second']);
  await released(page);
});

test('405 · 连着说几句时最多两句同时转写，后面的先等着，按说的顺序一句不少', async ({ page }) => {
  const state = await setup(page);
  const gates = Array.from({ length: 5 }, () => Promise.withResolvers<void>());
  let busy = 0;
  let most = 0;
  state.transcribe = async index => {
    most = Math.max(most, ++busy);
    await gates[index - 1]!.promise;
    busy--;
    return { json: { text: '第' + index + '段' } };
  };
  await start(page);
  for (let i = 0; i < 5; i++) await signal(page, 'segment');
  await expect.poll(() => state.asr.length).toBe(2);
  // 第二句先转完，第四句接上，第三句还在等第一句。
  gates[1]!.resolve();
  await expect.poll(() => state.asr.length).toBe(3);
  for (const gate of gates) gate.resolve();
  await expect.poll(() => state.posts.length).toBe(5);
  expect(state.asr).toHaveLength(5);
  expect(most).toBe(2);
  await expect(button(page, '挂断')).toBeVisible();
  await button(page, '挂断').click();
});

const playable = (page: Page, url: string) =>
  page.evaluate(
    src =>
      fetch(src).then(
        response => response.ok,
        () => false
      ),
    url
  );

for (const mode of ['录音', '连续对话'] as const) {
  for (const action of ['删除会话', '退出账号', '数据版本变化', '刷新'] as const) {
    test(`303/304 · ${mode}期间${action}会丢弃未发片段并撤销回听地址`, async ({ page }) => {
      const conversations = ['first'];
      const state = await setup(page, conversations);
      const speak = async () => {
        if (mode === '录音') await start(page, mode);
        await signal(page, 'segment');
        if (mode === '录音') await button(page, '结束录音').click();
      };
      if (mode === '连续对话') await start(page);
      await speak();
      const player = page.locator('.voice-player audio');
      await expect(player).toHaveAttribute('src', /^blob:/);
      const url = (await player.getAttribute('src'))!;
      expect(await playable(page, url)).toBe(true);
      const late = Promise.withResolvers<void>();
      state.transcribe = async () => {
        await late.promise;
        return { json: { text: '旧结果' } };
      };
      await speak();
      await expect.poll(() => state.asr.length).toBe(2);

      if (action === '删除会话') {
        await page.route('**/api/local/conversations/first', route => {
          expect(route.request().method()).toBe('DELETE');
          conversations.length = 0;
          return route.fulfill({ status: 204 });
        });
        await chooseMenuItem(page, '移除本会话');
        await answer(page, '移除');
        await expect(button(page, '开始聊天')).toBeVisible();
      } else if (action === '退出账号') {
        await page.route('**/api/local/logout', route => route.fulfill({ status: 204 }));
        await page.route('**/api/local/conversations', route => route.fulfill({ status: 401, json: {} }));
        await chooseMenuItem(page, '退出 demo');
        await expect(page.locator('.login-panel')).toBeVisible();
      } else if (action === '数据版本变化') {
        state.dataVersion++;
        await refreshHistory(page);
        await expect(page.locator('.mine')).toHaveText('第1段');
      } else {
        await page.reload();
        await expect(page.locator('.mine')).toHaveText('第1段');
      }
      late.resolve();
      await expect(player).toHaveCount(0);
      expect(await playable(page, url)).toBe(false);
      if (action === '刷新') expect(await active(page)).toBeUndefined();
      else await released(page);
      expect(state.posts).toHaveLength(1);
    });
  }
}

for (const accepted of [true, false]) {
  test(`304 · 回执丢失后按原编号核对${accepted ? '已接收' : '未接收'}的消息，后续语音不补发`, async ({ page }) => {
    const state = await setup(page);
    const dropped = Promise.withResolvers<void>();
    await page.route('**/api/local/conversations/first/turns', async route => {
      expect(route.request().method()).toBe('POST');
      state.posts.push(route.request().postDataJSON());
      await dropped.promise;
      await route.abort();
    });
    await draft(page).fill('我的草稿');
    await start(page);
    await signal(page, 'segment');
    await expect.poll(() => state.posts.length).toBe(1);
    await signal(page, 'segment');
    await expect.poll(() => state.asr.length).toBe(2);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await released(page);
    dropped.resolve();
    const unknown = page.getByText(/语音提交结果待确认/);
    await expect(unknown).toBeVisible();
    const first = state.posts[0];
    if (accepted)
      state.replies.push({ ...first, conversation: 'first', reply_id: 'r1', reply: '已接收', kind: 'normal' });
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    const read = page.waitForResponse(response => response.url().includes('/turns?'));
    await refreshHistory(page);
    await read;
    await expect(page.locator('.mine')).toHaveCount(accepted ? 1 : 0);
    if (accepted) {
      await expect(page.locator('.mine')).toHaveText(first.input);
      await expect(unknown).toBeHidden();
    } else await expect(unknown).toBeVisible();
    await expect(button(page, '连续对话')).toBeEnabled();
    await expect(draft(page)).toHaveValue('我的草稿');
    expect(state.posts).toHaveLength(1);
    await released(page);
  });
}

test('303/304 · 英文移动界面标明静音和回听，不挤出发送按钮', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('momo.ui.language', 'en'));
  await setup(page);
  await button(page, 'Continuous conversation').click();
  await expect(page.getByText('Call active')).toBeVisible();
  await button(page, 'Mute').click();
  await released(page);
  await expect(button(page, 'Unmute')).toBeVisible();
  await button(page, 'Hang up').click();
  await button(page, 'Record').click();
  await expect(button(page, 'Finish recording')).toBeEnabled();
  await signal(page, 'segment');
  await button(page, 'Finish recording').click();
  await expect(button(page, 'Play my recording')).toBeVisible();
  await expect(page.locator('.voice-transcript')).toHaveText('Transcript: 第1段');
  await expect(button(page, 'Send')).toBeInViewport();
  expect(await page.locator('.composer').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});
