import { test } from 'node:test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { deviceLab } from '../../api/tests/device-lab.ts';

// The watch app's own code against the real server, with reading aloud (MOMO-US-606), and signed in
// by the phone (MOMO-US-609). It takes Swift, so a Mac.
const core = new URL('../../watch/Core/', import.meta.url);
test(
  '606 · 609 · 手表的代码连真服务器：登录、说三句、收到三条回复、念出来、退出；用手机给的码也能登录',
  { skip: process.platform !== 'darwin' },
  async t => {
    const { origin, account } = await deviceLab(t);
    const { name, password, phone, speechOn } = await account();
    await speechOn();
    const run = spawn('swift', ['test', '--filter', 'LiveTests'], {
      cwd: core,
      stdio: ['ignore', 'pipe', 'inherit'],
      env: {
        ...process.env,
        MOMO_WATCH_SERVER: origin,
        MOMO_WATCH_USER: name,
        MOMO_WATCH_PASSWORD: password,
        MOMO_WATCH_SPEECH: '1'
      }
    });
    t.after(() => run.kill());
    let said = '';
    run.stdout.on('data', part => (said += part));
    const [code] = await once(run, 'exit');
    assert.equal(code, 0, said);
    assert.match(said, /Test run with 2 tests/);
    // What another of the person's devices sees.
    const { call } = await phone();
    const get = async (path: string) => (await call('GET', path)).json();
    const [place] = (await get('/conversations')).conversations;
    assert.equal(place.name, 'Apple Watch');
    const { replies } = await get(`/conversations/${place.id}/turns`);
    assert.deepEqual(
      replies.map((turn: { input: string }) => turn.input),
      ['你好', '今天下雨了', '晚上吃什么']
    );
    assert.ok(replies.every((turn: { reply: string }) => turn.reply));
    // The watch signed out: only the page's login and this device's are left.
    const logins = await get('/sessions');
    assert.deepEqual(logins.map((login: { client: string }) => login.client).sort(), ['android', 'web']);
  }
);
