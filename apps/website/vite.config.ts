import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const headers = { 'X-Content-Type-Options': 'nosniff' };
export default defineConfig({
  plugins: [react()],
  // The chat's rules need only its version from there. The rest of that package reads files, which no browser can.
  resolve: {
    alias: { '@meetmomo/momo-admission': resolve(import.meta.dirname, '../../packages/admission/dist/version.js') }
  },
  server: { host: '127.0.0.1', port: 5175, strictPort: true, headers },
  preview: { host: '127.0.0.1', port: 5175, headers },
  // The fonts and the pictures stay files of their own. Inlined, all of them would load at once.
  build: { assetsInlineLimit: 0 }
});
