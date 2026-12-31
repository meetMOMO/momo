import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const headers = { 'X-Content-Type-Options': 'nosniff' };
export default defineConfig({
  plugins: [react()],
  // So that it also works from a folder of another site.
  base: './',
  server: { host: '127.0.0.1', port: 5176, strictPort: true, headers },
  preview: { host: '127.0.0.1', port: 5176, headers },
  // The licence of esptool-js asks that a copy goes along with it.
  build: { license: { fileName: 'licenses.txt' } }
});
