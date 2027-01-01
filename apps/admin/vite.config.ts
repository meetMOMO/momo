import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { handbook } from './handbook.ts';

// The console page (MOMO-US-501). For work on the page itself, against a console API on this machine.
// The proxy on the server takes /admin away as well (deploy/server/console-path.caddy).
const proxy = {
  '/admin/api': {
    target: `http://127.0.0.1:${process.env.MOMO_ADMIN_API_PORT ?? 4872}`,
    rewrite: (path: string) => path.slice('/admin'.length)
  }
};
const headers = { 'X-Content-Type-Options': 'nosniff' };
export default defineConfig({
  base: '/admin/',
  plugins: [react(), handbook],
  server: { host: '127.0.0.1', port: 5174, strictPort: true, proxy, headers },
  preview: { host: '127.0.0.1', proxy, headers }
});
