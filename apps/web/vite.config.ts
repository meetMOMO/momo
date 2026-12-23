import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const reviewPage = resolve(import.meta.dirname, '../../scripts/review/labels.html');
const reviewAssets = new Map([
  ['/review/labels.html', reviewPage],
  ['/review/labels.css', resolve(import.meta.dirname, '../../scripts/review/labels.css')],
  ['/review/labels.js', resolve(import.meta.dirname, '../../scripts/review/labels.js')]
]);

function reviewPagePlugin(): Plugin {
  return {
    name: 'momo-review-page',
    configureServer(server) {
      server.middlewares.use('/review', (request, response, next) => {
        const path = `/review${request.url?.split('?')[0] ?? ''}`;
        const source = reviewAssets.get(path);
        if (!source) return next();
        const type = path.endsWith('.css') ? 'text/css' : path.endsWith('.js') ? 'text/javascript' : 'text/html';
        response.setHeader('Content-Type', `${type}; charset=utf-8`);
        response.end(readFileSync(source));
      });
    },
    generateBundle() {
      for (const [path, source] of reviewAssets) {
        this.emitFile({ type: 'asset', fileName: path.slice(1), source: readFileSync(source) });
      }
    }
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), reviewPagePlugin()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    // A parallel checkout runs its own API stack on another port.
    proxy: { '/api': `http://127.0.0.1:${process.env.MOMO_API_PORT ?? 4870}` },
    headers: { 'X-Momo-Preview': 'static', 'X-Content-Type-Options': 'nosniff' }
  }
});
