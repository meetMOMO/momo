import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The console page (MOMO-US-501). For work on the page itself, against a console API on this machine.
const proxy = { '/api': `http://127.0.0.1:${process.env.MOMO_ADMIN_API_PORT ?? 4872}` };
const headers = { 'X-Content-Type-Options': 'nosniff' };
export default defineConfig({
  plugins: [react()],
  server: { host: '127.0.0.1', port: 5174, strictPort: true, proxy, headers },
  preview: { host: '127.0.0.1', proxy, headers }
});
