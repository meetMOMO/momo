import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bytesOf, inBrowser } from './pet-faces.mjs';
import { root } from './workspace.mjs';

// Draws the desktop app and web chat icons (MOMO-US-608) from the model of the cat:
//   node scripts/pet-icon.mjs
// Needs the browser of the tests, like pet-faces.mjs.
const icons = join(root, 'apps/desktop/src-tauri/icons');
const drawn = await inBrowser(async () => {
  const { drawIcons } = await import('/src/pet/icon.ts');
  // 18 points in the menu bar, for a screen with twice the pixels.
  return drawIcons(36);
});
const folder = mkdtempSync(join(tmpdir(), 'momo-icon-'));
try {
  const app = join(folder, 'app.png');
  writeFileSync(app, bytesOf(drawn.app));
  execFileSync(join(root, 'apps/desktop/node_modules/.bin/tauri'), ['icon', app, '-o', folder], { stdio: 'pipe' });
  for (const name of ['128x128.png', 'icon.icns', 'icon.ico']) copyFileSync(join(folder, name), join(icons, name));
  writeFileSync(join(root, 'apps/web/src/pet/momo-cat.png'), bytesOf(drawn.web));
  writeFileSync(join(icons, 'tray.png'), bytesOf(drawn.tray));
} finally {
  rmSync(folder, { recursive: true });
}
console.log(`${icons}：图标已经换好，重新打包 App 后生效`);
