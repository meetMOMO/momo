import { expect, test } from 'vitest';
import { lanes, seats, sourceOf } from '../dist/limit.js';

const settled = () => new Promise(resolve => setImmediate(resolve));
function work() {
  const started: string[] = [];
  const end = new Map<string, () => void>();
  return {
    started,
    end: (name: string) => end.get(name)!(),
    of: (name: string) => () => {
      started.push(name);
      return new Promise<string>(resolve => end.set(name, () => resolve(name)));
    }
  };
}

test('001.19 · 一个账号同时只占几个位置，多出来的按先后等，别的账号不受影响', async () => {
  const run = lanes(
    () => {
      throw new Error('busy');
    },
    2,
    2
  );
  const { started, end, of } = work();
  const all = ['1', '2', '3', '4'].map(name => run('ada', of(name)));
  await expect(run('ada', of('5'))).rejects.toThrow('busy');
  const other = run('bob', of('b'));
  await settled();
  expect(started).toEqual(['1', '2', 'b']);
  end('2');
  expect(await all[1]).toBe('2');
  await settled();
  expect(started).toEqual(['1', '2', 'b', '3']);
  for (const name of ['1', '3', 'b']) end(name);
  await settled();
  expect(started).toEqual(['1', '2', 'b', '3', '4']);
  end('4');
  expect(await Promise.all([...all, other])).toEqual(['1', '2', '3', '4', 'b']);
});

test('001.19 · 做到一半出错，位置照样让出来', async () => {
  const run = lanes(
    () => {
      throw new Error('busy');
    },
    1,
    1
  );
  const first = run('ada', async () => {
    throw new Error('broken');
  });
  const second = run('ada', async () => 'next');
  await expect(first).rejects.toThrow('broken');
  expect(await second).toBe('next');
  for (let i = 0; i < 3; i++) await expect(run('ada', async () => i)).resolves.toBe(i);
});

test('001.19 · 一直开着的连接每个账号有上限，合起来也有，关掉一个才多一个', () => {
  const enter = seats(
    () => {
      throw new Error('busy');
    },
    2,
    3
  );
  const leave = enter('ada');
  enter('ada');
  expect(() => enter('ada')).toThrow('busy');
  enter('bob');
  // All together are taken, also for somebody new.
  expect(() => enter('eve')).toThrow('busy');
  // Told twice, as by a page that goes away while its connection ends: that is still one place.
  leave();
  leave();
  enter('eve');
  expect(() => enter('bob')).toThrow('busy');
});

test('404.9 · 来源按代理看到的地址算，自己写的不算；一户的 IPv6 算一个', () => {
  expect(sourceOf('198.51.100.9, 203.0.113.1')).toBe('203.0.113.1');
  expect(sourceOf('::ffff:203.0.113.1')).toBe('203.0.113.1');
  expect(sourceOf('2001:db8:1:2:3:4:5:6')).toBe(sourceOf('2001:db8:1:2::9'));
  expect(sourceOf('2001:db8:1:2::1')).not.toBe(sourceOf('2001:db8:1:3::1'));
  // The console counts a whole network (MOMO-US-501).
  expect(sourceOf('2001:db8:1:2::1', 3)).toBe(sourceOf('2001:db8:1:3::1', 3));
  expect(sourceOf('2001:db8:1::1', 3)).not.toBe(sourceOf('2001:db8:2::1', 3));
  expect(sourceOf('203.0.113.1', 3)).toBe('203.0.113.1');
  for (const unclear of [undefined, '', 'somewhere']) expect(sourceOf(unclear)).toBe('unknown');
});
