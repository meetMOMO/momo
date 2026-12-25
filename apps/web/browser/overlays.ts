import type { Page } from '@playwright/test';

// ui-sdk keeps two empty live regions of its own in the page, which have the same roles as what the page says.
const own = ':not([data-ui-sdk-announcer])';
export const alert = (page: Page) => page.getByRole('alert').and(page.locator(own));
export const status = (page: Page) => page.getByRole('status').and(page.locator(own));
// What is said in passing, over the page.
export const toast = (page: Page, text?: string | RegExp) =>
  page.locator('[data-slot="toast"]').filter({ hasText: text });
// Anything that went wrong, whichever way it is said.
const wrong = '[data-slot="toast"][data-type="error"]';
export const problems = (page: Page) => alert(page).or(page.locator(wrong));
// The same for code that runs in the page, where only a selector can go.
export const failure = `[role="alert"]${own}, ${wrong}`;
// The question before a step that cannot be taken back.
export const answer = (page: Page, name: string) =>
  page.getByRole('alertdialog').getByRole('button', { name, exact: true }).click();
