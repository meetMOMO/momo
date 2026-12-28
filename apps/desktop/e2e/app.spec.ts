import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, describe, test } from 'node:test';
import { hasKeyboard, Home, visit } from './app.ts';
import { Stub, until } from './stub.ts';

// The real app with a stand-in for the server (MOMO-US-608). It opens windows on this display for some seconds.

const pet = '/local/pet';
const chat = '/local';

describe('the pet', () => {
  const stub = new Stub();
  const home = new Home();
  let server: string;
  let app: ReturnType<Home['start']>;
  before(async () => {
    server = `http://127.0.0.1:${await stub.listen()}/local`;
    // On a display that is not there any more.
    home.settings = { position: [99_999, 99_999] };
    app = home.start(server);
  });
  after(async () => {
    await home.clean();
    await stub.close();
  });

  test('is a small window above the others', async () => {
    const window = await until('the pet', app.pet);
    assert.ok(window.layer > 0, 'it is not on top');
    assert.equal(app.setup(), undefined);
    assert.equal(hasKeyboard(app.process.pid!), false);
  });

  test('gives its page the four functions and no more', async () => {
    const seen = await stub.in(pet, () => ({
      shell: Object.entries(window.momoShell!).map(([name, value]) => [name, typeof value]),
      frozen: Object.isFrozen(window.momoShell),
      voice: typeof navigator.mediaDevices?.getUserMedia
    }));
    assert.deepEqual(seen, {
      shell: ['solid', 'grab', 'openChat', 'menu'].map(name => [name, 'function']),
      frozen: true,
      voice: 'function'
    });
  });

  test('draws and speaks without a click', async () => {
    const seen = await stub.in(pet, async () => {
      let frames = 0;
      requestAnimationFrame(function next() {
        frames += 1;
        requestAnimationFrame(next);
      });
      const audio = new AudioContext();
      await new Promise(done => setTimeout(done, 500));
      return { frames, webgl: !!document.createElement('canvas').getContext('webgl2'), audio: audio.state };
    });
    assert.ok(seen.frames > 10 && seen.webgl, JSON.stringify(seen));
    assert.equal(seen.audio, 'running');
  });

  // How the page reads a reply aloud here, see useSpeech in apps/web/src/channels.tsx.
  test('plays a sound from memory without a click', async () => {
    const heard = await stub.in(pet, async () => {
      // A quarter of a second of silence, 8 kHz with one byte each.
      const head = new DataView(new ArrayBuffer(44));
      const words = { 0: 'RIFF', 8: 'WAVE', 12: 'fmt ', 36: 'data' };
      for (const [at, word] of Object.entries(words))
        [...word].forEach((letter, i) => head.setUint8(Number(at) + i, letter.charCodeAt(0)));
      for (const [at, value] of [
        [4, 2036],
        [16, 16],
        [24, 8000],
        [28, 8000],
        [40, 2000]
      ] as const)
        head.setUint32(at, value, true);
      for (const [at, value] of [
        [20, 1],
        [22, 1],
        [32, 1],
        [34, 8]
      ] as const)
        head.setUint16(at, value, true);
      const sound = new Blob([head, new Uint8Array(2000).fill(128)], { type: 'audio/wav' });
      const audio = new Audio(URL.createObjectURL(sound));
      const ended = new Promise(done => (audio.onended = done));
      await audio.play();
      await ended;
      return audio.currentTime;
    });
    assert.ok(heard > 0.2, String(heard));
  });

  const calls = [
    ...['current_server', 'use_server', 'try_again', 'something'],
    ...[
      'app|version',
      'event|listen',
      'event|emit',
      'window|close',
      'window|set_position',
      'webview|create_webview_window'
    ]
      .concat(['menu|new', 'tray|new', 'path|resolve_directory', 'image|new', 'resources|close'])
      .map(command => `plugin:${command}`)
  ];
  const allowed = (page: string, commands: string[]) =>
    stub.in(
      page,
      async commands => {
        const { invoke } = window.__TAURI_INTERNALS__;
        const answers = await Promise.all(
          commands.map(command => invoke(command, { address: 'https://example.com', solid: false }).catch(String))
        );
        // An error that says something else comes from the command itself.
        return commands.filter((_, i) => !/not allowed/.test(String(answers[i])));
      },
      commands
    );
  test('lets its page call nothing else', async () => {
    assert.deepEqual(await allowed(pet, calls), []);
    assert.deepEqual(await allowed(pet, ['solid']), ['solid']);
  });

  test('tells where the pointer is while clicks go through it', async () => {
    const { x, y } = app.pet()!;
    await stub.in(pet, () => {
      const told: unknown[] = [];
      Object.assign(window, { told });
      window.addEventListener('momo-pointer', event => told.push((event as CustomEvent).detail));
    });
    visit([x + 100, y + 200], [x + 150, y + 300], [x - 50, y + 300]);
    const told = await stub.in(pet, () => (window as unknown as { told: ({ x: number; y: number } | null)[] }).told);
    const near = (toX: number, toY: number) => told.some(at => at && Math.hypot(at.x - toX, at.y - toY) < 3);
    assert.ok(near(100, 200) && near(150, 300), JSON.stringify(told));
    assert.ok(told.includes(null), 'it did not say that the pointer has left');
  });

  test('opens the chat once, without the functions of the pet', async () => {
    await stub.in(pet, () => window.momoShell!.openChat());
    await until('the chat', app.chat);
    assert.equal(await stub.in(chat, () => typeof window.momoShell), 'undefined');
    assert.deepEqual(await allowed(chat, [...calls, 'solid', 'grab', 'open_chat', 'menu']), []);
    await stub.in(pet, () => window.momoShell!.openChat());
    await stub.in(pet, () => new Promise(done => setTimeout(done, 500)));
    assert.equal(stub.visits.filter(({ path }) => path === chat).length, 1);
  });

  test('shares the login, the storage and the messages of the chat', async () => {
    await stub.in(pet, () => {
      const heard: unknown[] = [];
      Object.assign(window, { heard });
      new BroadcastChannel('account').onmessage = event => heard.push(event.data);
      window.addEventListener('storage', event => heard.push(event.key));
    });
    await stub.in(chat, async () => {
      await fetch('/login');
      localStorage.setItem('language', 'zh-CN');
      new BroadcastChannel('account').postMessage('login');
    });
    await stub.in(pet, () => fetch('/local/me'));
    assert.equal(stub.visits.at(-1)!.cookie, 'session=momo');
    const heard = () => stub.in(pet, () => (window as unknown as { heard: unknown[] }).heard);
    await until('both messages', async () => (await heard()).length === 2);
  });

  test('stays on its server', async () => {
    const foreign = `${server.replace('127.0.0.1', 'localhost')}/foreign`;
    const opened = await stub.in(
      pet,
      async foreign => {
        location.href = foreign;
        const frame = document.body.appendChild(document.createElement('iframe'));
        frame.src = foreign;
        const opened = window.open(foreign);
        await new Promise(done => setTimeout(done, 500));
        return !!opened;
      },
      foreign
    );
    assert.equal(opened, false);
    assert.deepEqual(
      stub.visits.filter(({ path }) => path === '/local/foreign'),
      []
    );
  });

  test('gives frames nothing', async () => {
    await stub.in(pet, () => void (document.body.appendChild(document.createElement('iframe')).src = '/local/inside'));
    const inside = await stub.in('/local/inside frame', () => [
      typeof window.momoShell,
      typeof window.__TAURI_INTERNALS__?.invoke
    ]);
    assert.deepEqual(inside, ['undefined', 'undefined']);
  });

  test('opens a page of its server in the chat window', async () => {
    await stub.in(pet, () => void window.open('/local/labels'));
    assert.equal(await stub.in('/local/labels', () => typeof window.momoShell), 'undefined');
    assert.ok(app.chat());
  });

  test('runs once', async () => {
    const second = home.start(server);
    const [code] = await once(second.process, 'exit');
    assert.equal(code, 0);
    assert.ok(app.pet());
  });

  test('comes back to where it was', async () => {
    const { x, y } = app.pet()!;
    await until('the saved position', () => home.settings.position?.[0] === x && home.settings.position[1] === y);
    const saved: [number, number] = [x - 200, y - 100];
    await app.stop();
    home.settings = { ...home.settings, position: saved };
    app = home.start(server);
    await until('the pet at its place', () => app.pet()?.x === saved[0] && app.pet()!.y === saved[1]);
  });
});

describe('without a server', () => {
  const home = new Home();
  after(() => home.clean());

  test('it asks for the address', async () => {
    const app = home.start();
    await until('the question', app.setup);
    assert.equal(app.pet(), undefined);
    await app.stop();
  });

  test('it says so, and the pet comes once the server is there', async () => {
    const stub = new Stub();
    const port = await stub.listen();
    await stub.close();
    const app = home.start(`http://127.0.0.1:${port}/local`);
    await until('the error page', app.setup);
    assert.equal(hasKeyboard(app.process.pid!), false);
    assert.equal(app.pet(), undefined);

    const proxy = new Stub();
    proxy.away = true;
    await proxy.listen(port);
    await until('another try', () => proxy.visits.length);
    await new Promise(next => setTimeout(next, 500));
    assert.ok(app.setup());
    assert.equal(app.pet(), undefined);

    proxy.away = false;
    await until('the pet', app.pet);
    await until('the end of the error page', () => !app.setup());
    await app.stop();
    await proxy.close();
  });
});
