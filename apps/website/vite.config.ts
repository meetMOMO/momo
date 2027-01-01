import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const headers = { 'X-Content-Type-Options': 'nosniff' };
// The list of licences below knows the packages that code comes from. The handwriting is only a file, so its licence goes
// along by itself.
const handLicence: Plugin = {
  name: 'hand-licence',
  generateBundle() {
    const source = readFileSync(resolve(import.meta.dirname, 'src/hand/LICENSE'));
    this.emitFile({ type: 'asset', fileName: 'assets/lxgw-wenkai-LICENSE.txt', source });
  }
};
export default defineConfig({
  plugins: [react(), handLicence],
  // The chat's rules need only its version from there. The rest of that package reads files, which no browser can.
  resolve: {
    alias: { '@meetmomo/momo-admission': resolve(import.meta.dirname, '../../packages/admission/dist/version.js') }
  },
  server: { host: '127.0.0.1', port: 5175, strictPort: true, headers },
  preview: { host: '127.0.0.1', port: 5175, headers },
  build: {
    // The fonts and the pictures stay files of their own. Inlined, all of them would load at once.
    assetsInlineLimit: 0,
    // The installer is a page of its own, at /install. It needs neither the cat nor the Chinese fonts of the site.
    rolldownOptions: {
      input: ['index.html', 'install.html'].map(page => resolve(import.meta.dirname, page))
    },
    // The licence of esptool-js asks that a copy goes along with it.
    license: { fileName: 'licenses.txt' }
  }
});
