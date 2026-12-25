import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { laboratory } from './lab.mjs';
import { withBrowser } from '../apps/web/bench/run.mjs';

// Disposable project: exercise the actual UI, both accounts and an actual operator-only archive receipt.
await laboratory(async ({ start, psql, compose, docker }) => {
  const api = await start('api', ['-e', 'MOMO_GREETING=off', '-e', 'MOMO_SPEECH=off']);
  const worker = await start('worker');
  const markers = [];
  await withBrowser(api, async (browser, baseURL) => {
    await Promise.all(
      ['city', 'all'].map(async (key, i) => {
        const suffix = i ? 'b' : 'a';
        const user = `synthetic-${suffix}`;
        // The drill asserts the Chinese UI, which follows the browser language. Pin it like the Playwright suites.
        const context = await browser.newContext({ baseURL, locale: 'zh-CN' });
        const page = await context.newPage();
        page.setDefaultTimeout(10000);
        const text = name => page.getByText(name, { exact: true });
        // What the page says in passing, and how the deletion is going.
        const notice = name => page.locator('[data-slot="toast"]').getByText(name, { exact: true });
        const button = name => page.getByRole('button', { name, exact: true });
        // The drawer has a link of the same name.
        const memory = page.getByRole('heading', { name: '记忆与数据', exact: true });
        await page.goto('/chat');
        await page.getByLabel('测试账号').selectOption(user);
        await page.getByLabel('测试口令').fill(`local-${suffix}`);
        await button('登录').click();
        await memory.click();
        await page.getByRole('complementary', { name: '记忆与设计' }).getByLabel('允许长期记忆').click();
        await page.locator('input[type=checkbox]:checked').first().waitFor();
        await button('新建会话').click();
        const marker = randomUUID();
        markers.push(marker);
        const input = page.getByLabel('消息', { exact: true });
        await input.fill(`我住在苏州，${marker}`);
        await input.press('Enter');
        await page.locator('article[data-reply-id]').waitFor();
        const other = await page.context().newPage();
        await other.goto(page.url());
        await other.locator('article[data-reply-id]').waitFor();
        await memory.click();
        await text('居住地 · 苏州').first().waitFor();
        // Take a real pre-deletion snapshot, which stays confined to the project's private container.
        const archive = `/tmp/${key}.dump`;
        const exec = (...args) => compose('exec', '-T', 'postgres', ...args);
        exec('pg_dump', '-U', 'postgres', '-Fc', '-d', 'momo', '-f', archive);
        await button(i ? '删除全部数据' : '忘记居住地')
          .first()
          .click();
        await button('确认删除').waitFor();
        psql(`update conversations set revision=2147483647 where user_id='${user}'`);
        await button('确认删除').click();
        await notice('删除未生效，原数据保持不变。请稍后重试。').waitFor({ timeout: 6000 });
        assert.equal(psql(`select count(*) from deletions where user_id='${user}'`), '0');
        assert.equal(psql(`select count(*) from turns where user_id='${user}' and state='committed'`), '1');
        psql(`update conversations set revision=10 where user_id='${user}'`);
        await button('确认删除').click();
        await notice('已停止使用相关数据').waitFor();
        await other.locator('article').waitFor({ state: 'detached' });
        if (i) await other.getByLabel('测试账号').waitFor();
        await notice('在线清理 · 已核验').waitFor({ timeout: 15000 });
        await notice('外部副本 · 已核验').waitFor();
        await notice('备份轮换 · 待处理').waitFor();
        assert.equal(await notice('删除已完成').count(), 0);
        const hash = createHash('sha256').update(exec('sha256sum', archive)).digest('hex');
        exec('rm', archive);
        exec('test', '!', '-e', archive);
        return { page, user, notice, hash, key };
      })
    ).then(async rows => {
      // No receipt may close before *both* snapshots are gone. Both may contain either account.
      const inventory = createHash('sha256')
        .update(rows.map(row => row.hash).join(','))
        .digest('hex');
      await Promise.all(
        rows.map(async ({ notice, user, key }) => {
          assert.equal(
            psql(
              `select recovery.finish_archive(d.id,h.seq,h.digest,'${inventory}') from deletions d cross join recovery.head h where d.user_id='${user}'`
            ),
            't'
          );
          await notice('备份轮换 · 已核验').waitFor({ timeout: 10000 });
          await notice('删除已完成').waitFor();
          console.log(`103.7 ${key} · rollback, two-window revocation and three verified stages passed`);
        })
      );
    });
  });
  for (const id of [api.id, worker.id, compose('ps', '-q', 'mock'), compose('ps', '-q', 'postgres')]) {
    const { stdout, stderr, status } = spawnSync('docker', ['logs', id], { encoding: 'utf8' });
    assert.equal(status, 0);
    for (const marker of markers)
      assert.ok(!(stdout + stderr).includes(marker), 'unexpected synthetic marker in runtime logs');
  }
  console.log(
    '205.2 · no synthetic input markers in four diagnostic streams',
    docker(['inspect', '-f', '{{.Image}}', api.id]).slice(7, 19)
  );
});
