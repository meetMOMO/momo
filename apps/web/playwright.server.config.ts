import { defineConfig } from '@playwright/test';
// The server build (MOMO-US-401), built and previewed on its own port. The specs mock the API, so nothing else runs.
const port = Number(process.env.MOMO_SERVER_WEB_PORT ?? 5290);
const baseURL = `http://127.0.0.1:${port}`;
export default defineConfig({
  testDir: './server-e2e',
  // On GitHub a failure shows up in the pull request, with a trace to download.
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: {
    trace: process.env.CI ? 'retain-on-failure' : 'off',
    baseURL,
    locale: 'zh-CN',
    viewport: { width: 1440, height: 900 }
  },
  webServer: {
    // Another preview of this project may be open, such as pnpm server:local.
    command: `vite build --mode server && vite preview --mode server --port ${port} --strictPort --bypass-lock`,
    url: baseURL,
    // Always a fresh build: a preview left over from earlier work would test stale files.
    reuseExistingServer: false,
    // hostname.spec.ts opens the preview under a made-up domain.
    env: { __VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS: 'momo.test' }
  }
});
