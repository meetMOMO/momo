import { defineConfig } from '@playwright/test';
// Parallel worktrees need their own Vite server; reuseExistingServer would otherwise test another checkout.
const port = Number(process.env.MOMO_WEB_PORT ?? 5173);
const baseURL = `http://127.0.0.1:${port}`;
export default defineConfig({
  testDir: './browser',
  workers: 1,
  // On GitHub a failure shows up in the pull request, with a trace to download.
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: { trace: process.env.CI ? 'retain-on-failure' : 'off', baseURL, locale: 'zh-CN' },
  webServer: { reuseExistingServer: true, command: `vite --port ${port} --strictPort --bypass-lock`, url: baseURL }
});
