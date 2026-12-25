import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:8799';
export default defineConfig({
  testDir: './e2e',
  // On GitHub a failure shows up in the pull request, with a trace to download.
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: { trace: process.env.CI ? 'retain-on-failure' : 'off', baseURL, locale: 'zh-CN' },
  webServer: {
    command: 'wrangler pages dev --ip 127.0.0.1 --port 8799',
    url: baseURL
  }
});
