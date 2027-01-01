// What the drills of deploy/server share: a folder of its own with momo.sh in it, and a way to talk to what it starts.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:https';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { root } from './workspace.mjs';

export const id = randomUUID().slice(0, 8);
export const project = `momo-server-drill-${id}`;
export const domain = 'momo.localhost';
export const consoleDomain = 'admin.momo.localhost';
export const place = mkdtempSync(join(tmpdir(), 'momo-server-drill-'));
export const docker = (args, options = {}) => execFileSync('docker', args, { cwd: root, encoding: 'utf8', ...options });
export const tag = name => `drill-${id}-${name}`;
export const freePort = () =>
  new Promise(resolve => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
const [http, https] = [await freePort(), await freePort()];

export const env = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  // Bash reads a name differently here than in a plain locale, and servers have either.
  LANG: process.env.MOMO_DRILL_LANG ?? 'en_US.UTF-8',
  COMPOSE_FILE: 'compose.yaml:drill.yaml',
  COMPOSE_PROJECT_NAME: project,
  MOMO_HTTP_PORT: String(http),
  MOMO_HTTPS_PORT: String(https),
  MOMO_SUBNET: `192.168.${100 + Math.floor(Math.random() * 100)}`,
  MOMO_CURL_INSECURE: '1'
};
export function momo(...args) {
  const input = typeof args.at(-1) === 'object' ? args.pop().input : undefined;
  const { status, stdout, stderr } = spawnSync('./momo.sh', args, { cwd: place, env, input, encoding: 'utf8' });
  return { status, stdout, stderr, output: stdout + stderr };
}
export function works(...args) {
  const result = momo(...args);
  assert.equal(result.status, 0, result.output);
  return result;
}
export const compose = (...args) =>
  execFileSync('docker', ['compose', ...args], {
    cwd: place,
    env: { ...env, MOMO_VERSION: readFileSync(join(place, 'state/current'), 'utf8').trim() },
    encoding: 'utf8'
  });
export const sql = statement =>
  compose('exec', '-T', 'postgres', 'psql', '-XAt', '-U', 'postgres', '-d', 'momo', '-c', statement).trim();
export const saved = name => readFileSync(join(place, 'state', name), 'utf8').trim();
export const backups = () => readdirSync(join(place, 'backups')).sort();

// Asks this machine for the domain, as a browser would after looking it up. The certificate is Caddy's own.
// With `unfinished` the body is only the beginning of it, and `signal` is the only end.
export function call(
  path,
  { method = 'GET', body, cookie = '', headers = {}, onData, host = domain, signal, unfinished } = {}
) {
  return new Promise((resolve, reject) => {
    const sent = request(
      {
        host: '127.0.0.1',
        port: https,
        servername: host,
        rejectUnauthorized: false,
        // A connection of its own: a kept one ends whenever the proxy is replaced.
        agent: false,
        signal,
        method,
        path,
        headers: { host, cookie, 'X-Momo': 'chat', 'Content-Type': 'application/json', ...headers }
      },
      response => {
        let text = '';
        response.setEncoding('utf8');
        response.on('data', part => {
          text += part;
          onData?.(text, sent);
        });
        const done = () => resolve({ status: response.statusCode, headers: response.headers, text });
        response.on('end', done);
        response.on('close', done);
      }
    );
    sent.on('error', reject);
    const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
    if (unfinished) sent.write(data);
    else sent.end(data);
  });
}
// The console is under /admin/, whichever address it has.
export const desk = (path, options = {}) =>
  call(`/admin${path}`, { ...options, host: consoleDomain, headers: { 'X-Momo': 'console', ...options.headers } });
export async function signIn(name, password) {
  const response = await call('/api/local/login', { method: 'POST', body: { user: name, password } });
  assert.equal(response.status, 200, response.text);
  const [cookie] = response.headers['set-cookie'];
  assert.match(cookie, /; Secure/i);
  return cookie.split(';')[0];
}
export async function say(cookie, conversation, input) {
  const client = randomUUID();
  const path = `/api/local/conversations/${conversation}/turns`;
  assert.equal((await call(path, { method: 'POST', cookie, body: { input, client_message_id: client } })).status, 202);
  for (let i = 0; i < 100; i++) {
    const { replies } = JSON.parse((await call(`${path}?after=0`, { cookie })).text);
    const found = replies.find(reply => reply.client_message_id === client);
    if (found) return found.reply;
    await delay(200);
  }
  assert.fail('no reply');
}
export async function until(check, seconds, what) {
  for (let i = 0; i < seconds * 2; i++) {
    if (await Promise.resolve(check()).catch(() => false)) return;
    await delay(500);
  }
  assert.fail(what);
}
export const step = text => console.log(`· ${text}`);
// Changes one line of .env, or adds it.
export function change(name, value) {
  const file = join(place, '.env');
  const text = readFileSync(file, 'utf8');
  const line = new RegExp(`^${name}=.*$`, 'gm');
  writeFileSync(file, line.test(text) ? text.replace(line, () => `${name}=${value}`) : `${text}\n${name}=${value}\n`);
}
export function layOut() {
  cpSync(join(root, 'deploy/server'), place, {
    recursive: true,
    // Never the real settings of whoever runs this.
    filter: source => !/\/(?:\.env|state|backups|samples|duty|evidence)$/.test(source)
  });
  assert.equal(existsSync(join(place, '.env')), false);
}
export function cleanUp(failed) {
  // What is that long and has neither a space nor a quotation mark is no message. It may be sound.
  const shown = text => text.replace(/[\w+/=-]{200,}/g, '…').slice(-6000);
  if (failed && existsSync(join(place, 'state/current'))) console.log(shown(momo('logs').output));
  if (process.env.MOMO_DRILL_KEEP === '1') return console.log(`${place} · ${project}`);
  spawnSync('docker', ['compose', '-p', project, 'down', '-v', '--remove-orphans'], {
    cwd: place,
    env: { ...env, MOMO_VERSION: 'x' }
  });
  for (const name of ['momo-server', 'momo-server-web']) {
    const images = docker(['images', '--format', '{{.Repository}}:{{.Tag}}', name]).split('\n');
    const own = images.filter(image => image.includes(`:drill-${id}-`));
    if (own.length) spawnSync('docker', ['rmi', '-f', ...own]);
  }
  rmSync(place, { recursive: true, force: true });
}
