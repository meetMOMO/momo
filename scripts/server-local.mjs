import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { parseEnv } from 'node:util';
import { childEnv } from './dev/child-env.mjs';
import { fakeChat, fakeDigest } from './fake-chat.mjs';
import { root } from './workspace.mjs';

// Runs the server profile on this machine (MOMO-US-401) beside the developer stack, never in its place: it has its own
// Compose project, database and ports. The programs run straight from the build, so no image is built or replaced.
//   pnpm server:local                  with the models in deploy/server/.env
//   pnpm server:local --fake           with stand-in models, nothing leaves this machine
//   pnpm server:local account <name>   opens an account while it runs
//   pnpm server:local operator <name>  opens a console account, or gives it a new password. `duty` or `admin` may follow
//   pnpm server:local debug <open|close>
//   pnpm server:local reset            deletes its database
const project = 'momo-server-local';
const settings = join(root, 'deploy/server/.env');
const template = join(root, 'deploy/server/.env.example');
// As on a server: plain sound files that can be copied there.
const samples = join(root, 'deploy/server/samples');
const roster = join(root, 'deploy/server/duty/oncall.json');
const port = (name, fallback) => Number(process.env[name] || fallback);
const ports = {
  web: port('MOMO_WEB_PORT', 5190),
  api: port('MOMO_API_PORT', 4890),
  worker: port('MOMO_WORKER_PORT', 4891),
  admin: port('MOMO_ADMIN_WEB_PORT', 5191),
  admin_api: port('MOMO_ADMIN_API_PORT', 4893),
  fake: port('MOMO_FAKE_PORT', 4892)
};

// Something the person at the terminal can put right. Printed as it is, without a stack trace.
class Problem extends Error {}

// Runs a helper to its end. What it prints only matters when it fails.
async function run(command, args, { input, ...options } = {}) {
  const child = spawn(command, args, { cwd: root, stdio: 'pipe', ...options });
  let output = '';
  let printed = '';
  child.stdout.on('data', chunk => ((output += chunk), (printed += chunk)));
  child.stderr.on('data', chunk => (printed += chunk));
  child.stdin.on('error', () => {});
  child.stdin.end(input);
  const [code] = await once(child, 'close');
  if (code !== 0) throw Object.assign(new Error(`${command} ${args[0]} failed`), { printed: printed.trim() });
  return output;
}
// `stage` says in words what is being done. The helper's own output follows only for whoever looks into a failure.
async function step(stage, work) {
  console.log(`${stage}…`);
  return work().catch(error => {
    throw new Problem(`${stage}没有成功。下面是详细信息：\n${error.printed || error.message}`);
  });
}

// The database is published on this machine only, on a port Docker picks.
const compose = (...args) =>
  run('docker', ['compose', '-p', project, '-f', 'compose.yaml', '-f', '-', ...args], {
    input: JSON.stringify({ services: { postgres: { ports: ['127.0.0.1::5432'] } } })
  });
const psql = statement =>
  compose(
    'exec',
    '-T',
    'postgres',
    'psql',
    '-XAtq',
    '-v',
    'ON_ERROR_STOP=1',
    '-U',
    'postgres',
    '-d',
    'momo',
    '-c',
    statement
  );
const needDocker = () =>
  run('docker', ['info']).catch(() => {
    throw new Problem('连不上 Docker。请先打开 Docker Desktop，等它启动好再运行一次。');
  });
async function database(role) {
  const address = (await compose('port', 'postgres', '5432')).trim();
  return `postgres://momo_${role}:local-${role}@${address}/momo?application_name=${project}`;
}

const free = number =>
  new Promise(resolve => {
    const probe = createServer().once('error', () => resolve(false));
    probe.listen(number, '127.0.0.1', () => probe.close(() => resolve(true)));
  });
// Before anything is touched. A second run would otherwise stop the first one's database on its way out.
async function needPorts(names) {
  for (const name of names)
    if (!(await free(ports[name])))
      throw new Problem(
        `端口 ${ports[name]} 已经被占用。如果另一个终端里还开着 pnpm server:local，请先在那里按 Ctrl+C。\n` +
          `不是的话，换一个端口再运行，例如 ${name === 'admin' ? 'MOMO_ADMIN_WEB' : `MOMO_${name.toUpperCase()}`}_PORT=${ports[name] + 100} pnpm server:local。`
      );
}

// The same on every start, so that a restart does not log anyone out. It only signs logins on this machine.
const localKey = () => createHash('sha256').update(`${project}\n${root}`).digest('hex');
function readSettings() {
  const example = readFileSync(template, 'utf8');
  if (!existsSync(settings)) {
    const key = `MOMO_SESSION_KEY=${randomBytes(32).toString('hex')}`;
    writeFileSync(settings, example.replace(/^MOMO_SESSION_KEY=$/m, key), { mode: 0o600 });
    throw new Problem(
      `已生成设置文件 ${settings}（不会进仓库）。填好百炼的回复地址和密钥，核对自托管千问和语音识别的地址后再运行一次。\n` +
        '想先看看界面，运行 pnpm server:local --fake，不需要密钥。'
    );
  }
  // A setting the template gained later counts with the value it has there.
  // Except how long the model stays loaded: for good suits a server, not someone's own computer.
  const chosen = {
    ...parseEnv(example),
    MOMO_OLLAMA_KEEP_ALIVE: '30m',
    ...parseEnv(readFileSync(settings, 'utf8'))
  };
  if (!chosen.MOMO_SESSION_KEY.trim()) {
    console.log('MOMO_SESSION_KEY 还没填，这次先用只在本机有效的密钥。部署到服务器前要填。');
    chosen.MOMO_SESSION_KEY = localKey();
  }
  return chosen;
}
const fakeSettings = () => ({
  MOMO_SESSION_KEY: localKey(),
  MOMO_REPLY_BASE_URL: `http://127.0.0.1:${ports.fake}/v1`,
  MOMO_REPLY_API_KEY: 'stand-in',
  MOMO_REPLY_MODEL: 'stand-in',
  MOMO_SAFETY_PROVIDER: 'local',
  MOMO_SAFETY_BASE_URL: `http://127.0.0.1:${ports.fake}`,
  MOMO_SAFETY_MODEL: 'stand-in',
  MOMO_OLLAMA_DIGEST: fakeDigest,
  MOMO_SUPPORT_REGION: 'CN',
  MOMO_SKILLS: 'on'
});
// The API would refuse the same settings later, after the database and the page have been prepared.
async function checkSettings(chosen) {
  const { loadConfig } = await import('../apps/api/dist/config.js');
  try {
    loadConfig({ ...chosen, MOMO_PROFILE: 'server', DATABASE_URL: 'unset' });
  } catch (error) {
    if (!error.problems) throw error;
    const list = error.problems.map(problem => `- ${problem}`).join('\n');
    throw new Problem(`设置还没填好：\n${list}\n请改好 ${settings}，再运行一次。`);
  }
}

async function ready(url, signal) {
  for (let attempt = 0; attempt < 120; attempt++) {
    signal.throwIfAborted();
    const up = await fetch(url, { signal: AbortSignal.timeout(1000) }).then(
      response => response.ok,
      () => false
    );
    if (up) return;
    await delay(250, undefined, { signal });
  }
  throw new Problem(`等了 30 秒，${url} 还没有准备好。原因请看上面的日志。`);
}

async function start(fake) {
  const chosen = fake ? fakeSettings() : readSettings();
  await needPorts(['web', 'api', 'worker', 'admin', 'admin_api', ...(fake ? ['fake'] : [])]);
  await needDocker();
  // Aborted by Ctrl+C, or with the Problem that ended the run.
  const stopping = new AbortController();
  const { signal } = stopping;
  for (const event of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(event, () => stopping.abort());
  const children = [];
  // Each program has its own process group, so that pnpm's children end with it.
  const launch = (name, command, args, env) => {
    const child = spawn(command, args, { cwd: root, env, detached: true, stdio: ['ignore', 'inherit', 'inherit'] });
    const ended = () => stopping.abort(new Problem(`${name}自己停了，所以全部停下。原因请看上面的日志。`));
    child.once('error', ended);
    child.once('exit', ended);
    children.push(child);
  };
  let models;
  let prepared = false;
  try {
    const nx = (...args) => run('pnpm', ['exec', 'nx', ...args]);
    const programs = ['api', 'worker', 'admin-api'].map(name => `@meetmomo/momo-${name}`);
    await step('正在编译', () => nx('run-many', '-t', 'build', `--projects=${programs}`));
    await checkSettings(chosen);
    await step('正在生成网页', async () => {
      await nx('run', '@meetmomo/momo-web:build-server');
      await nx('run', '@meetmomo/momo-admin:build');
    });
    signal.throwIfAborted();
    prepared = true;
    await step('正在准备数据库（第一次要下载，可能要几分钟）', async () => {
      await compose('up', '-d', '--wait', 'postgres');
      await compose('run', '--rm', '--no-deps', '-T', 'roles');
      await run('pnpm', ['--dir', 'packages/database', 'exec', 'drizzle-kit', 'migrate'], {
        env: { ...childEnv(), DATABASE_URL: await database('migrate') }
      });
      await psql(`select admin.set_service_key('${localKey()}')`);
    });
    signal.throwIfAborted();
    if (fake) models = await fakeChat(ports.fake);
    // Nothing here listens beyond this machine. Only the API gets the keys. The worker learns where our own model is.
    const own = [
      'MOMO_SAFETY_BASE_URL',
      'MOMO_SAFETY_MODEL',
      'MOMO_EXTRACT_MODEL',
      'MOMO_EXTRACT_TIMEOUT_MS',
      'MOMO_OLLAMA_KEEP_ALIVE',
      'MOMO_UNDERSTAND_TRIAL'
    ];
    const base = { PATH: process.env.PATH, MOMO_PROFILE: 'server', LISTEN_HOST: '127.0.0.1' };
    launch('接口', process.execPath, ['apps/api/dist/index.js'], {
      ...chosen,
      ...base,
      DATABASE_URL: await database('api'),
      PORT: String(ports.api),
      MOMO_VOICE_SAMPLES: samples
    });
    launch('后台任务', process.execPath, ['apps/worker/dist/index.js'], {
      ...Object.fromEntries(own.filter(name => chosen[name]).map(name => [name, chosen[name]])),
      ...base,
      DATABASE_URL: await database('worker'),
      PORT: String(ports.worker)
    });
    // The console starts the notices by itself here: the roster names the console inside a server's own network.
    const duty = ['MOMO_ADMIN_NOTIFY_URL', 'MOMO_ADMIN_NOTIFY_KIND', 'MOMO_ADMIN_PRICES'];
    launch('后台接口', process.execPath, ['apps/admin-api/dist/index.js'], {
      ...Object.fromEntries(duty.filter(name => chosen[name]).map(name => [name, chosen[name]])),
      ...base,
      DATABASE_URL: await database('console'),
      PORT: String(ports.admin_api),
      MOMO_ADMIN_ORIGIN: `http://127.0.0.1:${ports.admin}`,
      MOMO_ADMIN_ONCALL_KEY: localKey(),
      MOMO_ONCALL_PLAN: roster
    });
    launch(
      '后台网页',
      'pnpm',
      ['--dir', 'apps/admin', 'exec', 'vite', 'preview', '--port', String(ports.admin), '--strictPort'],
      { ...childEnv(), MOMO_ADMIN_API_PORT: String(ports.admin_api) }
    );
    const preview = ['vite', 'preview', '--mode', 'server', '--host', '127.0.0.1', '--port', String(ports.web)];
    launch('网页', 'pnpm', ['--dir', 'apps/web', 'exec', ...preview, '--strictPort', '--bypass-lock'], {
      ...childEnv(),
      MOMO_API_PORT: String(ports.api)
    });
    await ready(`http://127.0.0.1:${ports.api}/health/ready`, signal);
    await ready(`http://127.0.0.1:${ports.worker}/health/ready`, signal);
    await ready(`http://127.0.0.1:${ports.admin_api}/health/ready`, signal);
    await ready(`http://127.0.0.1:${ports.web}/`, signal);
    await ready(`http://127.0.0.1:${ports.admin}/admin/`, signal);
    console.log(`
Momo 服务器模式已在本机启动${fake ? '，用的是演示模型，不会调用外部服务' : ''}。只用虚构资料。
  网页    http://127.0.0.1:${ports.web}
  后台    http://127.0.0.1:${ports.admin}/admin/
  开账号  在另一个终端运行 pnpm server:local account <账号名>，后台账号用 pnpm server:local operator <账号名>
  停止    在这里按 Ctrl+C，数据会保留。删掉数据用 pnpm server:local reset
`);
    // As long as a timer can be.
    await delay(2 ** 31 - 1, undefined, { signal });
  } catch (error) {
    // Ctrl+C also ends whatever helper was running, so that failure is not worth a word.
    if (!signal.aborted) throw error;
    if (signal.reason instanceof Problem) throw signal.reason;
  } finally {
    stopping.abort();
    models?.close();
    children.forEach(end);
    if (prepared) await compose('stop', 'postgres').catch(() => {});
  }
  console.log('\n已停止。账号和对话还在，下次运行接着用。');
}
function end({ exitCode, pid }) {
  if (exitCode !== null || !pid) return;
  try {
    process.kill(-pid, 'SIGTERM');
  } catch (error) {
    if (error.code !== 'ESRCH') console.warn(error.message);
  }
}

async function openAccount(name) {
  await needDocker();
  const address = await database('api').catch(() => {
    throw new Problem('服务没有在运行。请先在另一个终端运行 pnpm server:local，看到网址以后再开账号。');
  });
  // The command explains itself, whichever way it ends.
  const child = spawn(process.execPath, ['apps/api/dist/accounts.js', 'create', name], {
    cwd: root,
    env: { PATH: process.env.PATH, DATABASE_URL: address },
    stdio: 'inherit'
  });
  [process.exitCode] = await once(child, 'exit');
}

const running = work =>
  work().catch(error => {
    if (error instanceof Problem) throw error;
    throw new Problem('服务没有在运行。请先在另一个终端运行 pnpm server:local，看到网址以后再来。');
  });
// On a server the password is typed (momo.sh). Here it is made up, like that of a chat account.
async function openOperator(name, role) {
  if (!/^[a-z0-9_-]{1,32}$/.test(name))
    throw new Problem('后台账号名只能用小写字母、数字、下划线和短横线，最长 32 位。');
  await needDocker();
  const password = randomBytes(12).toString('base64url');
  await running(async () => {
    const kept = await run(process.execPath, ['apps/admin-api/dist/operator-key.js', name], { input: password });
    const [salt, key] = kept.trim().split(' ');
    await psql(`select admin.save_operator('${name}','${role}','${salt}','${key}')`);
  });
  console.log(`后台账号 ${name} 可以用了。口令：${password}（只显示这一次）`);
}
async function setDebug(on) {
  await needDocker();
  await running(() => psql(`select admin.set_switch('debug',${on})`));
  console.log(on ? '调试开关已打开，后台可以看聊天、重置口令。' : '调试开关已关闭。');
}

async function reset() {
  await needDocker();
  if (!(await free(ports.api)))
    throw new Problem(`端口 ${ports.api} 有程序在用，试跑可能还开着。请先在那个终端按 Ctrl+C，再删除数据。`);
  await compose('down', '-v');
  console.log('已删除试跑用的数据库，里面的账号和对话都没有了。');
}

const [command, name, ...rest] = process.argv.slice(2);
try {
  if (command === 'account' && name && !rest.length) await openAccount(name);
  else if (command === 'operator' && name && !rest[1] && ['duty', 'admin', undefined].includes(rest[0]))
    await openOperator(name, rest[0] ?? 'admin');
  else if (command === 'debug' && ['open', 'close'].includes(name) && !rest.length) await setDebug(name === 'open');
  else if (command === 'reset' && !name) await reset();
  else if (command === undefined || (command === '--fake' && !name)) await start(command === '--fake');
  else
    throw new Problem(
      '用法：pnpm server:local [--fake | account <账号名> | operator <账号名> [duty|admin] | debug <open|close> | reset]'
    );
} catch (error) {
  process.exitCode = 1;
  console.error(error instanceof Problem ? error.message : error);
}
