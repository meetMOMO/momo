// The part of the server drill about recordings (MOMO-US-405 AC4). They take the whole way, through the proxy and the API
// to a stand-in for our own recogniser. Then everything the server wrote is searched for them: the logs, what each
// container wrote, the database and its files. One sentence is sent as a message, and another voice is left in three
// places on purpose. That nothing else is found only means something because those are. It runs on a server that is
// already deployed.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fakeReply } from './fake-chat.mjs';
import { fates, rate, recording, sentence, voice } from './fake-ears.mjs';
import { call, change, compose, docker, place, say, signIn, sql, step, until, works } from './server-drill-tools.mjs';
import { columns, files, search, soundFiles, soundOf, unpaged, wav, wordsOf } from './trace-search.mjs';

const ears = 'http://127.0.0.1:4893';
const services = ['postgres', 'api', 'worker', 'admin', 'web'];
// Those a recording or its text passes through. What PostgreSQL writes is no surprise, it is searched instead.
const programs = ['api', 'worker', 'web'];
const wordsAfter = {
  discarded: '没有发出去的文字',
  sent: '发出去的文字',
  refused: '识别失败的文字',
  garbled: '识别答复坏掉的文字',
  cancelled: '识别时取消的文字'
};
const planted = '/tmp/momo-drill.wav';
// In memory, so it is no change itself.
const since = '/dev/shm/since';

const read = (args, input) =>
  docker(args, { input, encoding: null, maxBuffer: 1 << 30, stdio: ['pipe', 'pipe', 'pipe'] });
const lines = bytes => bytes.toString().split('\n').filter(Boolean);
function logOf(container) {
  const { status, stdout, stderr } = spawnSync('docker', ['logs', container], { maxBuffer: 1 << 30 });
  assert.equal(status, 0, 'docker logs');
  return Buffer.concat([stdout, stderr]);
}
// What a container wrote beside its image, and the folders and volumes it may write to.
function* written(container, copies) {
  const [{ Mounts }] = JSON.parse(docker(['inspect', container]));
  const inside = (path, folder) => path.startsWith(`${folder}/`);
  const changes = lines(read(['diff', container]))
    .filter(line => !line.startsWith('D'))
    .map(line => line.slice(2));
  const own = changes.filter(
    path =>
      !changes.some(other => inside(other, path)) &&
      !Mounts.some(({ Destination }) => path === Destination || inside(path, Destination))
  );
  for (const path of [...own, ...Mounts.filter(({ RW }) => RW).map(({ Destination }) => Destination)]) {
    const copy = mkdtempSync(join(copies, 'of-'));
    read(['cp', `${container}:${path}`, copy]);
    for (const file of files(copy)) yield [join(dirname(path), relative(copy, file)), readFileSync(file)];
    rmSync(copy, { recursive: true });
  }
}

export async function traceDrill({ version }) {
  step('405.4 · 没发出去、取消和识别失败的录音，声音和文字在日志、磁盘和数据库里都找不到，故意留下的找得到');
  change('MOMO_ASR_BASE_URL', ears);
  works('deploy', version);
  const containers = Object.fromEntries(services.map(name => [name, compose('ps', '-q', name).trim()]));
  const { postgres, api } = containers;
  const cookie = await signIn('recorded', /口令：([^（\s]+)/.exec(works('account', 'recorded').stdout)[1]);
  const { text: made } = await call('/api/local/conversations', { method: 'POST', cookie, body: {} });

  const [spoken, other] = [voice(), voice()];
  const said = Object.fromEntries(fates.map(fate => [fate, sentence(recording(spoken, fate))]));
  const upload = (body, { headers, ...options } = {}) =>
    call('/api/local/transcribe', {
      method: 'POST',
      cookie,
      body,
      headers: { 'Content-Type': 'application/octet-stream', ...headers },
      ...options
    });
  const giveUp = (body, when, options) => {
    const away = new AbortController();
    return Promise.all([
      assert.rejects(
        upload(body, { signal: away.signal, ...options }),
        { name: 'AbortError' },
        '还没取消，请求就结束了'
      ),
      when().then(() => away.abort())
    ]);
  };
  // The stand-in listens inside the container of the API only.
  const ask = (path, body = '') =>
    read(
      ['exec', '-i', api, 'node', '--input-type=module', '-e'].concat(`
        import { buffer } from 'node:stream/consumers';
        const body = await buffer(process.stdin);
        const answer = await fetch('${ears}${path}', body.length ? { method: 'POST', body } : {});
        process.stdout.write(await answer.text());`),
      body
    ).toString();
  const seen = () => JSON.parse(ask('/'));
  const dump = () => read(['exec', postgres, 'pg_dump', '-U', 'postgres', '-d', 'momo']);
  const sizes = () => [
    ...services.map(name => [`${name} 的日志`, logOf(containers[name]).length]),
    ['数据库', dump().length]
  ];
  const changed = (name, from = name === 'api' ? ['/', '/samples'] : ['/']) => {
    const memory = ['(', '-path', '/proc', '-o', '-path', '/sys', '-o', '-path', '/dev', ')', '-prune'];
    const find = ['find', ...from, '-xdev', ...memory, '-o', '-newer', since, '-print'];
    return lines(read(['exec', '-u', 'root', containers[name], ...find])).join(' ');
  };

  for (const name of programs) read(['exec', '-u', 'root', containers[name], 'touch', since]);
  const before = sizes();
  // BusyBox compares whole seconds.
  await delay(1000);
  const answered = await upload(recording(spoken, 'discarded'));
  assert.deepEqual([answered.status, JSON.parse(answered.text)], [200, { text: said.discarded }]);
  assert.equal((await upload(recording(spoken, 'refused'))).status, 503);
  assert.equal((await upload(recording(spoken, 'garbled'))).status, 503);
  await giveUp(recording(spoken, 'cancelled'), () => until(() => seen().waiting === 1, 20, '识别服务没有收到录音'));
  await until(() => seen().left === 1, 20, '取消以后，识别服务还在等');
  // Half of one, and then whoever speaks is gone.
  const whole = recording(spoken, 'discarded');
  const half = { unfinished: true, headers: { 'Content-Length': whole.length } };
  await giveUp(whole.subarray(0, whole.length / 2), () => delay(1000), half);
  assert.equal(seen().heard, 4);
  // Everything that is wrong, in one go.
  const problems = [];
  // For what no search can recognise: 90 seconds take twice as much even in the smallest format for speech.
  const grown = sizes().map(([name, size], i) => [name, size - before[i][1]]);
  if (grown.reduce((sum, [, more]) => sum + more, 0) >= 32 * 1024)
    problems.push(`- 多出来的装得下一段录音，按字节：${grown.map(([name, more]) => `${name} ${more}`).join('，')}`);

  const { text } = JSON.parse((await upload(recording(spoken, 'sent'))).text);
  assert.equal(text, said.sent);
  assert.equal(await say(cookie, JSON.parse(made).id, text), fakeReply);
  // A file that was there for a moment leaves its folder changed.
  for (const name of programs) {
    const paths = changed(name);
    if (paths) problems.push(`- ${name} 的容器里写过文件：${paths}`);
  }

  const note = { text: sentence(recording(other)), sound: wav(other, rate, 0.5).toString('base64') };
  ask('/say', JSON.stringify(note));
  read(['exec', '-i', api, 'sh', '-c', `cat >${planted}`], wav(other, 24_000));
  read(
    ['exec', '-i', postgres, 'psql', '-Xq', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'momo', '-f', '-'],
    `create table drill_trace as select decode('${recording(other, 'sent', 1).toString('hex')}','hex') as sound;`
  );
  for (const name of ['worker', 'web']) read(['exec', containers[name], 'touch', planted]);
  for (const name of programs) assert.ok(changed(name).includes(planted), `${name} 的容器里，故意写的文件没有找到`);

  const [sound, otherSound, otherWords] = ['录音的声音', '故意留下的声音', '故意留下的文字'];
  const needles = [
    ...soundOf(spoken, sound),
    ...fates.flatMap(fate => wordsOf(said[fate], wordsAfter[fate])),
    ...soundOf(other, otherSound),
    ...wordsOf(note.text, otherWords),
    ...soundFiles
  ];
  const found = new Map();
  const look = (where, bytes) => {
    for (const [what, how] of search(needles, bytes)) found.set(`${where}：${what}`, how);
  };
  for (const [name, bytes] of columns(dump())) look(`数据库 ${name}`, bytes);
  // Which table a file belongs to. What is too long for a row lies in a table of its own.
  const tables = Object.fromEntries(
    lines(
      sql(`select pg_relation_filepath(c.oid),coalesce(t.relname,c.relname) from pg_class c
        left join pg_class t on t.reltoastrelid=c.oid where pg_relation_filepath(c.oid) is not null`)
    ).map(line => line.split('|'))
  );
  // Stopped, so that everything is on the disk and nothing changes while it is copied.
  compose('stop');
  const copies = mkdtempSync(join(tmpdir(), 'momo-trace-'));
  try {
    for (const name of services) {
      look(`${name} 的日志`, logOf(containers[name]));
      for (const [path, bytes] of written(containers[name], copies)) {
        const [, table] = /\/((?:base\/\d+|global)\/\d+)[^/]*$/.exec(path) ?? [];
        if (/\/pg_wal\/[0-9A-F]{24}$/.test(path)) look('数据库的预写日志', unpaged(bytes));
        else look(tables[table] ? `数据库文件 ${tables[table]}` : `${name} ${path}`, bytes);
      }
    }
  } finally {
    rmSync(copies, { recursive: true, force: true });
  }
  // The folder of momo.sh. What the API may write to is above already, and maybe nobody else can read it.
  for (const file of files(place, join(place, 'samples')))
    look(`服务器目录 ${relative(place, file)}`, readFileSync(file));
  const expected = [
    `数据库 public.turns.input：${wordsAfter.sent}`,
    `数据库文件 turns：${wordsAfter.sent}`,
    `数据库的预写日志：${wordsAfter.sent}`,
    `数据库 public.drill_trace.sound：${otherSound}`,
    `数据库文件 drill_trace：${otherSound}`,
    `数据库的预写日志：${otherSound}`,
    ...[otherSound, otherWords, '声音文件'].map(what => `api 的日志：${what}`),
    ...[otherSound, '声音文件'].map(what => `api ${planted}：${what}`)
  ];
  // PostgreSQL keeps samples of each column for its planner, and takes them whenever it gets to it.
  const allowed = [...expected, `数据库文件 pg_statistic：${wordsAfter.sent}`];
  problems.push(
    ...[...found].filter(([what]) => !allowed.includes(what)).map(([what, how]) => `- 不该有：${what}（${how}）`),
    ...expected.filter(what => !found.has(what)).map(what => `- 应该有，没有找到：${what}`)
  );
  assert.ok(!problems.length, `查录音的痕迹，结果不对：\n${problems.join('\n')}`);

  change('MOMO_ASR_BASE_URL', '');
  works('deploy', version);
  sql('drop table drill_trace');
}
