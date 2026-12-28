import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin, type PreviewServer, type ViteDevServer } from 'vite';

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

// `--mode server` (MOMO-US-401): its own entry, and of the public files only the icon. The labelling page, its cards,
// probe.json and the Cloudflare headers stay out of dist-server. What makes it an app on a computer (MOMO-US-607) is
// only here: a browser installs it with a window and an icon of its own. deploy/server/Caddyfile lists the same files.
const installed = ['manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
function serverPagePlugin(): Plugin {
  return {
    name: 'momo-server-page',
    transformIndexHtml: {
      order: 'pre',
      handler: html =>
        html
          .replace('/src/main.tsx', '/src/server.tsx')
          .replace(
            /<title>.*<\/title>/,
            '<link rel="manifest" href="/manifest.webmanifest" />\n    <link rel="apple-touch-icon" href="/icon-512.png" />\n    <title>Momo</title>'
          )
    },
    generateBundle() {
      const source = readFileSync(resolve(import.meta.dirname, 'public/momo.svg'));
      this.emitFile({ type: 'asset', fileName: 'momo.svg', source });
      for (const fileName of installed)
        this.emitFile({ type: 'asset', fileName, source: readFileSync(resolve(import.meta.dirname, 'app', fileName)) });
    }
  };
}

// The Mac app (MOMO-US-608), if one was built here. A server has it in its image, see deploy/server/Caddyfile.
function installerPlugin(): Plugin {
  const file = resolve(import.meta.dirname, '../desktop/installer/Momo.dmg');
  const serve = ({ middlewares }: ViteDevServer | PreviewServer) => {
    middlewares.use('/download/Momo.dmg', (_, response) => {
      // Answered here either way. Passed on, a missing file would become the page itself.
      if (!existsSync(file)) {
        response.statusCode = 404;
        response.end();
        return;
      }
      response.setHeader('Content-Type', 'application/x-apple-diskimage');
      response.setHeader('Content-Disposition', 'attachment; filename="Momo.dmg"');
      createReadStream(file).pipe(response);
    });
  };
  return { name: 'momo-installer', configureServer: serve, configurePreviewServer: serve };
}

export default defineConfig(({ mode }) => {
  const serverMode = mode === 'server';
  // A parallel checkout runs its own API stack on another port.
  const proxy = { '/api': `http://127.0.0.1:${process.env.MOMO_API_PORT ?? 4870}` };
  return {
    plugins: [react(), tailwindcss(), installerPlugin(), serverMode ? serverPagePlugin() : reviewPagePlugin()],
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      proxy,
      headers: { 'X-Momo-Preview': 'static', 'X-Content-Type-Options': 'nosniff' }
    },
    ...(serverMode && {
      build: { outDir: 'dist-server', copyPublicDir: false },
      // For an operator to try the built page on their own machine, against a server-profile API.
      preview: { proxy, headers: { 'X-Content-Type-Options': 'nosniff' } }
    })
  };
});
