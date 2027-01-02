import { spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { root } from './workspace.mjs';

// As a program it is the database that new passwords go to (MOMO-US-413). `accounts` holds a line for each: name, origin,
// salt and key. Without a `commit` at the end nothing changes. `operators` holds name, role, and on or off for the accounts
// of the console. Whatever else it is told it only reads.
if (import.meta.main) {
  const { text } = await import('node:stream/consumers');
  const said = await text(process.stdin);
  const [, operator, role] = /^select admin\.save_operator\('([^']+)','(\w+)',/.exec(said) ?? [];
  if (operator) {
    const known = readFileSync('operators', 'utf8');
    if (!known.includes(`${operator} `)) writeFileSync('operators', `${known}${operator} ${role} on\n`);
  }
  const fresh = [...said.matchAll(/^local:(\S+)\t(\w+)\t(\w+)$/gm)];
  if (!fresh.length) process.exit(0);
  if (!said.endsWith('commit;\n')) process.exit(1);
  let all = readFileSync('accounts', 'utf8');
  for (const [, name, salt, key] of fresh)
    all = all.replace(new RegExp(`^(${name} \\w+) .*$`, 'm'), `$1 ${salt}:${key}`);
  writeFileSync('accounts.new', all);
  renameSync('accounts.new', 'accounts');
  console.log(fresh.map(([, name]) => name).join('\n'));
}

// A server without Docker for the tests of deploy/server: momo.sh is real, and so is the encryption. The database answers
// from a script, and the other machine is a folder.
export const digest = 'a'.repeat(64);
export const time = days => new Date(Date.now() - days * 86_400_000).toISOString().replace(/[-:]|\.\d+/g, '');
export const daysAgo = (days, name = 'daily') => `${time(days)}-${name}.momo`;
const sealer = join(root, 'packages/database/dist/seal.js');
export function server(t, settings = {}) {
  const place = mkdtempSync(join(tmpdir(), 'momo-backup-'));
  t.after(() => rmSync(place, { recursive: true, force: true }));
  for (const name of ['momo.sh', 'backup.sh', 'renew.sh']) cpSync(join(root, 'deploy/server', name), join(place, name));
  const [bin, far] = [join(place, 'bin'), join(place, 'far')];
  for (const folder of [bin, far, join(place, 'state'), join(place, 'backups')]) mkdirSync(folder);
  const program = (name, text) => {
    writeFileSync(join(bin, name), `#!/bin/sh\n${text}`);
    chmodSync(join(bin, name), 0o755);
  };
  const answers = join(place, 'answers');
  mkdirSync(answers);
  // One person who can open a case. After a restore nobody can, until the command for it is run.
  writeFileSync(join(answers, 'operators'), 'lin duty on\n');
  // What the database says. A file with the name of the question replaces the answer. `spoil` is a program a sealed file
  // goes through on its way to the disk.
  program(
    'docker',
    `all="$*"
cd '${answers}'
case "$all" in
  *'seal.js seal') if [ -e spoil ]; then '${process.execPath}' '${sealer}' seal | '${process.execPath}' spoil; else exec '${process.execPath}' '${sealer}' seal; fi ;;
  *'seal.js open') if [ -e key ]; then export MOMO_BACKUP_KEY=$(cat key); fi; exec '${process.execPath}' '${sealer}' open ;;
  *pg_dump*)
    if [ -e no-dump ]; then exit 1; fi
    if [ -e slow ]; then touch started; exec sleep 2; fi
    cat dump 2>/dev/null || echo 'the whole database' ;;
  *'pg_restore -l'*) while [ "$1" != postgres ]; do shift; done; shift; exec "$@" ;;
  *'like '*restore*) grep '^momo_restore_' databases 2>/dev/null || true ;;
  *'like '*before*) grep '^momo_before_' databases 2>/dev/null || true ;;
  *'like '*) cat databases 2>/dev/null || true ;;
  *'drop database '*)
    name=\${all#*drop database }; name=\${name#if exists }; name=\${name%% *}
    echo "$name" >>dropped
    if [ -e databases ]; then grep -vx "$name" databases >left; mv left databases; fi ;;
  *'-d postgres -f -')
    cat >swap
    if [ -e public-after ]; then mv public-after public; fi
    sed 's/ on$/ off/' operators >left; mv left operators ;;
  *'from admin.operators where role in'*) awk '$2 != "ops" { print ($3 == "on" ? "t" : "f") "|" $1 }' operators ;;
  *'from admin.operators where disabled_at is null'*)
    sed -n -e 's/ admin on$/ 管理员/p' -e 's/ ops on$/ 运维/p' -e 's/ duty on$/ 值班员/p' operators ;;
  *"from admin.operators where name='"*)
    name=\${all##*name=\\'}; name=\${name%\\'}
    case "$all" in
      *'count(*)'*) grep -c "^$name " operators || true ;;
      *) grep "^$name " operators | grep -q ' on$' && echo t || echo f ;;
    esac ;;
  *"admin.set_operator('"*)
    name=\${all##*operator(\\'}; name=\${name%%\\'*}
    case "$all" in *true*) now=on ;; *) now=off ;; esac
    if grep "^$name " operators | grep -q " $now$"; then echo f; else echo t; fi
    sed "s/^\\($name .*\\) [a-z]*$/\\1 $now/" operators >left; mv left operators ;;
  *'from admin.invitations where used>0'*) cat public 2>/dev/null || echo f ;;
  *"admin.switch_on('registration')"*) cat registration 2>/dev/null || echo f ;;
  *"admin.switch_on('"*) cat debug 2>/dev/null || echo f ;;
  *admin.issue_invitation*) echo 'AAAA-BBBB-CCCC-DDDD 00000000-0000-4000-8000-000000000001' ;;
  *admin.revoke_invitation*) echo t ;;
  *' ollama list') echo 'qwen3:8b 500a1f067a9f' ;;
  *'signup-check.js restored') cat missing-restored 2>/dev/null || cat missing 2>/dev/null || true ;;
  *signup-check.js*) cat missing 2>/dev/null || true ;;
  *'from admin.regions g join admin.routes r'*) cat silent 2>/dev/null || true ;;
  *'exists(select 1 from admin.providers)') cat providers 2>/dev/null || echo f ;;
  *'momo-server:v0 test -f apps/admin-api/dist/watch.js' | *'momo-server:v0 test -f apps/admin-api/dist/duty-test.js') exit 1 ;;
  *'admin node apps/admin-api/dist/duty-test.js'*)
    if [ -e no-console ]; then exit 1; fi
    case "$all" in *exec*) from=running ;; *) from=../.env ;; esac
    if [ ! -e "$from" ]; then from=../.env; fi
    for name in URL KIND; do export "MOMO_ADMIN_NOTIFY_$name=$(sed -n "s/^MOMO_ADMIN_NOTIFY_$name=//p" "$from")"; done
    export DATABASE_URL=none MOMO_ADMIN_ONCALL_KEY='${'e'.repeat(64)}'
    exec '${process.execPath}' '${root}/apps/admin-api/dist/duty-test.js' "\${all#*duty-test.js }" ;;
  *'exec -T admin node --input-type=module'*) cat gaps 2>/dev/null || true ;;
  *'printf %s "'*MOMO_CONSOLE_DOMAIN*) [ ! -e no-page ] || exit 1; cat console 2>/dev/null || printf admin.momo.example ;;
  *MOMO_ICP_FILING*) for last; do :; done; exec env $(cat filing 2>/dev/null) sh -c "$last" ;;
  *'printf %s "$MOMO_DOMAIN"') printf momo.example ;;
  *'printf %s "$MOMO_ADMIN_ALLOW"') cat allow 2>/dev/null || printf 192.0.2.1 ;;
  *'ps --status running -q admin') [ -e no-console ] || echo c0ffee ;;
  *'up -d --wait '*' web') cp ../.env running; [ ! -e no-web ] ;;
  *'ollama ps'*) echo 'qwen3:8b 100% CPU'; sleep 1; echo; echo ;;
  *"distinct record::jsonb->>'op' from recovery.journal") cat kinds 2>/dev/null || true ;;
  *'grep -q'*packages/database/dist/recovery.js*)
    while [ "$1" != sh ]; do shift; done
    cd '${root}' && exec "$@" ;;
  *'replay.js replay'*) if [ -e no-replay ]; then exit 137; fi; cat >replayed ;;
  *'select seq,digest from recovery.head'*) echo '3 ${digest}' ;;
  *'or exists(select 1 from recovery.journal'*) cat known 2>/dev/null || echo t ;;
  *'replay.js read'*) echo '{"head":{"seq":3,"digest":"${digest}"},"journal":[],"sent":[]}' ;;
  *'extract(epoch from d.created_at)'*) cat deletion ;;
  *"coalesce(r.origin,'unknown')"*) sed 's/ [^ ]*$//' accounts ;;
  # Asked first of all, and it leaves alone what is typed for a later step.
  info) ;;
  *'operator-key.js '*) exec '${process.execPath}' '${root}/apps/admin-api/dist/operator-key.js' "\${all##*operator-key.js }" ;;
  *probe/dist/secret.js*) for last; do :; done; exec '${process.execPath}' --input-type=module -e "$(printf %s "$last" | sed 's#/momo/#${root}/#')" ;;
  *'-U postgres -d momo') exec '${process.execPath}' '${join(root, 'scripts/server-stand-in.mjs')}' ;;
  *sha256sum*) cat >inventory; echo '${'b'.repeat(64)}  -' ;;
  *finish_archive*) echo "$all" >finished; echo t ;;
  *"operation='external'"*) echo 'retained-by-aliyun/x' ;;
  *) cat >/dev/null ;;
esac
`
  );
  // As the real one: with -l it stops after the table of contents, however much is still to come.
  program('pg_restore', 'exec head -c 4096 >/dev/null\n');
  program('curl', '');
  // `cut` holds the words before which the connection breaks off. What stands before them in the command is still done.
  program(
    'ssh',
    `[ ! -e '${place}/down' ] || exit 255
for last; do :; done
cut=$(cat '${place}/cut' 2>/dev/null) || exec sh -c "$last"
case $last in *"$cut"*) sh -c "\${last%%"$cut"*}true"; exit 255 ;; esac
exec sh -c "$last"
`
  );
  program(
    'crontab',
    `case $1 in -l) cat '${place}/crontab' 2>/dev/null || { echo 'no crontab for me' >&2; exit 1; } ;; *) cat >'${place}/crontab' ;; esac\n`
  );
  const env = {
    MOMO_DOMAIN: 'momo.example',
    MOMO_BACKUP_KEY: 'c'.repeat(64),
    MOMO_ADMIN_ONCALL_KEY: 'e'.repeat(64),
    MOMO_OFFSITE: `ssh://momo@offsite.invalid${far}`,
    MOMO_BACKUP_DAYS: '7',
    ...Object.fromEntries(
      ['ADMIN', 'MIGRATE', 'API', 'WORKER', 'CONSOLE'].map(role => [`MOMO_DB_${role}_PASSWORD`, 'f'.repeat(32)])
    ),
    ...settings
  };
  writeFileSync(
    join(place, '.env'),
    Object.entries(env)
      .map(([name, value]) => `${name}=${value}\n`)
      .join('')
  );
  writeFileSync(join(place, 'state/current'), 'v1\n');
  writeFileSync(join(place, 'roles.sql'), '');
  const options = {
    cwd: place,
    encoding: 'utf8',
    env: { PATH: `${bin}:${process.env.PATH}`, HOME: place, LANG: 'en_US.UTF-8' }
  };
  const run = (...args) => {
    const result = spawnSync('./momo.sh', args, options);
    return { ...result, output: result.stdout + result.stderr };
  };
  const put = (folder, ...names) => names.forEach(name => writeFileSync(join(place, folder, name), 'old'));
  const list = folder => readdirSync(join(place, folder)).sort();
  const answer = (name, text) => writeFileSync(join(answers, name), text);
  const begin = (...args) => spawn('./momo.sh', args, { ...options, stdio: 'ignore' });
  return { place, run, begin, put, list, answer, program, options, key: env.MOMO_BACKUP_KEY };
}
export const sealed = (key, text) =>
  spawnSync(process.execPath, [sealer, 'seal'], { input: text, env: { MOMO_BACKUP_KEY: key } }).stdout;
export const opened = (key, file) =>
  spawnSync(process.execPath, [sealer, 'open'], {
    input: readFileSync(file),
    env: { MOMO_BACKUP_KEY: key },
    encoding: 'utf8'
  }).stdout;
