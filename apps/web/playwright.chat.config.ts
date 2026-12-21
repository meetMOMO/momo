import { defineConfig } from '@playwright/test';
const baseURL = 'http://127.0.0.1:5173';
export default defineConfig({
  testDir: './browser',
  workers: 1,
  use: { baseURL, locale: 'zh-CN' },
  webServer: { reuseExistingServer: true, command: 'vite --port 5173 --strictPort', url: baseURL }
});
