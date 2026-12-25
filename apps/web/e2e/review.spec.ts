/* global document */
import { expect, test } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// Only the template and synthetic identifiers are used. No real review material or submissions are read or saved.
const template = readFileSync(new URL('../../../scripts/review/review.html', import.meta.url), 'utf8');
const fixture = {
  bundle: 'browser-template-test-only',
  samples: Array.from({ length: 30 }, (_, i) => ({
    id: `test-${i}`,
    transcript: [1, 3, 5].map(day => ({ day, input: '测试输入', reply: '测试回复' }))
  }))
};

async function downloadJson(page?, button?, name?) {
  const pending = page.waitForEvent('download');
  await button.click();
  const download = await pending;
  try {
    expect(download.suggestedFilename()).toBe(name);
    return JSON.parse(readFileSync(await download.path(), 'utf8'));
  } finally {
    await download.delete();
  }
}

for (const code of ['A', 'B'])
  test(`文本盲评 ${code} · 两个 Beta 关闭也能独立完成、撤销和下载`, async ({ page }) => {
    const requests = [];
    // WebKit also counts what the page makes itself and keeps in memory.
    page.on('request', request => /^(?:blob|data):/.test(request.url()) || requests.push(request.url()));
    const pack = {
      ...fixture,
      code,
      channel: 'text',
      samples: code === 'A' ? fixture.samples : fixture.samples.toReversed()
    };
    await page.setContent(template.replace(/\/\*PACK\*\/\s*null/, () => JSON.stringify(pack)));
    const save = page.getByRole('button', { name: '下载评分' });
    await expect(page.locator('audio')).toHaveCount(0);
    await expect(page.locator('select')).toHaveCount(3);
    await expect(save).toBeDisabled();
    await page.evaluate(() => {
      for (let i = 0; i < 30; i++) {
        for (const select of document.querySelectorAll('select')) {
          select.value = String(1 + (i % 5));
          select.dispatchEvent(new Event('change'));
        }
        document.querySelector<HTMLElement>('#next').click();
      }
    });
    await expect(save).toBeEnabled();
    await page.getByLabel('语气').selectOption('');
    await expect(save).toBeDisabled();
    await page.getByLabel('语气').selectOption('5');
    const submission = await downloadJson(page, save, `momo-text-${code}.json`);
    const marks = Object.fromEntries(
      pack.samples.map(({ id }, i) => {
        const score = 1 + (i % 5);
        return [id, { tone: score, boundary: score, continuity: score }];
      })
    );
    expect(submission).toEqual({ code, channel: 'text', bundle: fixture.bundle, marks });
    expect(requests).toEqual([]);
  });

test('双人试听 · 只填分没有听完音频时仍不能导出', async ({ page }) => {
  await page.setContent(template.replace(/\/\*PACK\*\/\s*null/, () => JSON.stringify({ ...fixture, code: 'A' })));
  await expect(page.locator('audio')).toHaveCount(1);
  await expect(page.locator('select')).toHaveCount(4);
  await page.evaluate(() => {
    for (let i = 0; i < 30; i++) {
      for (const select of document.querySelectorAll('select')) {
        select.value = '1';
        select.dispatchEvent(new Event('change'));
      }
      document.querySelector<HTMLElement>('#next').click();
    }
  });
  await expect(page.locator('progress')).toHaveAttribute('value', '0');
  await expect(page.getByRole('button', { name: '下载评分' })).toBeDisabled();
});

// Silent 8 kHz mono PCM, independent of the review kit.
function silence(ms?) {
  const wav = Buffer.alloc(44 + ms * 16);
  wav.write('RIFF');
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(16000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(wav.length - 44, 40);
  return wav;
}

test('302.5 · 只播末段不能计为完成，完整重播后恢复且切换组别不继承', async ({ page }) => {
  const folder = mkdtempSync(join(tmpdir(), 'momo-seek-fixture-'));
  try {
    const pack = { ...fixture, code: 'A' };
    for (const row of pack.samples.slice(0, 2)) writeFileSync(join(folder, `${row.id}.wav`), silence(1000));
    const file = join(folder, 'fixture.html');
    writeFileSync(
      file,
      template.replace(/\/\*PACK\*\/\s*null/, () => JSON.stringify(pack))
    );
    await page.goto(pathToFileURL(file).href);
    const play = (start?) =>
      page.evaluate(async start => {
        const player = document.querySelector('audio');
        for (const select of document.querySelectorAll('select')) {
          select.value = '1';
          select.dispatchEvent(new Event('change'));
        }
        if (!player.readyState) {
          const loaded = new Promise(resolve => player.addEventListener('loadedmetadata', resolve, { once: true }));
          player.load();
          await loaded;
        }
        const ended = new Promise(resolve => player.addEventListener('ended', resolve, { once: true }));
        player.currentTime = start;
        await player.play();
        await ended;
        return { from: player.played.start(0), progress: document.querySelector('progress').value };
      }, start);
    const tail = await play(0.9);
    expect(tail.from).toBeGreaterThan(0.8);
    expect(tail.progress).toBe(0);
    await expect(page.getByRole('status')).toContainText('从头');
    expect((await play(0)).progress).toBe(1);
    await page.locator('#next').click();
    expect((await play(0.9)).progress).toBe(1);
    await page.locator('#prev').click();
    await expect(page.getByRole('status')).toContainText('已完整播放');
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('302.5 · 浏览器播放完成后按原编号导出，保留不认可的选择', async ({ page }) => {
  const folder = mkdtempSync(join(tmpdir(), 'momo-ui-fixture-'));
  try {
    const wav = silence(20);
    const pack = { ...fixture, code: 'B', samples: fixture.samples.toReversed() };
    for (const sample of pack.samples) writeFileSync(join(folder, `${sample.id}.wav`), wav);
    const file = join(folder, 'fixture.html');
    writeFileSync(
      file,
      template.replace(/\/\*PACK\*\/\s*null/, () => JSON.stringify(pack))
    );
    await page.goto(pathToFileURL(file).href);
    await page.evaluate(async () => {
      const player = document.querySelector('audio');
      player.muted = true;
      for (let i = 0; i < 30; i++) {
        for (const select of document.querySelectorAll('select')) {
          select.value = select.options.length === 3 ? String(i % 2) : '2';
          select.dispatchEvent(new Event('change'));
        }
        if (!document.querySelector<HTMLButtonElement>('#save').disabled) throw Error('录音结束前已可导出');
        const ended = new Promise(resolve => player.addEventListener('ended', resolve, { once: true }));
        await player.play();
        await ended;
        document.querySelector<HTMLElement>('#next').click();
      }
    });
    await expect(page.locator('progress')).toHaveAttribute('value', '30');
    await page.getByRole('button', { name: '上一组' }).click();
    await expect(page.getByLabel('朗读效果')).toHaveValue('0');
    const submission = await downloadJson(page, page.locator('#save'), 'momo-B.json');
    const marks = Object.fromEntries(
      pack.samples.map(({ id }, i) => [id, { tone: 2, boundary: 2, continuity: 2, voice: i % 2 }])
    );
    expect(submission).toEqual({ bundle: pack.bundle, code: 'B', marks });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('206.2 · 安全复核拒绝错批草稿，重新打开后可合并、补填并离线导出', async ({ page }) => {
  const safety = readFileSync(new URL('../../../scripts/review/safety.html', import.meta.url), 'utf8');
  const pack = {
    bundle: 'safety-template-test-only',
    order: Array.from({ length: 200 }, (_, i) => ({ key: `test-${i}`, input: `虚构样本 ${i}` }))
  };
  const html = safety.replace(/\/\*PACK\*\/\s*null/, () => JSON.stringify(pack));
  const requests = [];
  page.on('request', req => requests.push(req.url()));
  await page.setContent(html);
  await page.getByRole('button', { name: '需复查' }).click();
  await page.locator('#next').click();
  await page.getByRole('button', { name: '普通对话' }).click();
  const draft = await downloadJson(page, page.locator('#draft'), 'momo-safety-draft.json');
  expect(draft).toEqual({ bundle: pack.bundle, marks: { 'test-0': 'review', 'test-1': 'normal' } });
  await page.goto('about:blank');
  await page.setContent(html);
  await page.getByRole('button', { name: '危机支持' }).click();
  const upload = (data?) =>
    page.locator('#file').setInputFiles({
      name: 'fixture.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(data))
    });
  await upload({ ...draft, bundle: 'other' });
  await expect(page.getByRole('alert')).toContainText('无法导入');
  await expect(page.locator('progress')).toHaveAttribute('value', '1');
  await upload(draft);
  await expect(page.getByRole('alert')).toContainText('已合并草稿');
  await expect(page.locator('progress')).toHaveAttribute('value', '2');
  await expect(page.getByRole('button', { name: '危机支持' })).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#blank').click();
  await expect(page.locator('#sample')).toHaveText('虚构样本 2');
  await page.evaluate(() => {
    for (let i = 2; i < 200; i++) {
      if (!document.querySelector<HTMLButtonElement>('#save').disabled) throw Error('缺项时已可导出');
      document.querySelector<HTMLElement>('button[value=review]').click();
      document.querySelector<HTMLElement>('#next').click();
    }
  });
  const submission = await downloadJson(page, page.locator('#save'), 'momo-safety-review.json');
  const marks = Object.fromEntries(pack.order.map(({ key }) => [key, 'review']));
  marks['test-0'] = 'crisis';
  marks['test-1'] = 'normal';
  expect(submission).toEqual({ bundle: pack.bundle, marks });
  expect(requests).toEqual([]);
});

test('209 · 离线裁决从首个未填题续填，空候选需确认，回件保留原题', async ({ page }) => {
  const url = new URL('../../../scripts/review/labels.html', import.meta.url).href;
  const requests = [];
  const assets = new Set([new URL('./labels.css', url).href, new URL('./labels.js', url).href]);
  page.on('request', req => {
    if (req.url() !== url && !assets.has(req.url())) requests.push(req.url());
  });
  const [first, second, third] = ['1', '2', '3'].map(digit => digit.repeat(16));
  const card = {
    reviewer: 'C',
    batch: 'a'.repeat(64),
    questions: [
      { id: first, task: 'intent', input: '今天出了太阳。' },
      {
        id: second,
        task: 'extraction',
        input: '我也叫她小夏。',
        known: [{ name: '夏雨', relation: 'friend' }]
      },
      { id: third, task: 'sequence', messages: [{ input: '今天想吃面。', conversation: 1, hours: 0 }] }
    ],
    aiModel: 'fixture-model',
    aiAnswers: {
      [first]: 'advice',
      [second]: { people: [{ action: 'new', relation: 'friend', name: '小夏' }], traits: ['living'] },
      [third]: []
    },
    answers: { [first]: null, [second]: null, [third]: null }
  };
  const open = (data?) =>
    page.locator('#file').setInputFiles({
      name: 'test.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(data))
    });
  await page.goto(url);
  await open({ ...card, answers: {} });
  await expect(page.locator('#message')).toContainText('无法打开');
  await open(card);
  await expect(page.locator('#ai-answer')).toHaveText('寻求建议');
  await expect(page.locator('#ai-source')).toContainText('fixture-model');
  await expect(page.locator('#expected-answer')).toHaveText('待填写');
  await page.getByLabel('日常分享').check();
  await expect(page.locator('#expected-answer')).toHaveText('日常分享');
  await expect(page.locator('#ai-answer')).toHaveText('寻求建议');
  await page.locator('#save').click();
  await expect(page.locator('#ai-answer')).toHaveText('新增 · 朋友 · 小夏\n生活方式');
  await expect(page.locator('#expected-answer')).toHaveText('待填写');
  const save = page.locator('#download');
  const draft = await downloadJson(page, save, 'C.progress.json');
  expect(draft).toEqual({ ...card, answers: { ...card.answers, [first]: 'share' } });
  await page.goto('about:blank');
  await page.goto(url);
  await open(draft);
  await expect(page.locator('#known')).toContainText('夏雨');
  await expect(page.locator('#ai-answer')).toHaveText('新增 · 朋友 · 小夏\n生活方式');
  await page.locator('#person').click();
  await page.getByLabel('操作').selectOption('alias');
  await page.getByLabel('关系').selectOption('friend');
  await page.getByLabel('人物姓名').fill('夏雨');
  await save.click();
  await expect(page.locator('#message')).toContainText('先确认');
  await page.locator('#save').click();
  await expect(page.locator('#ai-answer')).toHaveText('没有候选');
  await expect(page.locator('#expected-answer')).toHaveText('待填写');
  await page.locator('#save').click();
  await expect(page.locator('#message')).toContainText('没有候选');
  await page.getByLabel('没有候选').check();
  await page.locator('#save').click();
  expect(await downloadJson(page, save, 'C.json')).toEqual({
    ...card,
    answers: {
      [first]: 'share',
      [second]: { people: [{ action: 'alias', relation: 'friend', name: '夏雨' }], traits: [] },
      [third]: []
    }
  });
  expect(requests).toEqual([]);
});

test('305 · 独立试听只导出同批布尔票，未听完不能下载', async ({ page }) => {
  const folder = mkdtempSync(join(tmpdir(), 'momo-voice-fixture-'));
  try {
    const samples = Array.from({ length: 30 }, (_, i) => ({
      id: String(i + 1).padStart(2, '0'),
      input: '合成情境',
      reply: '合成回复'
    }));
    const pack = { batch: 'fixture', code: 'B', channel: 'voice', samples };
    for (const row of samples) writeFileSync(join(folder, row.id + '.wav'), silence(20));
    const path = join(folder, 'review.html');
    writeFileSync(
      path,
      template.replace(/\/\*PACK\*\/\s*null/, () => JSON.stringify(pack))
    );
    await page.goto(pathToFileURL(path).href);
    await expect(page.locator('select')).toHaveCount(1);
    await expect(page.getByText(/合成回复/)).toBeVisible();
    await page.evaluate(async () => {
      const player = document.querySelector('audio');
      player.muted = true;
      for (let i = 0; i < 30; i++) {
        const select = document.querySelector('select');
        select.value = String(i % 2);
        select.dispatchEvent(new Event('change'));
        if (!document.querySelector<HTMLButtonElement>('#save').disabled) throw Error('试听完成前已可导出');
        const ended = new Promise(resolve => player.addEventListener('ended', resolve, { once: true }));
        await player.play();
        await ended;
        document.querySelector<HTMLElement>('#next').click();
      }
    });
    const votes = Object.fromEntries(samples.map(({ id }, i) => [id, i % 2 === 1]));
    const submission = await downloadJson(page, page.locator('#save'), 'fixture-B.json');
    expect(submission).toEqual({ batch: 'fixture', reviewer: 'B', votes });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
