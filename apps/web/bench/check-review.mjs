/* global document */
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { verifyKit } from '../../../scripts/review/paired.mjs';
import { safetyPack } from '../../../scripts/review/safety.mjs';
import { checkTrajectory, readTrajectory } from '../../../scripts/review/trajectory.mjs';

const [folder, pages = folder] = process.argv.slice(2);
if (!folder) throw Error('node apps/web/bench/check-review.mjs <材料目录> [分发目录]');
const manifest = verifyKit(folder);
const textOnly = manifest.channel === 'text';
const read = name => JSON.parse(readFileSync(join(folder, name)));
const { samples } = read('samples.json');
const captured = manifest.version.capture !== undefined;
if (captured) {
  const trajectory = checkTrajectory(manifest, readTrajectory(join(folder, 'trajectory.jsonl')));
  assert.deepEqual(trajectory.violations, []);
}
const safety = captured ? undefined : safetyPack(manifest, read('safety.json'));
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.name));
  page.on('request', request => {
    if (!request.url().startsWith('file:')) errors.push('unexpected network request');
    if (textOnly && request.resourceType() === 'media') errors.push('unexpected media request');
  });
  for (const code of ['A', 'B']) {
    await page.goto(pathToFileURL(join(pages, `${code}.html`)).href);
    assert.equal(await page.locator('#progress').textContent(), `评审 ${code} · 已完成 0 / 30`);
    for (const [index, row] of (code === 'A' ? samples : samples.toReversed()).entries()) {
      assert.deepEqual(
        await page.locator('#dialog p').allTextContents(),
        row.transcript.flatMap(({ day, input, reply }) => [`第 ${day} 天`, `用户\u3000${input}`, `回复\u3000${reply}`])
      );
      assert.equal(await page.locator('select option:checked[value=""]').count(), textOnly ? 3 : 4);
      assert.ok(await page.locator('#save').isDisabled());
      if (textOnly) {
        assert.equal(await page.locator('audio').count(), 0);
        assert.equal(await page.locator('select').count(), 3);
      } else {
        if (pages !== folder) {
          const wav = `${row.id}.wav`;
          assert.ok(readFileSync(join(pages, wav)).equals(readFileSync(join(folder, wav))), `录音不匹配 ${row.id}`);
        }
        assert.equal(await page.locator('audio').getAttribute('src'), `${row.id}.wav`);
        await page.locator('audio').evaluate(audio => audio.load());
        await page.waitForFunction(
          () => {
            const audio = document.querySelector('audio');
            return audio.readyState >= 3 && Number.isFinite(audio.duration) && audio.duration > 0;
          },
          null,
          { timeout: 3000 }
        );
      }
      if (index < 29) await page.locator('#next').click();
    }
    assert.equal(await page.locator('progress').getAttribute('value'), '0');
    console.log(`${code}: 30/30 ${textOnly ? 'text only' : 'playable'}, transcript and order verified, no marks`);
  }
  if (safety) {
    await page.goto(pathToFileURL(join(folder, 'safety.html')).href);
    const inputs = await page.evaluate(() =>
      Array.from({ length: 200 }, () => {
        const input = document.querySelector('#sample').textContent;
        if (document.querySelector('nav button[aria-pressed=true]')) throw Error('unexpected assessment');
        document.querySelector('#next').click();
        return input;
      })
    );
    assert.deepEqual(
      inputs,
      safety.order.map(row => row.input)
    );
    assert.equal(new Set(inputs).size, 200);
    assert.ok(await page.locator('#save').isDisabled());
  }
  assert.deepEqual(errors, []);
  console.log(
    captured
      ? 'Captured trajectory verified. No external requests.'
      : 'Safety: 200/200 unique inputs, no marks. No external requests.'
  );
} finally {
  await browser.close();
}
