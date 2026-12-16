import assert from 'node:assert/strict';
import { withBrowser } from '../apps/web/bench/run.mjs';

export async function clientProbe(api) {
  return withBrowser(api, async browser => {
    const page = await browser.newPage();
    const url = api.url + '/health/live';
    const warm = await page.goto(url);
    assert.equal(warm.status(), 200);
    return page.evaluate(async url => {
      const samples = [];
      for (let i = 0; i < 30; i++) {
        const start = performance.now();
        const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(3500) });
        if (!response.ok || !(await response.json()).live) throw Error('API not live');
        samples.push(performance.now() - start);
      }
      return samples;
    }, url);
  });
}
