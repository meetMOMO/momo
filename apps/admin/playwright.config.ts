import { defineConfig } from '@playwright/test';
// The built page with a mocked API, so nothing else has to run.
const port = Number(process.env.MOMO_ADMIN_WEB_PORT ?? 5291);
const baseURL = `http://127.0.0.1:${port}`;
export default defineConfig({
  testDir: './browser',
  use: { baseURL, locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: { width: 1280, height: 860 } },
  webServer: {
    command: `vite build && vite preview --port ${port} --strictPort`,
    url: baseURL,
    reuseExistingServer: false
  }
});
