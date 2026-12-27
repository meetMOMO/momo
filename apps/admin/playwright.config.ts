import { defineConfig } from '@playwright/test';
// The built page with a mocked API, so nothing else has to run.
const port = Number(process.env.MOMO_ADMIN_WEB_PORT ?? 5291);
const baseURL = `http://127.0.0.1:${port}`;
export default defineConfig({
  testDir: './browser',
  // On GitHub a failure shows up in the pull request, with a trace to download.
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: {
    trace: process.env.CI ? 'retain-on-failure' : 'off',
    baseURL,
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    viewport: { width: 1280, height: 860 }
  },
  webServer: {
    command: `vite build && vite preview --port ${port} --strictPort`,
    url: `${baseURL}/admin/`,
    reuseExistingServer: false
  }
});
