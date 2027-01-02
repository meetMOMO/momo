import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { devices, expect, test, type Page } from '@playwright/test';
import { clean } from './clean';
import type { Voices } from '@meetmomo/momo-contract';
import { mockServer } from './mock';
import { alert, status, toast } from '../browser/overlays.ts';
import { microphone, released, signal, start } from '../browser/voice-fixture.ts';

// MOMO-US-401 AC4, AC5 and MOMO-US-408 AC7 against the built server page.
const dist = new URL('../dist-server/', import.meta.url);

// Every voice control there could be. Text input does not depend on any of them.
async function noVoice(page: Page) {
  await expect(page.getByRole('button', { name: /^(录音|连续对话|Record|Continuous conversation)$/ })).toHaveCount(0);
  await expect(page.getByText(/只听我的声音|Only listen to my voice/)).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: /朗读|aloud/ })).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: /朗读音色|Reading voice/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /朗读音色|reading voice/ })).toHaveCount(0);
  await expect(page.locator('.voice-buttons, .voice-input, .speaker-panel')).toHaveCount(0);
}

test('AC4 · dist-server holds the chat page and its icon, and none of the developer pages', () => {
  const files = readdirSync(dist, { recursive: true, encoding: 'utf8' });
  expect(files).toContain('momo.svg');
  expect(files.filter(file => /review|probe|_headers|labels/.test(file))).toEqual([]);
  expect(existsSync(new URL('review', dist))).toBe(false);
  const code = files
    .filter(file => /\.(js|html)$/.test(file))
    .map(file => readFileSync(new URL(file, dist), 'utf8'))
    .join('\n');
  // The dashboard, the labelling redirect, the developer header and the test accounts are not shipped.
  for (const text of ['Cloudflare Pages', '/review/', '开发环境', 'probe.json', 'synthetic-a'])
    expect(code, text).not.toContain(text);
  expect(code).toContain('<title>Momo</title>');
});

test('607 · 电脑浏览器能把它装成一个独立窗口的 App，部署配置放行了它要的每个文件', async ({ page, browserName }) => {
  await mockServer(page);
  await page.goto('/');
  await expect(page.locator('.login-panel')).toBeVisible();
  // Only Chromium can be asked. The nightly run opens this page in WebKit and Firefox too.
  if (browserName === 'chromium') {
    const devtools = await page.context().newCDPSession(page);
    const { url, errors } = await devtools.send('Page.getAppManifest');
    expect(new URL(url).pathname).toBe('/manifest.webmanifest');
    expect(errors).toEqual([]);
    // The browser itself says what keeps it from offering to install the page.
    expect((await devtools.send('Page.getInstallabilityErrors')).installabilityErrors).toEqual([]);
  }
  const manifest = JSON.parse(readFileSync(new URL('manifest.webmanifest', dist), 'utf8')) as {
    display: string;
    description: string;
    icons: { src: string; sizes: string }[];
  };
  expect(manifest.display).toBe('standalone');
  expect(manifest.description).toContain('AI');
  const site = readFileSync(new URL('../../../deploy/server/Caddyfile', import.meta.url), 'utf8');
  expect(site).toContain("manifest-src 'self'");
  const served = /^\t@icon path (.+)$/m.exec(site)?.[1]?.split(' ') ?? [];
  const needed = [...new Set(manifest.icons.map(icon => icon.src))];
  expect(served.toSorted()).toEqual(['/momo.svg', '/manifest.webmanifest', ...needed].toSorted());
  for (const path of served) expect(existsSync(new URL(`.${path}`, dist)), path).toBe(true);
  // Each picture is as large as the manifest says.
  for (const icon of manifest.icons) {
    const picture = readFileSync(new URL(`.${icon.src}`, dist));
    expect(`${picture.readUInt32BE(16)}x${picture.readUInt32BE(20)}`, icon.src).toBe(icon.sizes);
  }
});

test('AC4 · the home page is the chat and every other address is not found, without calling the API', async ({
  page
}) => {
  const state = await mockServer(page);
  await page.goto('/');
  await expect(page.locator('.login-panel')).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  for (const path of ['/c', '/c/00000000-0000-4000-8000-000000000001', '/pet']) {
    await page.goto(path);
    await expect(page.locator('.login-panel')).toBeVisible();
  }
  // The panel can be there before the last request of the page is on its way.
  await page.waitForLoadState('networkidle');
  const before = state.requests.length;
  const closed = [
    '/chat',
    '/chat/abc',
    '/local',
    '/local/abc',
    '/local/review',
    '/review/labels.html',
    '/review/labels.js',
    '/review/cards/v05-a.json',
    '/cloudflare',
    '/cloudflare/verify',
    '/probe.json',
    '/_headers'
  ];
  for (const path of closed) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: '找不到这个页面' }), path).toBeVisible();
  }
  expect(state.requests.length).toBe(before);
  await clean(page, 'not found');
  await page.getByRole('link', { name: '回到首页' }).click();
  await expect(page.locator('.login-panel')).toBeVisible();
});

// True whether the debug switch is on or off, which is what the line over the chat tells (MOMO-US-503).
const staffLine =
  'Momo 还在调试时，工作人员可能会查看你的聊天和记忆，也可能重置你的口令。现在能不能看，聊天页上一直写着，以后也可能会变。如果你填了紧急联系人，出现危机时值班的人可以查到。以上每次都会留下记录。';
test('404 · 有邀请码才注册：先看到说明，码不对时留在表单里，成功后直接进去', async ({ page }) => {
  const state = await mockServer(page);
  state.signupOpen = true;
  state.recoveryCode = 'ABCD-EFGH-JKMN-PQRS';
  await page.goto('/');
  await page.getByRole('button', { name: '有邀请码，注册新账号' }).click();
  const form = page.locator('.signup-form');
  await expect(form).toContainText('发给阿里云');
  await expect(form).toContainText('MiniMax 或阿里云');
  await expect(form).toContainText(staffLine);
  await clean(page, 'signup');
  await form.getByLabel('邀请码').fill('BAD-CODE');
  await form.getByLabel('账号名').fill('xiaoyu');
  await form.getByLabel('口令').fill('sample-password');
  await form.getByLabel('出生日期').fill('1990-05-06');
  await form.getByLabel('姓名或称呼').fill('小林');
  await form.getByLabel('电话').fill('138 0000 0000');
  const submit = form.getByRole('button', { name: '注册', exact: true });
  await submit.click();
  // The browser itself refuses while the box is not ticked.
  expect(state.signups).toEqual([]);
  await form.getByRole('checkbox').check();
  await submit.click();
  await expect(form.getByRole('alert')).toHaveText('这个邀请码不能用。');
  await form.getByLabel('邀请码').fill('GOOD-CODE');
  await submit.click();
  // The recovery code is on the screen this once (MOMO-US-509).
  await expect(page.locator('.recovery-code')).toHaveText('ABCD-EFGH-JKMN-PQRS');
  await clean(page, 'recovery code');
  await page.getByRole('checkbox', { name: '我已经保存好了' }).check();
  await page.getByRole('button', { name: '继续' }).click();
  await expect(page.locator('.onboarding')).toBeVisible();
  await expect(page.getByText('ABCD-EFGH-JKMN-PQRS')).toHaveCount(0);
  expect(state.signups.at(-1)).toMatchObject({ user: 'xiaoyu', birthDate: '1990-05-06', agreed: true });
});

for (const width of [320, 1440])
  test(`404 · 填了备案号时，登录和注册页的最下面都有，链到备案系统；没填就没有（${width} px）`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const state = await mockServer(page);
    state.signupOpen = true;
    const filing = page.locator('.filing');
    const open = async () => {
      const answered = page.waitForResponse(response => response.url().endsWith('/notice'));
      await page.goto('/');
      await answered;
      await expect(page.getByRole('button', { name: '有邀请码，注册新账号' })).toBeVisible();
    };
    await open();
    await expect(filing).toHaveCount(0);
    await expect(page.getByText(/ICP备|公网安备/)).toHaveCount(0);

    // Only one of the two numbers is there as long as the other is not.
    state.filing = { icp: '京ICP备00000000号-1' };
    await open();
    await expect(filing.getByRole('link')).toHaveText(['京ICP备00000000号-1']);

    state.filing.police = '京公网安备00000000000000号';
    await open();
    const shown = async () => {
      await expect(filing.getByRole('link')).toHaveText(['京ICP备00000000号-1', '京公网安备00000000000000号']);
      const links = await filing
        .getByRole('link')
        .evaluateAll(all => all.map(link => [(link as HTMLAnchorElement).href, (link as HTMLAnchorElement).target]));
      expect(links).toEqual([
        ['https://beian.miit.gov.cn/', '_blank'],
        ['https://beian.mps.gov.cn/#/query/webSearch?code=00000000000000', '_blank']
      ]);
      // Below everything else, and nothing sticks out at the side.
      const [panel, below] = [await page.locator('.login-panel').boundingBox(), await filing.boundingBox()];
      expect(below!.y).toBeGreaterThanOrEqual(panel!.y + panel!.height);
      expect(await page.locator('html').evaluate(element => element.scrollWidth)).toBe(width);
    };
    await shown();
    await clean(page, 'login with filing numbers');
    await page.getByRole('button', { name: '有邀请码，注册新账号' }).click();
    await expect(page.locator('.signup-form')).toBeVisible();
    await shown();
  });

test('404 · 调试时谁都可以注册：只填账号名和口令，同意说明后直接进去', async ({ page }) => {
  const state = await mockServer(page);
  state.signupOpen = 'anyone';
  await page.goto('/');
  await page.getByRole('button', { name: '没有账号，注册一个' }).click();
  const form = page.locator('.signup-form');
  await expect(form).toContainText('发给阿里云');
  for (const label of ['邀请码', '出生日期', '姓名或称呼', '电话']) await expect(form.getByLabel(label)).toHaveCount(0);
  await clean(page, 'open signup');
  await form.getByLabel('账号名').fill('taken');
  await form.getByLabel('口令').fill('sample-password');
  const submit = form.getByRole('button', { name: '注册', exact: true });
  await submit.click();
  expect(state.signups).toEqual([]);
  await form.getByRole('checkbox').check();
  await submit.click();
  await expect(form.getByRole('alert')).toHaveText('这个账号名已经用过了，请换一个。');
  await form.getByLabel('账号名').fill('xiaoyu');
  await submit.click();
  await expect(page.locator('.onboarding')).toBeVisible();
  expect(Object.keys(state.signups.at(-1)!).sort()).toEqual(['agreed', 'notice', 'password', 'timezone', 'user']);
  expect(state.unexpected).toEqual([]);
});

for (const signupOpen of [true, 'anyone'] as const)
  test(`404.5、503 · ${signupOpen === true ? '用邀请码' : '不用邀请码'}注册时，说明旁边写着工作人员现在能不能看聊天，跟着调试开关变`, async ({
    page
  }) => {
    const state = await mockServer(page);
    state.signupOpen = signupOpen;
    await page.goto('/');
    await page
      .getByRole('button', { name: signupOpen === true ? '有邀请码，注册新账号' : '没有账号，注册一个' })
      .click();
    const told = page.locator('.signup-notice');
    await expect(told).toContainText('工作人员看不到聊天内容。');
    await expect(told).toContainText(staffLine);
    state.staff = true;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(told).toContainText('调试期间工作人员可以看到聊天内容，但不会实时回复你。');
    await expect(told).not.toContainText('工作人员看不到聊天内容');
  });

const signIn = async (page: Page) => {
  await page.goto('/');
  await page.getByLabel('账号', { exact: true }).fill('xiaoyu');
  await page.getByLabel('口令', { exact: true }).fill('sample-password');
  await page.getByRole('button', { name: '登录', exact: true }).click();
};
test('509 · 忘了口令：用恢复码设新口令，换到新的恢复码，再登录', async ({ page }) => {
  const state = await mockServer(page);
  await page.goto('/');
  await page.getByRole('button', { name: '忘了口令？' }).click();
  await page.getByRole('button', { name: '我有恢复码，设新口令' }).click();
  const form = page.locator('.signup-form');
  await form.getByLabel('账号名').fill('xiaoyu');
  await form.getByLabel('恢复码').fill('BAD-CODE');
  await form.getByLabel('新口令（至少 8 位）').fill('another-password');
  await form.getByLabel('再输一次新口令').fill('something-else');
  const submit = form.getByRole('button', { name: '设新口令' });
  await submit.click();
  await expect(form.getByRole('alert')).toHaveText('两次输入的新口令不一致。');
  await form.getByLabel('再输一次新口令').fill('another-password');
  await submit.click();
  await expect(form.getByRole('alert')).toHaveText('账号名或恢复码不对。');
  await form.getByLabel('恢复码').fill('GOOD-CODE');
  await submit.click();
  await expect(page.locator('.recovery-code')).toHaveText('NEXT-CODE');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: '继续' }).click();
  await expect(status(page)).toHaveText('新口令已设好，请用它登录。');
  await clean(page, 'recover');
  expect(state.unexpected).toEqual([]);
});

// The next request of this kind never reaches the server.
const dropped = (page: Page, path: string) =>
  page.route(`**/api/local${path}`, route => route.abort('internetdisconnected'), { times: 1 });
// What may only be in the forms: neither the address nor anything the browser keeps has it.
async function forgotten(page: Page, secrets: RegExp) {
  const kept = await page.evaluate(() => JSON.stringify([location.href, { ...localStorage }, { ...sessionStorage }]));
  expect(kept).not.toMatch(secrets);
}
async function openSignup(page: Page, invited: boolean) {
  await page.goto('/');
  return fillSignup(page, invited);
}
async function fillSignup(page: Page, invited: boolean) {
  await page.getByRole('button', { name: invited ? '有邀请码，注册新账号' : '没有账号，注册一个' }).click();
  const form = page.locator('.signup-form');
  await form.getByLabel('账号名').fill('xiaoyu');
  await form.getByLabel('口令').fill('sample-password');
  if (invited) {
    await form.getByLabel('邀请码').fill('GOOD-CODE');
    await form.getByLabel('出生日期').fill('1990-05-06');
    await form.getByLabel('姓名或称呼').fill('小林');
    await form.getByLabel('电话').fill('138 0000 0000');
  }
  await form.getByRole('checkbox').check();
  return { form, submit: form.getByRole('button', { name: '注册', exact: true }) };
}
async function openRecovery(page: Page) {
  await page.goto('/');
  return fillRecovery(page);
}
async function fillRecovery(page: Page) {
  await page.getByRole('button', { name: '忘了口令？' }).click();
  await page.getByRole('button', { name: '我有恢复码，设新口令' }).click();
  const form = page.locator('.signup-form');
  await form.getByLabel('账号名').fill('xiaoyu');
  await form.getByLabel('恢复码').fill('GOOD-CODE');
  await form.getByLabel('新口令（至少 8 位）').fill('another-password');
  await form.getByLabel('再输一次新口令').fill('another-password');
  return { form, submit: form.getByRole('button', { name: '设新口令' }) };
}
async function keepCode(page: Page, code: string) {
  await expect(page.locator('.recovery-code')).toHaveText(code);
  await page.getByRole('checkbox', { name: '我已经保存好了' }).check();
  await page.getByRole('button', { name: '继续' }).click();
}
const missed = '这次没能显示恢复码。手上还没有的话，请换一个，忘了口令时要用它。';
// Whoever reads this has a code in hand, and it may be good for nothing by now.
const used = '设新口令时用过的那个恢复码可能已经失效，新的没能显示。请换一个，忘了口令时要用它。';

for (const invited of [true, false])
  test(`404.11 · ${invited ? '用邀请码' : '不用邀请码'}注册成功但答复丢了：再点一次就用刚设的口令登录，不说${invited ? '邀请码不能用' : '名字被人用了'}`, async ({
    page
  }) => {
    const state = await mockServer(page);
    Object.assign(state, { signupOpen: invited || 'anyone', recoveryCode: 'FIRST-CODE', lost: ['POST /register'] });
    const { form, submit } = await openSignup(page, invited);
    await submit.click();
    await expect(form.getByRole('alert')).toHaveText('暂时无法注册，请检查连接后重试。');
    await submit.click();
    await keepCode(page, 'FIRST-CODE');
    await expect(page.locator('.onboarding')).toBeVisible();
    expect(state.signups).toHaveLength(2);
    expect(state.logins).toEqual([expect.objectContaining({ user: 'xiaoyu', password: 'sample-password' })]);
    await forgotten(page, /sample-password|GOOD-CODE|FIRST-CODE/);
    expect(state.unexpected).toEqual([]);
  });

test('404.11 · 名字真的被别人用了：没丢过答复就不试登录，丢过的每点一次最多试一次，还是说名字被用了', async ({
  page
}) => {
  const state = await mockServer(page);
  state.signupOpen = 'anyone';
  state.accounts = { xiaoyu: 'somebody-elses', laowang: 'somebody-elses' };
  const { form, submit } = await openSignup(page, false);
  const taken = '这个账号名已经用过了，请换一个。';
  await submit.click();
  await expect(form.getByRole('alert')).toHaveText(taken);
  expect(state.logins).toEqual([]);
  await dropped(page, '/register');
  await submit.click();
  await expect(form.getByRole('alert')).toHaveText('暂时无法注册，请检查连接后重试。');
  await submit.click();
  await expect(form.getByRole('alert')).toHaveText(taken);
  expect(state.logins).toHaveLength(1);
  // The same as on the phone: whoever mistyped the password they had just set can still put it right.
  await submit.click();
  await expect.poll(() => state.logins.length).toBe(2);
  await expect(form.getByRole('alert')).toHaveText(taken);
  // Nothing got lost for this name.
  await form.getByLabel('账号名').fill('laowang');
  await submit.click();
  await expect.poll(() => state.signups.length).toBe(4);
  await expect(form.getByRole('alert')).toHaveText(taken);
  expect(state.logins).toHaveLength(2);
});

test('404.11 · 注册的答复丢了，先回到登录页再打开表单：还记得，照样能进来', async ({ page }) => {
  const state = await mockServer(page);
  Object.assign(state, { signupOpen: true, lost: ['POST /register'] });
  const { form, submit } = await openSignup(page, true);
  await submit.click();
  await expect(form.getByRole('alert')).toHaveText('暂时无法注册，请检查连接后重试。');
  await form.getByRole('button', { name: '已有账号，去登录' }).click();
  await forgotten(page, /xiaoyu|sample-password|GOOD-CODE/);
  await (await fillSignup(page, true)).submit.click();
  await expect(page.locator('.onboarding')).toBeVisible();
  expect(state.logins).toHaveLength(1);
});

for (const way of ['注册', '用恢复码设新口令'])
  test(`404.9 · ${way}时口令太常见：写明换一个口令，不说邀请码或恢复码不对，换了就成`, async ({ page }) => {
    const state = await mockServer(page);
    const signup = way === '注册';
    Object.assign(state, { signupOpen: true, recoveryCode: 'FIRST-CODE' });
    // The page also asks with a GET whether anybody may sign up.
    let weak = true;
    await page.route(`**/api/local${signup ? '/register' : '/recover'}`, route => {
      if (!weak || route.request().method() !== 'POST') return route.fallback();
      weak = false;
      return route.fulfill({ status: 400, json: { error: 'weak_password' } });
    });
    const { form, submit } = signup ? await openSignup(page, true) : await openRecovery(page);
    await submit.click();
    await expect(form.getByRole('alert')).toHaveText('这个口令太常见，或者和账号名太像，容易被人猜到。请换一个。');
    await submit.click();
    await keepCode(page, signup ? 'FIRST-CODE' : 'NEXT-CODE');
    expect(state.unexpected).toEqual([]);
  });

for (const way of ['404.11 · 注册', '509.5 · 用恢复码设新口令'])
  test(`${way}时答复一直不来，也不报错：二十秒后能再点，再点一次就进来`, async ({ page }) => {
    await page.clock.install({ time: '2027-01-01T00:00:00Z' });
    const state = await mockServer(page);
    const signup = way.startsWith('404');
    state.signupOpen = 'anyone';
    const { form, submit } = signup ? await openSignup(page, false) : await openRecovery(page);
    // Done as asked, and then nothing comes back.
    state.accounts = { xiaoyu: signup ? 'sample-password' : 'another-password' };
    state.keptCode = 'NEXT-CODE';
    await page.route(signup ? '**/api/local/register' : '**/api/local/recover', () => {}, { times: 1 });
    await submit.click();
    await expect(form.locator('.btn.primary')).toBeDisabled();
    await page.clock.fastForward(20_000);
    await expect(form.getByRole('alert')).toHaveText(
      signup ? '暂时无法注册，请检查连接后重试。' : '现在设不了，请检查连接后重试。'
    );
    await submit.click();
    if (!signup) await keepCode(page, 'AGAIN-CODE');
    await expect(page.locator('.onboarding')).toBeVisible();
    expect(state.logins).toHaveLength(1);
  });

test('404.11 · 邀请码真的不对：丢过答复也还是说邀请码不能用；登录也没有答复时说连接，不说邀请码', async ({ page }) => {
  const state = await mockServer(page);
  Object.assign(state, { signupOpen: true, accounts: { xiaoyu: 'somebody-elses' } });
  const { form, submit } = await openSignup(page, true);
  await form.getByLabel('邀请码').fill('BAD-CODE');
  await dropped(page, '/register');
  await submit.click();
  await expect(form.getByRole('alert')).toHaveText('暂时无法注册，请检查连接后重试。');
  await submit.click();
  await expect(form.getByRole('alert')).toHaveText('这个邀请码不能用。');
  await dropped(page, '/login');
  await submit.click();
  await expect(form.getByRole('alert')).toHaveText('暂时无法注册，请检查连接后重试。');
});

test('509.5 · 用恢复码设新口令，答复丢了：再点一次就用新口令登录，并拿到新的恢复码', async ({ page }) => {
  const state = await mockServer(page);
  state.lost = ['POST /recover'];
  const { form, submit } = await openRecovery(page);
  await submit.click();
  await expect(form.getByRole('alert')).toHaveText('现在设不了，请检查连接后重试。');
  await submit.click();
  await keepCode(page, 'AGAIN-CODE');
  await expect(page.locator('.onboarding')).toBeVisible();
  expect(state.logins).toEqual([expect.objectContaining({ user: 'xiaoyu', password: 'another-password' })]);
  expect(state.codeRequests).toEqual([{ password: 'another-password' }]);
  await forgotten(page, /another-password|GOOD-CODE|AGAIN-CODE/);
  expect(state.unexpected).toEqual([]);
});

test('509.5 · 恢复码真的不对：没丢过答复就不试登录，丢过的每点一次最多试一次，还是说恢复码不对', async ({ page }) => {
  const state = await mockServer(page);
  state.accounts = { xiaoyu: 'the-old-password' };
  const { form, submit } = await openRecovery(page);
  await form.getByLabel('恢复码').fill('BAD-CODE');
  await submit.click();
  await expect(form.getByRole('alert')).toHaveText('账号名或恢复码不对。');
  expect(state.logins).toEqual([]);
  await dropped(page, '/recover');
  await submit.click();
  await expect(form.getByRole('alert')).toHaveText('现在设不了，请检查连接后重试。');
  await submit.click();
  await expect(form.getByRole('alert')).toHaveText('账号名或恢复码不对。');
  expect(state.logins).toHaveLength(1);
  await submit.click();
  await expect.poll(() => state.logins.length).toBe(2);
  await expect(form.getByRole('alert')).toHaveText('账号名或恢复码不对。');
});

test('509.5 · 答复丢了，先回到登录页再打开表单：还记得，照样能进来并拿到新的恢复码', async ({ page }) => {
  const state = await mockServer(page);
  state.lost = ['POST /recover'];
  const { form, submit } = await openRecovery(page);
  await submit.click();
  await expect(form.getByRole('alert')).toBeVisible();
  await form.getByRole('button', { name: '返回登录' }).click();
  await (await fillRecovery(page)).submit.click();
  await keepCode(page, 'AGAIN-CODE');
  await expect(page.locator('.onboarding')).toBeVisible();
});

for (const [arrived, password] of [
  [true, 'another-password'],
  [false, 'the-old-password']
] as const)
  test(`509.5 · 答复丢了以后直接去登录，${arrived ? '新口令已经生效' : '其实没设成，用的还是原来的口令'}：写明手上的恢复码可能失效，不替人换掉`, async ({
    page
  }) => {
    const state = await mockServer(page);
    Object.assign(state, { onboarding: 'done', accounts: { xiaoyu: 'the-old-password' } });
    if (arrived) state.lost = ['POST /recover'];
    const { form, submit } = await openRecovery(page);
    if (!arrived) await dropped(page, '/recover');
    await submit.click();
    await expect(form.getByRole('alert')).toBeVisible();
    await form.getByRole('button', { name: '返回登录' }).click();
    const login = async (user: string, password: string) => {
      await page.getByLabel('账号', { exact: true }).fill(user);
      await page.getByLabel('口令', { exact: true }).fill(password);
      await page.getByRole('button', { name: '登录', exact: true }).click();
    };
    // Nobody else hears of it.
    await login('laowang', 'sample-password');
    await page.getByRole('button', { name: /^退出 / }).click();
    await login('xiaoyu', password);
    await expect(toast(page)).toContainText(used);
    expect(state.codeRequests).toEqual([{}, {}]);
    await toast(page).getByRole('button', { name: '换一个恢复码' }).click();
    const panel = page.getByRole('dialog', { name: '换一个恢复码' });
    await panel.getByLabel('当前口令').fill(password);
    // The one before it stops working also when nobody sees the new one.
    await dropped(page, '/recovery-code');
    await panel.getByRole('button', { name: '换一个', exact: true }).click();
    await expect(panel.getByRole('alert')).toHaveText('没收到答复，原来的恢复码可能已经失效。请检查连接后再换一次。');
    await panel.getByRole('button', { name: '换一个', exact: true }).click();
    await keepCode(page, 'AGAIN-CODE');
    await expect(toast(page)).toHaveCount(0);
  });

test('509.5 · 答复丢了以后工作人员又发了临时口令：先设新口令，不直接进聊天，也写明手上的恢复码可能失效', async ({
  page
}) => {
  const state = await mockServer(page);
  state.lost = ['POST /recover', 'POST /password'];
  const { form, submit } = await openRecovery(page);
  await submit.click();
  await expect(form.getByRole('alert')).toBeVisible();
  state.temporary = true;
  await submit.click();
  await expect(page.getByRole('heading', { name: '请先设一个新口令' })).toBeVisible();
  expect(state.codeRequests).toEqual([]);
  // This answer gets lost too. Then the password is set, and a temporary one is not there to be replaced any more.
  const fill = async (next: string) => {
    await page.getByLabel('新口令（至少 8 位）').fill(next);
    await page.getByLabel('再输一次新口令').fill(next);
    await page.getByRole('button', { name: '修改口令' }).click();
  };
  await fill('one-more-password');
  await expect(alert(page)).toHaveText('暂时无法修改，请检查连接后重试。');
  expect(state.accounts.xiaoyu).toBe('one-more-password');
  // Whoever takes another one now gets that one.
  await fill('something-else');
  await expect(page.locator('.onboarding')).toBeVisible();
  expect(state.accounts.xiaoyu).toBe('something-else');
  await expect(toast(page)).toContainText(used);
});

test('509.5 · 用新口令登录进来了，但新的恢复码一直没有答复：写明用过的那个可能已经失效', async ({ page }) => {
  const state = await mockServer(page);
  state.lost = ['POST /recover', 'POST /recovery-code', 'POST /recovery-code'];
  const { form, submit } = await openRecovery(page);
  await submit.click();
  await expect(form.getByRole('alert')).toBeVisible();
  await submit.click();
  await expect(page.locator('.onboarding')).toBeVisible();
  await expect(toast(page)).toContainText(used);
  expect(state.codeRequests).toHaveLength(2);
});

// The window for a new password, and what it says went wrong.
async function passwordPanel(page: Page) {
  const state = await mockServer(page);
  state.onboarding = 'done';
  state.accounts = { xiaoyu: 'sample-password' };
  await signIn(page);
  await page.getByRole('button', { name: '修改口令' }).click();
  const panel = page.getByRole('dialog', { name: '修改口令' });
  const fill = async (current: string, next: string) => {
    await panel.getByLabel('当前口令').fill(current);
    await panel.getByLabel('新口令（至少 8 位）').fill(next);
    await panel.getByLabel('再输一次新口令').fill(next);
    await panel.getByRole('button', { name: '修改口令' }).click();
  };
  return { state, panel, fill, said: panel.getByRole('alert') };
}
const unsurePassword = '没能确认口令改好没有。请检查连接，内容不用改，再试一次。确认以前先别退出登录，新旧口令都留着。';

for (const way of ['断了', '一直不来，也不报错'])
  test(`509 · 修改口令其实改好了，答复${way}：说没能确认，内容不改再点一次就成了，新口令登得进去`, async ({ page }) => {
    await page.clock.install({ time: '2027-01-01T00:00:00Z' });
    const { state, panel, fill, said } = await passwordPanel(page);
    await expect(panel).toContainText('恢复码还能用。如果别人可能看到过它，也请换一个恢复码。');
    if (way === '断了') {
      state.lost = ['POST /password'];
      await fill('sample-password', 'another-password');
    } else {
      // Done as asked, and then nothing comes back.
      await page.route('**/api/local/password', () => {}, { times: 1 });
      await fill('sample-password', 'another-password');
      await expect(panel.getByRole('button', { name: '正在修改…' })).toBeDisabled();
      state.accounts = { xiaoyu: 'another-password' };
      await page.clock.fastForward(20_000);
    }
    await expect(said).toHaveText(unsurePassword);
    await panel.getByRole('button', { name: '修改口令' }).click();
    await expect(panel).toHaveCount(0);
    await expect(toast(page)).toContainText('口令已修改');

    await page.getByRole('button', { name: /^退出 / }).click();
    await page.getByLabel('账号', { exact: true }).fill('xiaoyu');
    await page.getByLabel('口令', { exact: true }).fill('another-password');
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await expect(page.getByRole('button', { name: '退出 xiaoyu' })).toBeVisible();
    expect(state.unexpected).toEqual([]);
  });

test('509 · 修改口令的答复丢了，再试时换了一个新口令：改成后来填的那个，不会留下两个都不对的口令', async ({ page }) => {
  const { state, panel, fill, said } = await passwordPanel(page);
  state.lost = ['POST /password'];
  await fill('sample-password', 'first-new-password');
  await expect(said).toHaveText(unsurePassword);
  expect(state.accounts.xiaoyu).toBe('first-new-password');
  await fill('sample-password', 'second-new-password');
  await expect(panel).toHaveCount(0);
  await expect(toast(page)).toContainText('口令已修改');
  expect(state.accounts.xiaoyu).toBe('second-new-password');
});

for (const [why, answer] of [
  ['没有网络', undefined],
  ['服务器忙', { status: 503, json: { error: 'unavailable' } }]
] as const)
  test(`509 · 修改口令时${why}，什么都没改：说没能确认；之后当前口令填错，照常说不对，填对就改好`, async ({ page }) => {
    const { state, panel, fill, said } = await passwordPanel(page);
    await page.route(
      '**/api/local/password',
      route => (answer ? route.fulfill(answer) : route.abort('internetdisconnected')),
      { times: 1 }
    );
    await fill('sample-password', 'another-password');
    await expect(said).toHaveText(unsurePassword);
    await fill('not-the-password', 'another-password');
    await expect(said).toHaveText('当前口令不对。');
    await fill('not-the-password', 'third-password');
    await expect(said).toHaveText('当前口令不对。');
    expect(state.accounts.xiaoyu).toBe('sample-password');
    await fill('sample-password', 'another-password');
    await expect(panel).toHaveCount(0);
    expect(state.accounts.xiaoyu).toBe('another-password');
  });

test('509.6 · 注册后恢复码的答复丢了：用刚设的口令再要一次，换成新的并显示', async ({ page }) => {
  const state = await mockServer(page);
  Object.assign(state, { signupOpen: true, recoveryCode: 'FIRST-CODE', lost: ['POST /recovery-code'] });
  const { submit } = await openSignup(page, true);
  await submit.click();
  await keepCode(page, 'AGAIN-CODE');
  await expect(page.locator('.onboarding')).toBeVisible();
  expect(state.codeRequests).toEqual([{}, { password: 'sample-password' }]);
  await expect(toast(page)).toHaveCount(0);
});

test('509.6 · 恢复码一直没有答复：照样进得去，写明没能显示，可以马上换一个', async ({ page }) => {
  const state = await mockServer(page);
  Object.assign(state, {
    signupOpen: 'anyone',
    recoveryCode: 'FIRST-CODE',
    lost: ['POST /recovery-code', 'POST /recovery-code']
  });
  const { submit } = await openSignup(page, false);
  await submit.click();
  await expect(page.locator('.onboarding')).toBeVisible();
  await expect(toast(page)).toContainText(missed);
  await clean(page, 'missed code');
  await toast(page).getByRole('button', { name: '换一个恢复码' }).click();
  await expect(toast(page)).toHaveCount(0);
  const panel = page.getByRole('dialog', { name: '换一个恢复码' });
  await panel.getByLabel('当前口令').fill('sample-password');
  await panel.getByRole('button', { name: '换一个', exact: true }).click();
  await keepCode(page, 'AGAIN-CODE');
  await expect(panel).toHaveCount(0);
  expect(state.unexpected).toEqual([]);
});

test('509.6 · 登录后恢复码的答复丢了：不拿口令去换，免得抄下来的那个失效，只写明并让人自己决定', async ({ page }) => {
  const state = await mockServer(page);
  state.onboarding = 'done';
  state.lost = ['POST /recovery-code'];
  await signIn(page);
  await expect(toast(page)).toContainText(missed);
  expect(state.codeRequests).toEqual([{}]);
  await toast(page).getByRole('button', { name: '知道了' }).click();
  await expect(toast(page)).toHaveCount(0);
  // Whoever has one already is told so, and there is nothing to say.
  state.signedIn = false;
  await signIn(page);
  await expect(page.getByRole('button', { name: /^退出 / })).toBeVisible();
  expect(state.codeRequests).toEqual([{}, {}]);
  await expect(toast(page)).toHaveCount(0);
});

test('502 · 用临时口令登录，先设新口令才进得去，刷新页面也一样', async ({ page }) => {
  const state = await mockServer(page);
  state.temporary = true;
  await signIn(page);
  await expect(page.getByRole('heading', { name: '请先设一个新口令' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: '请先设一个新口令' })).toBeVisible();
  await page.getByLabel('新口令（至少 8 位）').fill('another-password');
  await page.getByLabel('再输一次新口令').fill('another-password');
  await page.getByRole('button', { name: '修改口令' }).click();
  await expect(page.locator('.onboarding')).toBeVisible();
  expect(state.unexpected).toEqual([]);
});

test('502 · 换掉临时口令时答复丢了：内容不改再点一次就进得去', async ({ page }) => {
  const state = await mockServer(page);
  state.temporary = true;
  state.lost = ['POST /password'];
  await signIn(page);
  await page.getByLabel('新口令（至少 8 位）').fill('another-password');
  await page.getByLabel('再输一次新口令').fill('another-password');
  await page.getByRole('button', { name: '修改口令' }).click();
  await expect(alert(page)).toHaveText('暂时无法修改，请检查连接后重试。');
  await page.getByRole('button', { name: '修改口令' }).click();
  await expect(page.locator('.onboarding')).toBeVisible();
  expect(state.unexpected).toEqual([]);
});

test('503 · 常驻说明跟着调试开关变；没同意新说明时先确认，自己的数据照样能看', async ({ page }) => {
  const state = await mockServer(page);
  state.staff = true;
  state.agreed = false;
  state.onboarding = 'done';
  state.conversations = [{ id: '00000000-0000-4000-8000-000000000001', created_at: '2026-12-22T02:00:00Z' }];
  await signIn(page);
  const line = page.getByRole('note');
  await expect(line).toContainText('调试期间工作人员可以看到聊天内容，但不会实时回复你');
  await page.getByLabel('消息', { exact: true }).fill('你好');
  await expect(page.getByRole('button', { name: '发送', exact: true })).toBeDisabled();
  await expect(page.getByRole('region', { name: '记忆与数据', exact: true })).toBeVisible();
  const ask = page.locator('.access-panel');
  await expect(ask).toContainText(staffLine);
  await clean(page, 'agree');
  await ask.getByRole('checkbox').check();
  await ask.getByRole('button', { name: '同意并继续聊天' }).click();
  await expect(ask).toHaveCount(0);
  await expect(page.getByRole('button', { name: '发送', exact: true })).toBeEnabled();
  state.staff = false;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(line).toContainText('工作人员看不到聊天内容。出现危机或收到投诉时会有人处理，但这里不是实时人工服务');
  await expect(line).not.toContainText('没有人工值守');
  expect(state.unexpected).toEqual([]);
});

test('505 · 在提交过的地方看到答复', async ({ page }) => {
  const state = await mockServer(page);
  state.onboarding = 'done';
  const filed = { kind: 'complaint', category: 'content', state: 'resolved', created_at: '2026-12-20T02:00:00Z' };
  state.complaints = [
    {
      ...filed,
      source: 'form',
      id: 'a',
      text: '不对',
      due_at: '2026-12-27T02:00:00Z',
      answer: '已经改了',
      answered_at: '2026-12-21T02:00:00Z'
    },
    {
      ...filed,
      source: 'notice',
      kind: 'appeal',
      id: 'b',
      text: null,
      due_at: '2026-12-27T02:00:00Z',
      answer: null,
      answered_at: null,
      state: 'received'
    }
  ];
  await signIn(page);
  await page.getByRole('button', { name: '投诉与退出' }).click();
  const history = page.getByRole('region', { name: '我提交过的' });
  await expect(history).toContainText('已经改了');
  await expect(history).toContainText('对安全提示的申诉');
  await expect(history).not.toContainText('文字已随数据删除清除');
});

// Writes a complaint and leaves the panel by a slip of the hand.
async function halfWritten(page: Page, words: string) {
  await page.getByRole('button', { name: '投诉与退出' }).click();
  const panel = page.getByRole('dialog', { name: '投诉、申诉与退出' });
  await panel.getByRole('combobox', { name: '涉及' }).selectOption('privacy');
  await panel.getByRole('textbox', { name: '说明' }).fill(words);
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  return panel;
}

test('505 · 投诉写到一半按了 Esc：再打开时字和选的类别都在；发出去或者退出以后就没有了', async ({ page }) => {
  const state = await mockServer(page);
  state.onboarding = 'done';
  await signIn(page);
  const open = () => page.getByRole('button', { name: '投诉与退出' }).click();
  const panel = await halfWritten(page, '我看到了别人的聊天');
  const words = panel.getByRole('textbox', { name: '说明' });
  await open();
  await expect(words).toHaveValue('我看到了别人的聊天');
  await expect(panel.getByRole('combobox', { name: '涉及' })).toHaveValue('privacy');
  await panel.getByRole('button', { name: '提交', exact: true }).click();
  await expect(panel).toContainText('40000000-0000-4000-8000-000000000001');
  expect(state.filed).toEqual([{ kind: 'complaint', category: 'privacy', text: '我看到了别人的聊天' }]);
  await page.keyboard.press('Escape');
  await open();
  await expect(words).toHaveValue('');
  await page.keyboard.press('Escape');

  // Somebody else may use this page next.
  await halfWritten(page, '还有一件事');
  await page.getByRole('button', { name: /^退出 / }).click();
  await signIn(page);
  await open();
  await expect(words).toHaveValue('');
  expect(state.unexpected).toEqual([]);
});

test('505 · 投诉写到一半登录过期：本人再登录还在；换一个账号登录看不到，之后本人也没有了', async ({ page }) => {
  const state = await mockServer(page);
  state.onboarding = 'done';
  const login = async (name: string) => {
    await page.getByLabel('账号', { exact: true }).fill(name);
    await page.getByLabel('口令', { exact: true }).fill('sample-password');
    await page.getByRole('button', { name: '登录', exact: true }).click();
  };
  const open = () => page.getByRole('button', { name: '投诉与退出' }).click();
  await signIn(page);
  const panel = await halfWritten(page, '我看到了别人的聊天');
  const words = panel.getByRole('textbox', { name: '说明' });
  const expire = async () => {
    state.signedIn = false;
    await open();
    await expect(panel).toHaveCount(0);
  };
  await expire();
  await login('xiaoyu');
  await open();
  await expect(words).toHaveValue('我看到了别人的聊天');
  await page.keyboard.press('Escape');

  await expire();
  await login('laowang');
  await expect(page.getByRole('button', { name: '退出 laowang' })).toBeVisible();
  await open();
  await expect(words).toHaveValue('');
  await page.keyboard.press('Escape');
  await expire();
  await login('xiaoyu');
  await expect(page.getByRole('button', { name: '退出 xiaoyu' })).toBeVisible();
  await open();
  await expect(words).toHaveValue('');
  expect(state.unexpected).toEqual([]);
});

const unsureComplaint = '不确定提交成功没有。请先看「我提交过的」里有没有这一条，没有再提交一次。说明还在框里。';
test('505 · 提交投诉一直没有答复，也不报错：20 秒后窗口能用，字还在；名单读不到就直说，不拿旧的名单充数', async ({
  page
}) => {
  await page.clock.install({ time: '2027-01-01T00:00:00Z' });
  const state = await mockServer(page);
  state.onboarding = 'done';
  await signIn(page);
  await page.getByRole('button', { name: '投诉与退出' }).click();
  const panel = page.getByRole('dialog', { name: '投诉、申诉与退出' });
  const words = panel.getByRole('textbox', { name: '说明' });
  const filed = panel.getByRole('region', { name: '我提交过的' });
  const submit = panel.getByRole('button', { name: '提交', exact: true });
  await expect(filed).toContainText('还没有提交过。');
  let silent = true;
  const asked: string[] = [];
  await page.route('**/api/local/complaints', route => {
    if (!silent) return route.fallback();
    asked.push(route.request().method());
  });
  await words.fill('我看到了别人的聊天');
  await submit.click();
  await expect(panel.getByRole('button', { name: '正在提交…' })).toBeDisabled();
  await expect.poll(() => asked).toEqual(['POST']);
  await page.clock.fastForward(20_000);
  await expect(panel.getByRole('alert')).toHaveText(unsureComplaint);
  await expect(words).toHaveValue('我看到了别人的聊天');
  await expect(submit).toBeEnabled();
  await expect.poll(() => asked).toEqual(['POST', 'GET']);
  // What stood there before says nothing about this one.
  await expect(filed).not.toContainText('还没有提交过。');
  await page.clock.fastForward(20_000);
  await expect(filed).toContainText('现在读不到。请检查连接，再重新打开这个窗口。');

  silent = false;
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await page.getByRole('button', { name: '投诉与退出' }).click();
  await expect(filed).toContainText('还没有提交过。');
  await expect(words).toHaveValue('我看到了别人的聊天');
  await submit.click();
  await expect(panel).toContainText('40000000-0000-4000-8000-000000000001');
  await expect(words).toHaveValue('');
  expect(state.filed).toHaveLength(1);
  expect(state.unexpected).toEqual([]);
});

test('505 · 投诉其实收到了，只是答复丢了：说不确定，马上重新读名单，这一条就在里面', async ({ page }) => {
  const state = await mockServer(page);
  state.onboarding = 'done';
  state.lost = ['POST /complaints'];
  await signIn(page);
  await page.getByRole('button', { name: '投诉与退出' }).click();
  const panel = page.getByRole('dialog', { name: '投诉、申诉与退出' });
  await panel.getByRole('textbox', { name: '说明' }).fill('我看到了别人的聊天');
  await panel.getByRole('button', { name: '提交', exact: true }).click();
  await expect(panel.getByRole('alert')).toHaveText(unsureComplaint);
  await expect(panel.getByRole('region', { name: '我提交过的' })).toContainText('40000000-0000-4000-8000-000000000001');
  expect(state.filed).toHaveLength(1);
});

test('505 · 同一个人在别的标签页忘掉一件事：这里写到一半的投诉还在；在那边退出了就没有', async ({ page, context }) => {
  const state = await mockServer(page);
  Object.assign(state, { onboarding: 'done', memory: true, conversations: [{ ...conversation }] });
  await signIn(page);
  const open = () => page.getByRole('button', { name: '投诉与退出' }).click();
  const panel = await halfWritten(page, '我看到了别人的聊天');
  const words = panel.getByRole('textbox', { name: '说明' });
  const other = await context.newPage();
  const there = await mockServer(other);
  Object.assign(there, { signedIn: true, onboarding: 'done', memory: true, conversations: [{ ...conversation }] });
  await other.goto('/');
  const read = () => state.requests.filter(request => request === 'GET /api/local/conversations').length;
  const before = read();
  const memory = other.getByRole('region', { name: '记忆与数据', exact: true });
  await memory
    .getByRole('button', { name: /^(?:删除|忘)/ })
    .filter({ hasNotText: '全部' })
    .first()
    .click();
  const forgotten = other.waitForRequest(request => request.url().endsWith('/deletions'));
  await other.getByRole('button', { name: '确认删除' }).click();
  expect((await forgotten).postDataJSON().key).toBe('city');
  await expect.poll(read).toBeGreaterThan(before);
  await expect(page.getByRole('button', { name: '退出 xiaoyu' })).toBeVisible();
  await open();
  await expect(words).toHaveValue('我看到了别人的聊天');
  await page.keyboard.press('Escape');

  // Both windows share one login, so it is over here as well.
  state.signedIn = false;
  await other.getByRole('button', { name: /^退出 / }).click();
  await expect(page.locator('.login-panel')).toBeVisible();
  await signIn(page);
  await open();
  await expect(words).toHaveValue('');
});

test('013.6 · 停止回复后说明一直在，聊天、输入和其他入口照常，申诉直接选好类型；没停的账号看不到这一类', async ({
  page
}) => {
  const state = await mockServer(page);
  state.onboarding = 'done';
  state.stopped = 'minor';
  state.conversations.push({ id: '00000000-0000-4000-8000-000000000001', created_at: '2026-12-22T02:00:00Z' });
  await signIn(page);
  const notice = page.getByRole('status').filter({ hasText: '你说过自己未满 18 岁' });
  await expect(notice).toContainText('导出和删除也照常能用');
  await page.getByLabel('消息', { exact: true }).fill('还能聊吗');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(page.getByText('你说过自己未满 18 岁。', { exact: true })).toBeVisible();
  // The one-tap appeal belongs to safety notices. This one is decided by a person.
  await expect(page.locator('.reply-feedback')).toHaveCount(0);
  await notice.getByRole('button', { name: '弄错了，我要申诉' }).click();
  const panel = page.getByRole('dialog', { name: '投诉、申诉与退出' });
  await expect(panel.getByRole('combobox', { name: '涉及' })).toHaveValue('age');
  await panel.getByRole('textbox', { name: '说明' }).fill('说的是我弟弟');
  await panel.getByRole('button', { name: '提交', exact: true }).click();
  await expect(panel).toContainText('3 天内');
  expect(state.filed).toEqual([{ kind: 'appeal', category: 'age', text: '说的是我弟弟' }]);

  await page.unrouteAll();
  const other = await mockServer(page);
  other.onboarding = 'done';
  await signIn(page);
  await expect(page.locator('.stopped-notice')).toHaveCount(0);
  await page.getByRole('button', { name: '投诉与退出' }).click();
  await expect(panel.getByRole('combobox', { name: '涉及' })).toHaveValue('content');
  await expect(panel.locator('option[value="age"]')).toHaveCount(0);
});

test('002、611.4 · 求助提示里的电话点一下就能拨，重新打开也一样；普通回复里的号码还是文字', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const state = await mockServer(page);
  state.onboarding = 'done';
  state.conversations.push({ id: '00000000-0000-4000-8000-000000000001', created_at: '2026-12-22T02:00:00Z' });
  const help = '有眼前的危险时，请立即拨打 110 或 120，也可以拨打 12356（2026-12-24 核对过）。';
  const kinds = ['normal', 'crisis', 'safe', 'fault'] as const;
  kinds.forEach((kind, n) =>
    state.replies.push({
      reply_id: `10000000-0000-4000-8000-00000000000${n}`,
      client_message_id: `20000000-0000-4000-8000-00000000000${n}`,
      input: '你好',
      reply: help,
      kind
    } as (typeof state.replies)[number])
  );
  await signIn(page);
  for (const kind of kinds) {
    const reply = page.locator(`[data-reply-kind="${kind}"] .reply-row p`);
    await expect(reply).toHaveText(help);
    const numbers = reply.getByRole('link');
    await expect(numbers).toHaveText(kind === 'normal' ? [] : ['110', '120', '12356']);
    if (kind !== 'normal') await expect(numbers.last()).toHaveAttribute('href', 'tel:12356');
  }
  await clean(page, 'numbers to call');
});

for (const reason of ['suspended', 'paused'] as const)
  test(`510.5 · ${reason === 'paused' ? '服务暂停回复' : '账号停用'}时，页面写明还能做什么，历史、投诉和删除入口都在`, async ({
    page
  }) => {
    const state = await mockServer(page);
    state.onboarding = 'done';
    state.stopped = reason;
    state.conversations.push({ id: '00000000-0000-4000-8000-000000000001', created_at: '2026-12-22T02:00:00Z' });
    state.replies.push({
      reply_id: '10000000-0000-4000-8000-000000000009',
      client_message_id: '20000000-0000-4000-8000-000000000009',
      input: '停用前的话',
      reply: '停用前的回复',
      kind: 'normal'
    });
    await signIn(page);
    const notice = page.locator('.stopped-notice');
    await expect(notice).toContainText(reason === 'paused' ? '暂时停止回复' : '这个账号已停用');
    await expect(notice).toContainText(/导出、删除和(?:投诉|申诉)照常能用/);
    await expect(page.getByText('停用前的回复')).toBeVisible();
    await page.getByLabel('消息', { exact: true }).fill('在吗');
    await page.getByRole('button', { name: '发送', exact: true }).click();
    await expect(page.getByRole('log').getByText('现在不回复。')).toBeVisible();
    const appeal = notice.getByRole('button', { name: '弄错了，我要申诉' });
    await expect(appeal).toHaveCount(reason === 'paused' ? 0 : 1);
    await (reason === 'paused' ? page.getByRole('button', { name: '投诉与退出' }) : appeal).click();
    const panel = page.getByRole('dialog', { name: '投诉、申诉与退出' });
    await expect(panel.getByRole('combobox', { name: '涉及' })).toHaveValue(
      reason === 'paused' ? 'content' : 'account'
    );
    await expect(panel.locator('option[value="age"]')).toHaveCount(0);
    await expect(panel.getByRole('button', { name: '删除我的数据' })).toBeVisible();
  });

for (const language of ['zh-CN', 'en'] as const) {
  const zh = language === 'zh-CN';
  const text = (chinese: string, english: string) => (zh ? chinese : english);

  test.describe(language, () => {
    test.use({ locale: zh ? 'zh-CN' : 'en-US' });

    // What D-31 wants people told before they join. Accounts from before this line see it when they agree again.
    test('404.5、503 · 注册时和再次同意说明时，都看得到 Momo 不能代替治疗、正在经历危机的先不参加', async ({
      page
    }) => {
      const line = text(
        'Momo 不能代替心理咨询或治疗。正在经历危机的话，请先不要参加。',
        'Momo is not a substitute for counseling or treatment. If you are going through a crisis, please don’t join for now.'
      );
      const state = await mockServer(page);
      Object.assign(state, { signupOpen: true, agreed: false, onboarding: 'done' });
      await page.goto('/');
      await page.getByRole('button', { name: text('有邀请码，注册新账号', 'I have an invitation code') }).click();
      await expect(page.locator('.signup-form').getByText(line)).toBeVisible();
      await page.getByRole('button', { name: text('已有账号，去登录', 'I already have an account') }).click();
      await page.getByLabel(text('账号', 'Account'), { exact: true }).fill('xiaoyu');
      await page.getByLabel(text('口令', 'Password'), { exact: true }).fill('sample-password');
      await page.getByRole('button', { name: text('登录', 'Log in'), exact: true }).click();
      const ask = page.locator('.access-panel');
      await expect(ask.getByText(line)).toBeVisible();
      // Nothing they write is answered before they agree, so it says where to turn.
      await expect(ask).toContainText(
        text(
          '如果你正遇到难处，请告诉你信任的人。有眼前的危险时，请立即联系当地紧急服务。',
          'please tell someone you trust. In immediate danger, contact local emergency services now.'
        )
      );
      await ask.getByRole('checkbox').check();
      await ask.getByRole('button', { name: text('同意并继续聊天', 'Agree and continue') }).click();
      await expect(ask).toHaveCount(0);
      expect(state.unexpected).toEqual([]);
    });

    test('AC4 AC5 · from login to deletion, the wording fits a server and there is no voice control', async ({
      page
    }) => {
      const state = await mockServer(page);
      await page.goto('/');
      const form = page.locator('.login-panel');
      await expect(form).toContainText(text('Momo 的服务器', 'Momo’s server'));
      await expect(form).toContainText(text('外部模型服务', 'external model service'));
      // Only login: no registration form, no toggle, no test account and no model picker.
      await expect(form.getByRole('button')).toHaveText([
        text('登录', 'Log in'),
        text('忘了口令？', 'Forgot your password?')
      ]);
      await expect(form.getByRole('link')).toHaveCount(0);
      await expect(form.locator('.model-picker')).toHaveCount(0);
      await form.getByRole('button', { name: text('忘了口令？', 'Forgot your password?') }).click();
      const forgotten = page.getByRole('dialog', { name: text('忘了口令怎么办', 'If you forgot your password') });
      await expect(forgotten).toContainText(text('联系邀请你的人', 'contact the person who invited you'));
      await clean(page, 'login');
      await page.keyboard.press('Escape');
      await expect(forgotten).toHaveCount(0);
      await form.getByLabel(text('账号', 'Account'), { exact: true }).fill('xiaoyu');
      await form.getByLabel(text('口令', 'Password'), { exact: true }).fill('sample-password');
      await form.getByRole('button', { name: text('登录', 'Log in'), exact: true }).click();

      // First-run explanation.
      await expect(page.locator('.onboarding')).toContainText(text('Momo 服务器的数据库', 'database on Momo’s server'));
      expect(state.logins).toMatchObject([{ user: 'xiaoyu', register: false }]);
      await noVoice(page);
      await clean(page, 'onboarding');

      // An empty conversation.
      await page.getByRole('button', { name: text('跳过，直接聊天', 'Skip and start chatting') }).click();
      await page.waitForURL(/\/c\/.+/);
      const box = page.getByLabel(text('消息', 'Message'), { exact: true });
      const send = page.getByRole('button', { name: text('发送', 'Send'), exact: true });
      await expect(page.getByRole('log')).toContainText(text('今天想聊点什么', 'What would you like to talk about'));
      await expect(page.locator('.model-picker, .sidebar-annotation')).toHaveCount(0);
      await noVoice(page);
      await clean(page, 'empty conversation');

      // Typing and sending, with no model status to wait for.
      await box.fill('今天路过一片银杏林。');
      await expect(send).toBeEnabled();
      await send.click();
      await expect(page.locator('[data-reply-kind="normal"]')).toContainText('我在听。');
      await expect(box).toHaveValue('');
      expect(Object.keys(state.turns[0]!).sort()).toEqual(['client_message_id', 'input']);
      await clean(page, 'reply');

      // Agent settings.
      await page.getByRole('button', { name: text('智能体设置', 'Agent settings'), exact: true }).click();
      const agent = page.getByRole('dialog', { name: text('智能体设置', 'Agent settings') });
      await expect(agent).toBeVisible();
      await noVoice(page);
      await clean(page, 'agent settings');
      await agent.getByRole('button', { name: text('关闭设置', 'Close settings') }).click();

      // Memory panel, with a recorded fact and a deletion preview.
      state.memory = true;
      const memory = page.getByRole('region', { name: text('记忆与数据', 'Memory & data'), exact: true });
      await memory.getByRole('button', { name: text('刷新记忆', 'Refresh memory') }).click();
      await expect(memory).toContainText('杭州');
      await clean(page, 'memory');

      // Complaints.
      await page.getByRole('button', { name: text('投诉与退出', 'Complaints & exit') }).click();
      const complaints = page.getByRole('dialog', { name: text('投诉、申诉与退出', 'Complaints, appeals and exit') });
      await expect(complaints).toContainText(text('处理完会在这里答复你', 'answer you here'));
      await clean(page, 'complaints');
      await complaints
        .getByRole('button', { name: text('关闭', 'Close'), exact: true })
        .last()
        .click();

      // Password.
      await page.getByRole('button', { name: text('修改口令', 'Change password'), exact: true }).click();
      const password = page.getByRole('dialog', { name: text('修改口令', 'Change password') });
      await expect(password).toBeVisible();
      await clean(page, 'password');
      await password
        .getByRole('button', { name: text('取消', 'Cancel') })
        .last()
        .click();

      // Phrase guide, every section opened.
      await page.getByRole('button', { name: text('说法指南', 'Phrase guide'), exact: true }).click();
      const guide = page.getByRole('region', { name: text('说法指南', 'Phrase guide') });
      await expect(guide).toContainText(text('身边的人', 'People'));
      await clean(page, 'phrase guide');
      for (const need of ['personal', 'intentModel'])
        await expect(guide.locator(`[data-need="${need}"]`)).toHaveCount(0);
      await guide.getByRole('button', { name: text('关闭说法指南', 'Close phrase guide') }).click();

      // Removing a conversation says that what was remembered from it goes too.
      await page.getByRole('button', { name: text('移除本会话', 'Remove conversation'), exact: true }).click();
      const removal = page.getByRole('alertdialog');
      await expect(removal).toContainText(
        text('开始的会话、里面的消息，还有从里面记下的事？', 'anything remembered from them?')
      );
      await clean(page, 'removing a conversation');
      await removal.getByRole('button', { name: text('取消', 'Cancel'), exact: true }).click();
      await expect(removal).toHaveCount(0);

      // Deleting everything says what an outside service keeps.
      state.retained = ['aliyun'];
      await memory.getByRole('button', { name: text('删除全部数据', 'Delete all data') }).click();
      await clean(page, 'deletion preview');
      await memory.getByRole('button', { name: text('确认删除', 'Confirm deletion') }).click();
      const progress = toast(page);
      await expect(progress).toContainText(text('Momo 里存的数据已删除', 'The data Momo stored has been deleted'));
      await expect(progress).toContainText(text('阿里云百炼', 'Alibaba Cloud Model Studio'));
      await expect(progress).toContainText(text('对方仍保留', 'Still kept there'));
      await expect(progress).not.toContainText(text('删除已完成', 'Deletion complete'));
      await clean(page, 'deletion progress');

      expect(state.requests.filter(request => /\/model|\/api\/(chat|probe)/.test(request))).toEqual([]);
      expect(state.unexpected).toEqual([]);
    });
  });
}

test('AC5 · voice controls follow what the server reports, without a reload; voiceprint never appears', async ({
  page
}) => {
  const state = await mockServer(page);
  Object.assign(state, { signedIn: true, onboarding: 'done' });
  state.conversations.push({ id: '00000000-0000-4000-8000-000000000001', created_at: '2026-12-22T02:00:00Z' });
  await page.goto('/');
  const box = page.getByLabel('消息', { exact: true });
  await box.fill('打字照常');
  await expect(page.getByRole('button', { name: '发送', exact: true })).toBeEnabled();
  await noVoice(page);
  await page.getByRole('button', { name: '智能体设置', exact: true }).click();
  const agent = page.getByRole('dialog', { name: '智能体设置' });
  await expect(agent).toBeVisible();
  await noVoice(page);

  state.available = { greeting: false, speech: true, input: true, speaker: 'campplus' };
  await expect(agent.getByRole('checkbox', { name: '自动朗读新回复' })).toBeVisible();
  await expect(agent.getByRole('combobox', { name: '朗读音色' })).toBeVisible();
  await clean(page, 'agent settings with voice');
  await agent.getByRole('button', { name: '关闭设置' }).click();
  for (const name of ['录音', '连续对话']) await expect(page.getByRole('button', { name, exact: true })).toBeEnabled();
  await expect(page.getByText('只听我的声音')).toHaveCount(0);
  await expect(page.locator('.speaker-panel, .channel-panel')).toHaveCount(0);
  await clean(page, 'voice');

  state.available = { greeting: false, speech: false, input: false };
  await expect(page.getByRole('button', { name: '录音', exact: true })).toHaveCount(0);
  await noVoice(page);
  await expect(box).toHaveValue('打字照常');
  expect(state.unexpected).toEqual([]);
});

test('AC5 · a refused send keeps the text and does not ask the user to check a model', async ({ page }) => {
  await page.clock.install({ time: '2026-12-22T02:00:00Z' });
  const state = await mockServer(page);
  Object.assign(state, { signedIn: true, onboarding: 'done' });
  state.conversations.push({ id: '00000000-0000-4000-8000-000000000001', created_at: '2026-12-22T02:00:00Z' });
  await page.route('**/api/local/conversations/*/turns', route =>
    route.request().method() === 'POST' ? route.fulfill({ status: 409, json: {} }) : route.fallback()
  );
  await page.goto('/');
  const box = page.getByLabel('消息', { exact: true });
  await box.fill('今天路过一片银杏林。');
  const send = page.getByRole('button', { name: '发送', exact: true });
  await send.click();
  // An earlier try may still be checked. Only a refusal that lasts means that it was not sent (001.14).
  await expect(alert(page)).toHaveText('不确定刚才那条发出去没有。可以再点一次发送，不会发成两条。');
  await expect(box).toHaveValue('今天路过一片银杏林。');
  await expect(send).toBeEnabled();
  await page.clock.fastForward(21_000);
  await send.click();
  await expect(alert(page)).toHaveText('消息没发出去，请再发一次。');
  await expect(box).toHaveValue('今天路过一片银杏林。');
});

test('AC4 · the screens fit a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const state = await mockServer(page);
  await page.goto('/nowhere');
  await expect(page.getByRole('link', { name: '回到首页' })).toBeVisible();
  Object.assign(state, { signedIn: true, onboarding: 'done' });
  state.conversations.push({ id: '00000000-0000-4000-8000-000000000001', created_at: '2026-12-22T02:00:00Z' });
  await page.goto('/');
  // Without the labelling link the menu button stays at the right edge.
  const toggle = await page.getByRole('button', { name: '会话与设置' }).boundingBox();
  expect(toggle!.x + toggle!.width).toBeGreaterThan(300);
  expect(await page.locator('html').evaluate(element => element.scrollWidth)).toBe(360);

  // Everything the wide layout keeps in the sidebar is in the menu, closed until it is asked for.
  const start = page.getByRole('button', { name: '新建会话' });
  const language = page.getByLabel('界面语言');
  await expect(start).toBeHidden();
  await expect(language).toBeHidden();
  await page.getByRole('button', { name: '会话与设置' }).click();
  await expect(start).toContainText('新建会话');
  for (const control of [start, language, page.getByRole('button', { name: /^退出 / })]) {
    await control.scrollIntoViewIfNeeded();
    await expect(control).toBeInViewport();
  }
  expect(await page.locator('html').evaluate(element => element.scrollWidth)).toBe(360);
  await language.selectOption('en');
  await expect(page.getByRole('button', { name: 'New conversation' })).toBeVisible();
  await page.getByRole('button', { name: 'New conversation' }).click();
  await expect(page).toHaveURL(/\/c\/.+/);
  await expect(page.getByRole('button', { name: 'New conversation' })).toBeHidden();
  expect(state.conversations).toHaveLength(2);
});

test('607 · 在手机上点进输入框，页面不会被放大', async ({ browser }) => {
  // Safari zooms into a field with text under 16px. Playwright's own engine does not, so this checks the sizes.
  const context = await browser.newContext({ ...devices['iPhone 15'], locale: 'zh-CN' });
  const page = await context.newPage();
  const state = await mockServer(page);
  const small = async () =>
    page.evaluate(() =>
      [...document.querySelectorAll('input, select, textarea')]
        .filter(field => !(field instanceof HTMLInputElement && /checkbox|radio|range/.test(field.type)))
        .filter(field => parseFloat(getComputedStyle(field).fontSize) < 16)
        .map(field => field.outerHTML.slice(0, 80))
    );
  await page.goto('/');
  await expect(page.getByLabel('口令')).toBeVisible();
  expect(await small()).toEqual([]);
  Object.assign(state, { signedIn: true, onboarding: 'done' });
  await page.goto('/');
  await page.getByRole('button', { name: '会话与设置' }).click();
  await expect(page.getByLabel('界面语言')).toBeVisible();
  expect(await small()).toEqual([]);
  await page.getByRole('button', { name: '新建会话' }).click();
  await expect(page.locator('.composer textarea')).toBeVisible();
  expect(await small()).toEqual([]);
  await context.close();
});

test('AC5 · a send that may have been lost says what to do, without message numbers', async ({ page }) => {
  const state = await mockServer(page);
  Object.assign(state, { signedIn: true, onboarding: 'done' });
  state.conversations.push({ id: '00000000-0000-4000-8000-000000000001', created_at: '2026-12-22T02:00:00Z' });
  await page.route('**/api/local/conversations/*/turns', route =>
    route.request().method() === 'POST' ? route.abort('connectionreset') : route.fallback()
  );
  await page.goto('/');
  const box = page.getByLabel('消息', { exact: true });
  await box.fill('今天路过一片银杏林。');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(alert(page)).toHaveText('不确定刚才那条发出去没有。可以再点一次发送，不会发成两条。');
  await expect(box).toHaveValue('今天路过一片银杏林。');
});

test('001.14 · 网络什么都不放行也不报错：20 秒后输入框放开，字还在；网络好了再发，沿用原来的编号，只有一条', async ({
  page
}) => {
  await page.clock.install({ time: '2027-01-01T00:00:00Z' });
  const state = await mockServer(page);
  Object.assign(state, { signedIn: true, onboarding: 'done', conversations: [{ ...conversation }] });
  let through = true;
  const stuck: string[] = [];
  await page.route('**/api/local/conversations/*/turns*', route => {
    if (through) return route.fallback();
    if (route.request().method() === 'POST') stuck.push(route.request().postDataJSON().client_message_id);
  });
  await page.goto('/');
  const box = page.getByLabel('消息', { exact: true });
  const send = page.getByRole('button', { name: '发送', exact: true });
  await expect(page.getByText('今天想聊点什么？')).toBeVisible();
  through = false;
  await box.fill('今天路过一片银杏林。');
  await send.click();
  await expect(page.getByText('正在发送…')).toBeVisible();
  await expect.poll(() => stuck.length).toBe(1);
  await page.clock.fastForward(20_000);
  await expect(alert(page)).toHaveText('不确定刚才那条发出去没有。可以再点一次发送，不会发成两条。');
  await expect(box).toHaveValue('今天路过一片银杏林。');
  await expect(box).toBeEditable();
  through = true;
  await send.click();
  await expect(box).toHaveValue('');
  // Reading the conversation was stuck as well.
  await page.clock.fastForward(30_000);
  await expect(page.getByText('我在听。')).toHaveCount(1, soon);
  await expect(alert(page)).toHaveCount(0);
  expect(state.turns.map(turn => turn.client_message_id)).toEqual(stuck);
});

test('001.14 · 回复已经在对话里，发送却一直没有答复：输入框马上清空并放开，后来写的字不会被清掉', async ({ page }) => {
  const state = await mockServer(page);
  const answer = Promise.withResolvers<void>();
  Object.assign(state, {
    signedIn: true,
    onboarding: 'done',
    conversations: [{ ...conversation }],
    held: answer.promise
  });
  await page.goto('/');
  const box = page.getByLabel('消息', { exact: true });
  const ended = page.waitForEvent('requestfailed', request => request.method() === 'POST');
  await box.fill('今天路过一片银杏林。');
  await box.press('Enter');
  await expect(page.getByText('我在听。')).toBeVisible(soon);
  await ended;
  await expect(box).toHaveValue('');
  await expect(box).toBeEditable();
  await expect(alert(page)).toHaveCount(0);
  await box.fill('还有一件事');
  answer.resolve();
  const read = page.waitForResponse(response => /\/turns\?/.test(response.url()));
  await page.evaluate(() => void window.dispatchEvent(new Event('focus')));
  await read;
  await expect(box).toHaveValue('还有一件事');
  await box.press('Enter');
  await expect(page.getByText('我在听。')).toHaveCount(2, soon);
  await expect(box).toHaveValue('');
  expect(new Set(state.turns.map(turn => turn.client_message_id)).size).toBe(2);
});

test('001.14 · 第一次断了，服务器还在检查，马上又连点几次：一直说不确定，编号不换；检查完对话里只有一条', async ({
  page
}) => {
  const state = await mockServer(page);
  Object.assign(state, { signedIn: true, onboarding: 'done', conversations: [{ ...conversation }] });
  const tried: string[] = [];
  let finish = () => {};
  await page.route('**/api/local/conversations/*/turns', route => {
    if (route.request().method() !== 'POST') return route.fallback();
    const body = route.request().postDataJSON();
    tried.push(body.client_message_id);
    // As the server does: the number that is being checked is refused, and any other one is a message of its own.
    if (body.client_message_id !== tried[0]) return route.fallback();
    if (tried.length > 1) return route.fulfill({ status: 409, json: { error: 'unavailable' } });
    finish = () => {
      state.replies.push({
        reply_id: '10000000-0000-4000-8000-000000000001',
        client_message_id: body.client_message_id,
        input: body.input,
        reply: '我在听。',
        kind: 'normal'
      } as (typeof state.replies)[number]);
    };
    return route.abort('connectionreset');
  });
  await page.goto('/');
  const box = page.getByLabel('消息', { exact: true });
  const send = page.getByRole('button', { name: '发送', exact: true });
  await box.fill('我不想一个人过年');
  for (let times = 1; times <= 4; times++) {
    await send.click();
    await expect.poll(() => tried.length).toBe(times);
    await expect(alert(page)).toHaveText('不确定刚才那条发出去没有。可以再点一次发送，不会发成两条。');
    await expect(box).toHaveValue('我不想一个人过年');
  }
  expect(new Set(tried).size).toBe(1);
  finish();
  await expect(page.getByText('我在听。')).toHaveCount(1, soon);
  await expect(box).toHaveValue('');
  await expect(alert(page)).toHaveCount(0);
  expect(state.turns).toEqual([]);
});

test('001.14 · 同一个编号被拒绝超过 20 秒，检查早该完了：这时才说没发出去，换新编号；中间丢过答复就重新算', async ({
  page
}) => {
  await page.clock.install({ time: '2027-01-01T00:00:00Z' });
  const state = await mockServer(page);
  Object.assign(state, { signedIn: true, onboarding: 'done', conversations: [{ ...conversation }] });
  const tried: string[] = [];
  let lost = false;
  await page.route('**/api/local/conversations/*/turns', route => {
    if (route.request().method() !== 'POST') return route.fallback();
    tried.push(route.request().postDataJSON().client_message_id);
    return lost ? route.abort('connectionreset') : route.fulfill({ status: 409, json: { error: 'unavailable' } });
  });
  await page.goto('/');
  const box = page.getByLabel('消息', { exact: true });
  const send = page.getByRole('button', { name: '发送', exact: true });
  const press = async () => {
    const before = tried.length;
    await send.click();
    await expect.poll(() => tried.length).toBe(before + 1);
    await expect(send).toBeEnabled();
  };
  const unsure = '不确定刚才那条发出去没有。可以再点一次发送，不会发成两条。';
  await box.fill('今天路过一片银杏林。');
  await press();
  await page.clock.fastForward(15_000);
  await press();
  await expect(alert(page)).toHaveText(unsure);
  // This one may be what the server checks from now on.
  lost = true;
  await press();
  lost = false;
  await page.clock.fastForward(10_000);
  await press();
  await expect(alert(page)).toHaveText(unsure);
  await page.clock.fastForward(21_000);
  expect(new Set(tried).size).toBe(1);
  await press();
  await expect(alert(page)).toHaveText('消息没发出去，请再发一次。');
  await expect(box).toHaveValue('今天路过一片银杏林。');
  await press();
  expect(new Set(tried).size).toBe(2);
  expect(tried.at(-1)).not.toBe(tried[0]);
});

test('001.14 · 正在发送时网络断了一下又回来：照常等答复，不打断，也不说不确定', async ({ page }) => {
  const state = await mockServer(page);
  Object.assign(state, { signedIn: true, onboarding: 'done', conversations: [{ ...conversation }] });
  const checked = Promise.withResolvers<void>();
  await page.route('**/api/local/conversations/*/turns', async route => {
    if (route.request().method() === 'POST') await checked.promise;
    return route.fallback();
  });
  await page.goto('/');
  const box = page.getByLabel('消息', { exact: true });
  await expect(page.getByText('今天想聊点什么？')).toBeVisible();
  const broken: string[] = [];
  page.on('requestfailed', request => broken.push(`${request.method()} ${new URL(request.url()).pathname}`));
  const sent = page.waitForRequest(request => request.method() === 'POST');
  await box.fill('今天路过一片银杏林。');
  await box.press('Enter');
  await sent;
  await page.evaluate(() => void window.dispatchEvent(new Event('online')));
  // Nothing may happen, so there is nothing to wait for but the next turn of the page.
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 200)));
  await expect(page.getByText('正在发送…')).toBeVisible();
  expect(broken).toEqual([]);
  checked.resolve();
  await expect(page.getByText('我在听。')).toHaveCount(1, soon);
  await expect(box).toHaveValue('');
  await expect(alert(page)).toHaveCount(0);
  expect(state.turns).toHaveLength(1);
});

test('001.9 · 更早的消息一直读不到，也不报错：20 秒后说明没读到，可以再点', async ({ page }) => {
  await page.clock.install({ time: '2027-01-01T00:00:00Z' });
  const state = await mockServer(page);
  Object.assign(state, { signedIn: true, onboarding: 'done', conversations: [{ ...conversation }] });
  state.replies = Array.from({ length: 103 }, (_, i) => ({
    reply_id: `10000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    client_message_id: `20000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    input: `第 ${i + 1} 句`,
    reply: `回 ${i + 1}`,
    kind: 'normal'
  })) as typeof state.replies;
  let asked = 0;
  await page.route(
    url => url.searchParams.get('before') === '4',
    route => (++asked === 1 ? undefined : route.fallback())
  );
  await page.goto('/');
  const earlier = page.getByRole('button', { name: '显示更早的消息' });
  await earlier.click();
  await expect.poll(() => asked).toBe(1);
  await page.clock.fastForward(20_000);
  await expect(toast(page)).toContainText('没有读到更早的消息，请再试一次。');
  await earlier.click();
  await expect(page.getByText('第 1 句', { exact: true })).toHaveCount(1);
  expect(asked).toBe(2);
});

// What the page asks for first, and a server that gives no clear answer to it until `down` is over.
async function outage(page: Page, path: string, down: 'restarting' | 'offline') {
  const state = { down: true, asked: 0 };
  await page.route(`**/api/local${path}`, route => {
    if (route.request().method() !== 'GET') return route.fallback();
    state.asked++;
    if (!state.down) return route.fallback();
    return down === 'offline'
      ? route.abort('internetdisconnected')
      : route.fulfill({ status: 503, json: { error: 'unavailable' } });
  });
  return state;
}
// The server is back. Without this the page might only ask again after several seconds.
async function up(page: Page, server: { down: boolean }) {
  server.down = false;
  await page.clock.fastForward(30_000);
}
const soon = { timeout: 15_000 };
// Time stands still from here on, so whatever the page does next is no timer's doing.
async function stopTime(page: Page) {
  await page.clock.pauseAt('2027-01-01T01:00:00Z');
  await page.waitForLoadState('networkidle');
}
const recovery = {
  'zh-CN': {
    unreachable: '暂时连不上 Momo，正在重试…',
    message: '消息',
    signup: '有邀请码，注册新账号',
    create: '新建会话',
    failed: '没能确认新会话建好没有。请检查连接，没看到新会话再试一次。',
    limited: '尝试次数过多，请稍后再试。',
    expired: /登录已过期或已在别处结束/,
    fresh: '请先设一个新口令'
  },
  en: {
    unreachable: 'Can’t reach Momo right now. Retrying…',
    message: 'Message',
    signup: 'I have an invitation code',
    create: 'New conversation',
    failed: 'Could not confirm the new conversation. Check the connection, and try again if you don’t see it.',
    limited: 'Too many attempts. Try again later.',
    expired: /Your login has expired or ended elsewhere/,
    fresh: 'Choose a new password first'
  }
} as const;
const conversation = { id: '00000000-0000-4000-8000-000000000001', created_at: '2026-12-22T02:00:00Z' };

for (const language of ['zh-CN', 'en'] as const)
  test.describe(language, () => {
    test.use({ locale: language === 'en' ? 'en-US' : 'zh-CN' });
    const t = recovery[language];
    const box = (page: Page) => page.getByLabel(t.message, { exact: true });

    for (const why of ['restarting', 'offline'] as const) {
      const when = why === 'offline' ? '没有网络' : '服务器重启';
      test(`001.11 · ${when}时打开页面：写明连不上，恢复后直接进到对话，中间不出现登录框`, async ({
        page,
        context
      }) => {
        // A form that is there for a moment only would be missed from outside.
        await page.addInitScript(() => {
          new MutationObserver(() => {
            if (document.querySelector('.login-panel')) Object.assign(window, { asked: true });
          }).observe(document, { childList: true, subtree: true });
        });
        await page.clock.install({ time: '2027-01-01T00:00:00Z' });
        Object.assign(await mockServer(page), {
          signedIn: true,
          onboarding: 'done',
          conversations: [{ ...conversation }]
        });
        const server = await outage(page, '/conversations', why);
        await page.goto('/');
        await expect(status(page)).toHaveText(t.unreachable);
        await clean(page, 'unreachable');
        if (why === 'offline') {
          await context.setOffline(true);
          await stopTime(page);
          const { asked } = server;
          server.down = false;
          await context.setOffline(false);
          await expect(box(page)).toBeVisible();
          expect(server.asked).toBe(asked + 1);
        } else {
          await expect.poll(() => server.asked).toBeGreaterThan(1);
          await up(page, server);
          await expect(box(page)).toBeVisible(soon);
        }
        await expect(page.getByText(t.unreachable)).toHaveCount(0);
        expect(await page.evaluate(() => 'asked' in window)).toBe(false);
      });

      test(`001.11 · ${when}时问不到能不能注册：一直再问，恢复后出现注册按钮`, async ({ page, context }) => {
        await page.clock.install({ time: '2027-01-01T00:00:00Z' });
        const state = await mockServer(page);
        state.signupOpen = true;
        const server = await outage(page, '/register', why);
        await page.goto('/');
        // A clear no to the login brings the form at once, and is not asked again.
        await expect(page.locator('.login-panel')).toBeVisible();
        await expect(page.getByText(t.unreachable)).toHaveCount(0);
        const signup = page.getByRole('button', { name: t.signup });
        await expect.poll(() => server.asked).toBeGreaterThan(why === 'offline' ? 0 : 1);
        await expect(signup).toHaveCount(0);
        if (why === 'offline') {
          await context.setOffline(true);
          await stopTime(page);
          server.down = false;
          await context.setOffline(false);
        } else await up(page, server);
        await expect(signup).toBeVisible(soon);
        expect(state.requests.filter(request => request === 'GET /api/local/conversations')).toHaveLength(1);
      });
    }

    test('001.12 · 新建会话失败：断网、服务器忙和次数过多各说各的，只有登录失效才回到登录页', async ({ page }) => {
      const state = await mockServer(page);
      Object.assign(state, { signedIn: true, onboarding: 'done', conversations: [{ ...conversation }] });
      let answer: 'offline' | { status: number; error: string } | undefined;
      await page.route('**/api/local/conversations', route => {
        if (route.request().method() !== 'POST' || !answer) return route.fallback();
        if (answer === 'offline') return route.abort('internetdisconnected');
        return route.fulfill({ status: answer.status, json: { error: answer.error } });
      });
      await page.goto('/');
      await box(page).fill('还没说完');
      const create = page.getByRole('button', { name: t.create });
      for (const [next, told] of [
        ['offline', t.failed],
        [{ status: 503, error: 'unavailable' }, t.failed],
        [{ status: 429, error: 'unavailable' }, t.limited]
      ] as const) {
        answer = next;
        await create.click();
        await expect(toast(page)).toHaveText(told);
        await expect(page.locator('.login-panel')).toHaveCount(0);
        await toast(page).getByRole('button').click();
        await expect(toast(page)).toHaveCount(0);
      }
      answer = { status: 401, error: 'unavailable' };
      state.signedIn = false;
      await create.click();
      await expect(status(page).filter({ hasText: t.expired })).toBeVisible();
      await expect(toast(page)).toHaveCount(0);
      // The same person goes on where they were.
      answer = undefined;
      await page.locator('input[name="user"]').fill('xiaoyu');
      await page.locator('input[name="password"]').fill('sample-password');
      await page.locator('.login-panel .btn.primary').click();
      await expect(box(page)).toHaveValue('还没说完');
      await create.click();
      await expect(page).toHaveURL(/\/c\/.+2$/);
      expect(state.unexpected).toEqual([]);
    });

    test('001.12 · 新建会话时发现要先换掉临时口令：直接去设新口令，不说是连接的问题', async ({ page }) => {
      const state = await mockServer(page);
      Object.assign(state, { signedIn: true, onboarding: 'done', conversations: [{ ...conversation }] });
      await page.goto('/');
      await expect(box(page)).toBeVisible();
      state.temporary = true;
      await page.getByRole('button', { name: t.create }).click();
      await expect(page.getByRole('heading', { name: t.fresh })).toBeVisible();
      await expect(toast(page)).toHaveCount(0);
    });
  });

test('001.11 · 登录失效后服务器正好在重启：等的时候不丢没发出去的字', async ({ page }) => {
  const state = await mockServer(page);
  Object.assign(state, { signedIn: true, onboarding: 'done', conversations: [{ ...conversation }] });
  await page.goto('/');
  const box = page.getByLabel('消息', { exact: true });
  await box.fill('今天路过一片银杏林。');
  const server = await outage(page, '/conversations', 'restarting');
  state.signedIn = false;
  // Whatever the page reads next finds out.
  await page.evaluate(() => void window.dispatchEvent(new Event('focus')));
  await expect(page.getByText('暂时连不上 Momo，正在重试…')).toBeVisible();
  server.down = false;
  await expect(status(page).filter({ hasText: '登录已过期或已在别处结束' })).toBeVisible(soon);
  await page.locator('input[name="user"]').fill('xiaoyu');
  await page.locator('input[name="password"]').fill('sample-password');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(box).toHaveValue('今天路过一片银杏林。');
});

test('001.11 · 连不上的那会儿登录失效了，再读账号时才发现：写明已过期，没发出去的字还在', async ({ page }) => {
  const state = await mockServer(page);
  Object.assign(state, { signedIn: true, onboarding: 'done', conversations: [{ ...conversation }] });
  await page.goto('/');
  const box = page.getByLabel('消息', { exact: true });
  await box.fill('今天路过一片银杏林。');
  // Nothing else finds out before.
  let refusal: number | undefined = 503;
  let asked = 0;
  await page.route('**/api/local/conversations', route => {
    if (route.request().method() !== 'GET' || !refusal) return route.fallback();
    asked++;
    return route.fulfill({ status: refusal, json: { error: 'unavailable' } });
  });
  // Opening these reads the account again.
  await page.getByRole('button', { name: '智能体设置' }).click();
  await expect.poll(() => asked).toBeGreaterThan(0);
  refusal = 401;
  await expect(status(page).filter({ hasText: '登录已过期或已在别处结束' })).toBeVisible(soon);
  refusal = undefined;
  await page.locator('input[name="user"]').fill('xiaoyu');
  await page.locator('input[name="password"]').fill('sample-password');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(box).toHaveValue('今天路过一片银杏林。');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

for (const signedIn of [true, false])
  test(`001.11 · 旧一点的浏览器没有 AbortSignal.any：${signedIn ? '直接进到对话' : '看得到注册入口，也能登录'}，能打字聊天`, async ({
    page
  }) => {
    await page.addInitScript(() => void Reflect.deleteProperty(AbortSignal, 'any'));
    const state = await mockServer(page);
    Object.assign(state, {
      signedIn,
      signupOpen: true,
      onboarding: 'done',
      conversations: [{ ...conversation }]
    });
    await page.goto('/');
    if (!signedIn) {
      await expect(page.getByRole('button', { name: '有邀请码，注册新账号' })).toBeVisible();
      await signIn(page);
    }
    await page.getByLabel('消息', { exact: true }).fill('你好');
    await page.keyboard.press('Enter');
    await expect(page.getByText('我在听。')).toBeVisible();
  });

test('001.11, 503.7 · 重启时打开的页面：恢复后马上写明工作人员能看到聊天', async ({ page }) => {
  const state = await mockServer(page);
  Object.assign(state, {
    signedIn: true,
    staff: true,
    onboarding: 'done',
    conversations: [{ ...conversation }]
  });
  let down = true;
  await page.route('**/api/local/**', route =>
    down ? route.fulfill({ status: 503, json: { error: 'unavailable' } }) : route.fallback()
  );
  await page.goto('/');
  await expect(status(page)).toHaveText('暂时连不上 Momo，正在重试…');
  down = false;
  await expect(page.getByLabel('消息', { exact: true })).toBeVisible(soon);
  await expect(page.getByText('调试期间工作人员可以看到聊天内容')).toBeVisible(soon);
});

test('001.12 · 会话其实建好了，只是答复丢了：不说没建好，它自己出现在列表里，不用再建一个', async ({ page }) => {
  const state = await mockServer(page);
  Object.assign(state, { signedIn: true, onboarding: 'done', conversations: [{ ...conversation }] });
  await page.goto(`/c/${conversation.id}`);
  const list = page.locator('.chat-menu nav button');
  await expect(list).toHaveCount(1);
  state.lost = ['POST /conversations'];
  await page.getByRole('button', { name: '新建会话' }).click();
  await expect(toast(page)).toHaveText(recovery['zh-CN'].failed);
  await expect(list).toHaveCount(2, soon);
  expect(state.conversations).toHaveLength(2);
});

const minimax = { speechReceiver: 'https://api.minimax.cn/v1', speechService: 'minimax' } as const;
const aliyun = 'https://space.cn-beijing.maas.aliyuncs.com/api/v1';
const offered = (): Voices => ({
  selected: 'minimax/warm',
  groups: [
    {
      service: 'minimax',
      receiver: minimax.speechReceiver,
      voices: [
        {
          id: 'minimax/warm',
          name: '温暖闺蜜',
          description: '一位温暖清脆的青年女性闺蜜声音。',
          language: 'zh',
          speaker: 'woman'
        },
        {
          id: 'minimax/gentle',
          name: '温润男声',
          description: '一位温润磁性的青年男性声音。',
          language: 'zh',
          speaker: 'man'
        },
        {
          id: 'minimax/lady',
          name: '温柔女声',
          description: '一位平静温柔的青年女性粤语声音。',
          language: 'yue',
          speaker: 'woman'
        },
        { id: 'minimax/queen', name: 'Bright Queen', language: 'ru' }
      ]
    },
    {
      service: 'aliyun',
      receiver: aliyun,
      voices: [
        {
          id: 'aliyun/longanlingxin_v3.1',
          name: '龙安灵心',
          description: '女 · 温柔，会多种方言和外语',
          language: 'zh',
          speaker: 'woman'
        },
        {
          id: 'aliyun/Cherry',
          name: '芊悦',
          description: '女 · 阳光积极、亲切自然小姐姐',
          language: 'zh',
          speaker: 'woman'
        },
        { id: 'aliyun/Emily_v3.1', name: 'Emily', description: '女 · 英式英语', language: 'en', speaker: 'woman' }
      ]
    }
  ]
});

test('MOMO-US-406 · before reading aloud is turned on, the page says what goes to which address', async ({ page }) => {
  const state = await mockServer(page);
  Object.assign(state, { signedIn: true, onboarding: 'done' });
  state.conversations.push({ id: '00000000-0000-4000-8000-000000000001', created_at: '2026-12-22T02:00:00Z' });
  state.available = { greeting: false, speech: true, input: false, ...minimax };
  state.voices = offered();
  await page.goto('/');
  await page.getByRole('button', { name: '智能体设置', exact: true }).click();
  const agent = page.getByRole('dialog', { name: '智能体设置' });
  const toggle = agent.getByRole('checkbox', { name: '自动朗读新回复' });
  await expect(toggle).not.toBeChecked();
  await expect(agent).toContainText('新回复的文字会发给 MiniMax（api.minimax.cn）合成声音，里面可能提到你说过的事');
  await clean(page, 'outside voice');
  await toggle.click();
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  // Agreeing repeats the address that was shown. Turning it off needs none.
  expect(state.speechRequests).toEqual([{ enabled: true, receiver: 'https://api.minimax.cn/v1' }, { enabled: false }]);
  expect(state.unexpected).toEqual([]);
});

async function openPicker(page: Page) {
  const state = await mockServer(page);
  Object.assign(state, { signedIn: true, onboarding: 'done', voices: offered() });
  state.conversations.push({ id: '00000000-0000-4000-8000-000000000001', created_at: '2026-12-22T02:00:00Z' });
  state.available = { greeting: false, speech: true, input: false, ...minimax };
  await page.goto('/');
  // On a phone the settings are in the menu.
  if (page.viewportSize()!.width < 741) await page.getByRole('button', { name: '会话与设置' }).click();
  await page.getByRole('button', { name: '智能体设置', exact: true }).click();
  const agent = page.getByRole('dialog', { name: '智能体设置' });
  const change = agent.getByRole('button', { name: '更换朗读音色' });
  await expect(change).toHaveAccessibleDescription('温暖闺蜜 · MiniMax');
  await change.click();
  return { state, agent, change, picker: page.getByRole('dialog', { name: '选择朗读音色' }) };
}

test('MOMO-US-411 AC2 · providers on the left, their voices on the right, by language or by search', async ({
  page
}) => {
  const { state, picker, change } = await openPicker(page);
  const names = picker.getByRole('listitem').locator('b');
  const services = picker.getByRole('navigation', { name: '供应商' });
  await expect(services.getByRole('button')).toHaveText(['MiniMax4 个音色', '阿里云百炼3 个音色']);
  await expect(names).toHaveText(['温暖闺蜜', '温润男声']);
  await expect(picker.getByRole('radio', { name: /温暖闺蜜/ })).toBeChecked();
  await expect(picker.getByRole('button', { name: '使用这个音色' })).toBeDisabled();
  const [left, right] = [await services.boundingBox(), await picker.getByRole('list').boundingBox()];
  expect(left!.x + left!.width).toBeLessThanOrEqual(right!.x);
  // Women, men or children, together with a language or a search.
  const speaker = picker.getByRole('group', { name: '声音' });
  await expect(speaker.getByRole('button', { name: '全部' })).toHaveAttribute('aria-pressed', 'true');
  await speaker.getByRole('button', { name: '男声' }).click();
  await expect(names).toHaveText(['温润男声']);
  await picker.getByRole('searchbox').fill('温柔');
  await expect(picker.getByText('没有符合的音色。')).toBeVisible();
  await picker.getByRole('searchbox').fill('');
  await speaker.getByRole('button', { name: '全部' }).click();
  await picker.getByRole('button', { name: '其他语言' }).click();
  await expect(picker.getByRole('listitem')).toContainText(['Bright Queen俄语']);
  // The search looks through every language.
  await picker.getByRole('searchbox', { name: '搜索音色' }).fill('温柔');
  await expect(names).toHaveText(['温柔女声']);
  await picker.getByRole('searchbox').fill('俄语');
  await expect(names).toHaveText(['Bright Queen']);
  await picker.getByRole('searchbox').fill('温柔');
  await services.getByRole('button', { name: /阿里云百炼/ }).click();
  await expect(names).toHaveText(['龙安灵心']);
  await picker.getByRole('searchbox').fill('没有这样的');
  await expect(picker.getByText('没有符合的音色。')).toBeVisible();
  await picker.getByRole('button', { name: '英语' }).click();
  await expect(names).toHaveText(['Emily']);
  await clean(page, 'voice picker');
  // Escape closes only the picker, and nothing was changed.
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  await expect(change).toBeVisible();
  expect(state.agentEdits).toEqual([]);
  expect(state.unexpected).toEqual([]);
});

test('MOMO-US-411 AC3 · a sample is fetched once, one plays at a time, and a failure says why', async ({ page }) => {
  const { state, picker } = await openPicker(page);
  const warm = picker.getByRole('button', { name: '试听 温暖闺蜜' });
  await warm.click();
  await expect(picker.getByRole('button', { name: '停止试听 温暖闺蜜' })).toBeVisible();
  await picker.getByRole('button', { name: '试听 温润男声' }).click();
  await expect(picker.getByRole('button', { name: '停止试听 温润男声' })).toBeVisible();
  await expect(warm).toBeVisible();
  await picker.getByRole('button', { name: '停止试听 温润男声' }).click();
  await warm.click();
  // It ends by itself.
  await expect(picker.getByRole('button', { name: '停止试听 温暖闺蜜' })).toBeVisible();
  await expect(warm).toBeVisible();
  expect(state.sampled).toEqual(['minimax/warm', 'minimax/gentle']);
  // Listening does not choose.
  await expect(picker.getByRole('radio', { name: /温暖闺蜜/ })).toBeChecked();

  state.samples = { 'aliyun/longanlingxin_v3.1': 409, 'aliyun/Cherry': 503 };
  await picker.getByRole('button', { name: /阿里云百炼/ }).click();
  await picker.getByRole('button', { name: '试听 龙安灵心' }).click();
  await expect(picker.getByRole('alert')).toHaveText('今天的试听额度用完了，明天恢复。不试听也可以直接选用。');
  await picker.getByRole('button', { name: '试听 芊悦' }).click();
  await expect(picker.getByRole('alert')).toHaveText('这个音色暂时不能试听，请稍后再试。');
  expect(state.unexpected).toEqual([]);
});

test('MOMO-US-411 AC4, AC5 · a voice applies at once and keeps what is being typed; another provider asks first', async ({
  page
}) => {
  const { state, agent, change, picker } = await openPicker(page);
  await picker.getByRole('radio', { name: /温润男声/ }).check();
  await expect(picker).toContainText('打开自动朗读后，新回复的文字会发给 MiniMax（api.minimax.cn）合成声音');
  await picker.getByRole('button', { name: '使用这个音色' }).click();
  await expect(picker).toHaveCount(0);
  await expect(change).toHaveAccessibleDescription('温润男声 · MiniMax');

  const toggle = agent.getByRole('checkbox', { name: '自动朗读新回复' });
  await toggle.click();
  await expect(toggle).toBeChecked();
  await agent.getByLabel('智能体名称').fill('小满');
  await change.click();
  await picker.getByRole('radio', { name: /温暖闺蜜/ }).check();
  await expect(picker).not.toContainText('合成声音，');
  await picker.getByRole('button', { name: /阿里云百炼/ }).click();
  await picker.getByRole('radio', { name: /芊悦/ }).check();
  await expect(picker).toContainText(
    '自动朗读开着。换用后，新回复的文字改发给阿里云百炼（space.cn-beijing.maas.aliyuncs.com）合成声音，里面可能提到你说过的事。'
  );
  await clean(page, 'another provider');
  await picker.getByRole('button', { name: '同意并使用' }).click();
  await expect(change).toHaveAccessibleDescription('芊悦 · 阿里云百炼');
  await expect(toggle).toBeChecked();
  await expect(agent).toContainText('新回复的文字会发给阿里云百炼（space.cn-beijing.maas.aliyuncs.com）合成声音');
  // The voice went out with the saved name, and the new name is still waiting to be saved.
  await expect(agent.getByLabel('智能体名称')).toHaveValue('小满');
  await agent.getByRole('button', { name: '保存设置' }).click();
  await expect(agent).toHaveCount(0);
  const saved = { name: 'Momo', description: '', style: '' };
  expect(state.agentEdits).toEqual([
    { ...saved, version: 1, voice: 'minimax/gentle' },
    { ...saved, version: 2, voice: 'aliyun/Cherry', speechReceiver: aliyun },
    { ...saved, name: '小满', version: 3, voice: 'aliyun/Cherry' }
  ]);
  expect(state.unexpected).toEqual([]);
});

test('MOMO-US-411 AC6 · a provider without its list does not take the others along', async ({ page }) => {
  const { state, picker, change } = await openPicker(page);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '关闭设置' }).click();
  const list = offered();
  state.voices = { ...list, groups: [{ ...list.groups[0]!, voices: [], unavailable: true }, list.groups[1]!] };
  await page.getByRole('button', { name: '智能体设置', exact: true }).click();
  await change.click();
  await expect(picker.getByText('暂时读不到这家的音色。')).toBeVisible();
  await picker.getByRole('button', { name: /阿里云百炼/ }).click();
  await expect(picker.getByRole('listitem')).toHaveCount(2);
  await picker.getByRole('button', { name: /MiniMax/ }).click();
  state.voices = offered();
  await picker.getByRole('button', { name: '再试一次' }).click();
  await expect(picker.getByRole('radio', { name: /温暖闺蜜/ })).toBeChecked();
  expect(state.unexpected).toEqual([]);
});

test('MOMO-US-411 AC2 · the picker fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  const { picker } = await openPicker(page);
  const [services, list] = [picker.getByRole('navigation'), picker.getByRole('list')];
  const [above, below, whole] = [await services.boundingBox(), await list.boundingBox(), await picker.boundingBox()];
  expect(above!.y + above!.height).toBeLessThanOrEqual(below!.y);
  expect(below!.height).toBeGreaterThan(110);
  expect([whole!.x >= 0, whole!.x + whole!.width <= 360, whole!.y + whole!.height <= 640]).toEqual([true, true, true]);
  for (const part of [picker, services, list])
    expect(await part.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
  await expect(picker.getByRole('button', { name: '使用这个音色' })).toBeInViewport();
});

test('405.3 · 识别失败、超时、同时太多和没有听清都写明，只问一次，什么都不发，已打的字还在，可以接着打', async ({
  page,
  browserName
}) => {
  // The made-up microphone was written for Chromium. The nightly run opens this page in WebKit and Firefox too.
  test.skip(browserName !== 'chromium');
  const state = await mockServer(page);
  Object.assign(state, { signedIn: true, onboarding: 'done' });
  state.available = { greeting: false, speech: false, input: true };
  state.conversations.push({ id: '00000000-0000-4000-8000-000000000001', created_at: '2026-12-22T02:00:00Z' });
  await microphone(page);
  let asked = 0;
  let answer: { status?: number; json: object } = { json: {} };
  await page.route('**/api/local/transcribe', route => {
    asked++;
    return route.fulfill(answer);
  });
  await page.goto('/');
  const box = page.getByLabel('消息', { exact: true });
  await box.fill('打到一半');
  for (const [reply, notice] of [
    [{ status: 503, json: { error: 'unavailable' } }, '语音识别失败'],
    [{ status: 504, json: { error: 'timeout' } }, '语音识别超时'],
    [{ status: 429, json: { error: 'unavailable' } }, '语音识别失败'],
    [{ json: { text: ' ' } }, '没有听清，请重新录音']
  ] as const) {
    answer = reply;
    const before = asked;
    await start(page, '录音');
    await expect(page.getByText(notice)).toHaveCount(0);
    await signal(page, 'segment');
    await page.getByRole('button', { name: '结束录音', exact: true }).click();
    await expect(page.getByText(notice)).toBeVisible();
    await released(page);
    await expect(box).toHaveValue('打到一半');
    expect(asked).toBe(before + 1);
  }
  await clean(page, 'a failed recording');
  expect(state.turns).toEqual([]);
  await box.fill('打到一半，接着打完');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(page.locator('.mine')).toHaveText('打到一半，接着打完');
  expect(state.turns).toHaveLength(1);
  expect(asked).toBe(4);
  expect(state.unexpected).toEqual([]);
});
