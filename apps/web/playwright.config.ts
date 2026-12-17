import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:8799';
export default defineConfig({
  testDir: './e2e',
  use: { baseURL, locale: 'zh-CN' },
  webServer: {
    command: 'wrangler pages dev --ip 127.0.0.1 --port 8799',
    url: baseURL
  }
});
