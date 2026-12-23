import { test } from '@playwright/test';

// Specs that need the disposable stack answered by apps/web/browser/fake-model.mjs. Plain `pnpm test:browser` skips them;
// `pnpm test:browser:stack` brings the stack up, sets MOMO_TEST_STACK=1 and runs the whole suite.
export function requireStack() {
  test.skip(process.env.MOMO_TEST_STACK !== '1', '需要一次性栈和替身模型，运行 pnpm test:browser:stack');
}
