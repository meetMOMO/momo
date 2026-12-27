import { expect, type Page } from '@playwright/test';
import { forbidden } from './forbidden';

// Everything a person can read or have read to them: text, the title and the labels on controls.
export async function clean(page: Page, step: string) {
  const shown = await page.evaluate(() => {
    for (const details of document.querySelectorAll('details')) details.open = true;
    const labels = [...document.querySelectorAll('*')].flatMap(element =>
      ['aria-label', 'title', 'placeholder', 'alt'].flatMap(name => element.getAttribute(name) ?? [])
    );
    return [document.title, document.body.innerText, ...labels].join('\n');
  });
  expect(
    shown
      .match(forbidden)
      ?.input?.split('\n')
      .filter(line => forbidden.test(line)),
    step
  ).toBeUndefined();
}
