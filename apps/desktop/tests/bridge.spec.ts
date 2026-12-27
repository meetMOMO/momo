import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, test, vi } from 'vitest';

// The script as the app puts it into the pet page: a plain one, not a module.
const script = readFileSync(new URL('../dist/bridge.js', import.meta.url), 'utf8');
function page(frame = false) {
  const invoke = vi.fn(() => Promise.reject('not allowed'));
  const window: any = { __TAURI_INTERNALS__: { invoke } };
  runInNewContext(script, { window, top: frame ? {} : window });
  return { invoke, window };
}

test('MOMO-US-608: each function of the shell is one command', () => {
  const { invoke, window } = page();
  const { solid, grab, openChat, menu, ...more } = window.momoShell;
  expect(more).toEqual({});
  // None of them answers, not even with the error of a refused command.
  expect([solid(true), solid(false), grab(), openChat(), menu()]).toEqual(Array(5).fill(undefined));
  expect(invoke.mock.calls).toEqual([
    ['solid', { solid: true }],
    ['solid', { solid: false }],
    ['grab', undefined],
    ['open_chat', undefined],
    ['menu', undefined]
  ]);
});

test('MOMO-US-608: the page cannot replace the shell, and a frame does not get it', () => {
  const { window } = page();
  expect(Object.isFrozen(window.momoShell)).toBe(true);
  expect(Object.getOwnPropertyDescriptor(window, 'momoShell')).toMatchObject({ writable: false, configurable: false });
  expect(page(true).window.momoShell).toBeUndefined();
});
