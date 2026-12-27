import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

const binary = process.env.MOMO_DESKTOP_BINARY ?? join(import.meta.dirname, '../src-tauri/target/debug/momo-desktop');

// A script for macOS itself. None of these needs a permission.
function system<T>(code: string, ...values: unknown[]): T {
  const script = `ObjC.import('AppKit'); function run(given) { const values = JSON.parse(given[0]); ${code} }`;
  const { stdout, stderr } = spawnSync('osascript', ['-l', 'JavaScript', '-e', script, JSON.stringify(values)]);
  if (stderr.length) throw new Error(String(stderr));
  return JSON.parse(String(stdout) || 'null');
}

export type Window = { x: number; y: number; width: number; height: number; layer: number };
const windowsOf = (process: number) =>
  system<Window[]>(
    `const shown = $.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly, 0);
     return JSON.stringify(ObjC.deepUnwrap(ObjC.castRefToObject(shown)).filter(one => one.kCGWindowOwnerPID === values[0])
       .map(({ kCGWindowBounds: { X, Y, Width, Height }, kCGWindowLayer }) =>
         ({ x: X, y: Y, width: Width, height: Height, layer: kCGWindowLayer })));`,
    process
  );

export const hasKeyboard = (process: number) =>
  system<boolean>('return $.NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier === values[0]', process);

// Puts the pointer to each place for a moment and then back to where the person had it.
export const visit = (...places: [x: number, y: number][]) =>
  system<void>(
    `const height = $.NSScreen.screens.objectAtIndex(0).frame.size.height;
     const { x, y } = $.NSEvent.mouseLocation;
     for (const [toX, toY] of [...values, [x, height - y]]) {
       $.CGWarpMouseCursorPosition($.CGPointMake(toX, toY));
       $.CGAssociateMouseAndMouseCursorPosition(true);
       delay(0.15);
     }`,
    ...places
  );

// WebKit keeps the web data where it wants, and a killed app leaves its socket. Both carry the mark of MOMO_DESKTOP_DATA,
// see mark in src-tauri/src/web.rs. The real Momo has none, so nothing of it is ever in this list.
const traces = () =>
  globSync([
    join(homedir(), 'Library/WebKit/{momo-desktop,com.meetmomo.desktop}/WebsiteDataStore/00000000-0000-0000-*'),
    '/tmp/com_meetmomo_desktop_*_si.sock'
  ]);

// The settings and web data of one test.
export class Home {
  readonly folder = mkdtempSync(join(tmpdir(), 'momo-desktop-'));
  private readonly before = new Set(traces());
  private readonly settingsFile = join(this.folder, 'settings.json');
  private readonly apps: { stop(): Promise<void> }[] = [];

  get settings(): { server?: string; position?: [number, number] } {
    return JSON.parse(readFileSync(this.settingsFile, 'utf8'));
  }
  set settings(settings) {
    writeFileSync(this.settingsFile, JSON.stringify(settings));
  }

  start(server?: string) {
    const env = { ...process.env, MOMO_DESKTOP_DATA: this.folder, MOMO_DESKTOP_SERVER: server };
    if (!server) delete env.MOMO_DESKTOP_SERVER;
    const app = spawn(binary, { env, stdio: ['ignore', 'inherit', 'inherit'] });
    const windows = () => windowsOf(app.pid!);
    const started = {
      process: app,
      pet: () => windows().find(({ width, height }) => width === 400 && height === 720),
      // The one with the pages that come with the app.
      setup: () => windows().find(({ width }) => width === 440),
      chat: () => windows().find(({ width }) => width === 1100),
      async stop() {
        if (app.exitCode !== null || app.signalCode) return;
        app.kill();
        await once(app, 'exit');
      }
    };
    this.apps.push(started);
    return started;
  }

  async clean() {
    for (const app of this.apps) await app.stop();
    rmSync(this.folder, { recursive: true });
    for (const path of traces()) if (!this.before.has(path)) rmSync(path, { recursive: true, force: true });
  }
}
