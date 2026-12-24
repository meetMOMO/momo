#!/usr/bin/env bash
# Runs Momo on a server (MOMO-US-402). Needs Docker and this directory, nothing else. See scripts/README.md.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
umask 077

usage='用法：./momo.sh <命令>
  secrets            把 .env 里留空的口令和密钥补上随机值
  deploy <版本>      部署一个版本。先备份，再迁移，起不来就回到原来的版本
  rollback           回到上一个版本，不动数据库
  backup             现在做一份加密备份
  status             看版本、程序、数据库和备份的状态
  account <账号名>   开一个账号，口令只显示一次
  signup <open|close|status>
                     打开或关闭邀请注册。条件没满足时不会打开，并说明是哪一条
  invite <人数> <天数>
                     发一个邀请码，只显示一次。最多 100 人、90 天
  uninvite <编号>    作废一个邀请码
  app <ios|android> <版本>
                     低于这个版本的手机 App 不能再用，会提示去更新。版本写 0.0.0 就是不限制。马上生效
  models <版本>      下载自托管的千问，并核对是不是测试过的那一份。只在装千问的服务器上用
  logs [服务]        看日志'

say() { printf '%s\n' "$*"; }
fail() {
  printf '%s\n' "$*" >&2
  exit 1
}
# The last value counts, as it does for Docker Compose. Quotes around a value are not part of it.
setting() {
  sed -n "s/^$1=//p" .env | tail -n 1 | sed -e 's/[[:space:]]*$//' -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/"
}
saved() { cat "state/$1" 2>/dev/null || true; }
save() {
  printf '%s\n' "$2" >"state/$1.partial"
  mv "state/$1.partial" "state/$1"
}
# Every call names the version it is about. Standard input stays with the caller.
dc() {
  local version=$1
  shift
  MOMO_VERSION=$version docker compose "$@"
}
psql() { dc "$1" exec -T postgres psql -X -q -A -t -v ON_ERROR_STOP=1 -U postgres -d momo "${@:2}"; }
seal() {
  local version=$1 key
  key=$(setting MOMO_BACKUP_KEY)
  MOMO_BACKUP_KEY=$key docker run --rm -i --network none -e MOMO_BACKUP_KEY "momo-server:$version" \
    node packages/database/dist/seal.js "$2"
}

need_env() {
  [ -f .env ] || fail '还没有 .env。先运行 cp .env.example .env，填好以后再来。'
  chmod 600 .env
}
need_docker() { docker info >/dev/null 2>&1 || fail '连不上 Docker。请先启动它，或者换有权限的账号。'; }
need_version() {
  [ -n "$(saved current)" ] || fail '还没有部署过。先运行 ./momo.sh deploy <版本>。'
}
# One change at a time. A second deployment would take the first one's half-finished state for its own.
lock() {
  mkdir -p state backups samples
  mkdir state/lock 2>/dev/null || fail '另一条命令还在运行。确定没有的话，删掉 state/lock 再试。'
  trap 'rmdir state/lock 2>/dev/null || true' EXIT
}
images() {
  local image
  for image in "momo-server:$1" "momo-server-web:$1"; do
    docker image inspect "$image" >/dev/null 2>&1 || fail "这台服务器上没有镜像 ${image}。先用 docker load 装入。"
  done
}

# Before the first start: is there room beside whatever else runs here? Linux only, which is where it matters.
room() {
  local port left need
  if command -v ss >/dev/null; then
    for port in "${MOMO_HTTP_PORT:-80}" "${MOMO_HTTPS_PORT:-443}"; do
      [ -z "$(ss -ltnH "sport = :$port")" ] || fail "这台服务器的 $port 端口已经被别的程序占用，没有部署，也没有动它。"
    done
  fi
  [ -r /proc/meminfo ] || return 0
  left=$(awk '/^MemAvailable:/ { print int($2 / 1024) }' /proc/meminfo)
  # What the services may take together, and some more for the others.
  need=3584
  ! has_models || need=8192
  [ "$left" -ge "$need" ] || fail "这台服务器只剩 $left MB 内存，至少要有 $need MB，才够 Momo 用又不影响别的程序。没有部署。"
}

# Is the model on this server too? Docker Compose reads the same line.
has_models() { [ -n "$(models_service)" ]; }
models_service() {
  case ",$(setting COMPOSE_PROFILES)," in
    *,gpu,*) say ollama ;;
    *,cpu,*) say ollama-cpu ;;
  esac
}
model_ready() {
  dc "$1" exec -T "$(models_service)" ollama list </dev/null 2>/dev/null |
    awk -v name="$(setting MOMO_SAFETY_MODEL)" -v id="$(setting MOMO_OLLAMA_DIGEST)" \
      '$1 == name && index(id, $2) == 1 { found = 1 } END { exit !found }'
}
start_models() {
  local service
  service=$(models_service)
  dc "$1" up -d --wait --wait-timeout 120 "$service" </dev/null >/dev/null 2>&1 && return 0
  dc "$1" logs --no-log-prefix --tail 5 "$service" 2>&1 | sed 's/^/    /' >&2 || true
  return 1
}
models() {
  local version=$1 name
  has_models || fail '这台服务器不装千问。要装的话，在 .env 里填 COMPOSE_PROFILES=gpu（有显卡）或 cpu。'
  name=$(setting MOMO_SAFETY_MODEL)
  say "下载 ${name}，约 5 GB…"
  dc "$version" run --rm --no-deps -T ollama-pull "$name" </dev/null >/dev/null 2>&1 || fail "$name 没有下载成功，再运行一次会接着下。"
  start_models "$version" || fail '千问没有起来，原因见上面。用显卡时请检查驱动和 nvidia-container-toolkit。'
  model_ready "$version" || fail "下载到的 $name 和 MOMO_OLLAMA_DIGEST 不是同一份，不能用。"
  say "$name 已就绪，和测试过的是同一份。"
}

# Everything there is to fix, in one go. No value is ever printed.
check() {
  local version=$1 problems='' name value host
  for name in MOMO_DB_ADMIN_PASSWORD MOMO_DB_MIGRATE_PASSWORD MOMO_DB_API_PASSWORD MOMO_DB_WORKER_PASSWORD; do
    value=$(setting $name)
    if [ -z "$value" ]; then
      problems+="- 缺 ${name}（数据库口令）"$'\n'
    elif ! [[ $value =~ ^[A-Za-z0-9_-]{16,128}$ ]]; then
      problems+="- $name 至少 16 位，只能用字母、数字、下划线和短横线"$'\n'
    fi
  done
  [[ $(setting MOMO_BACKUP_KEY) =~ ^[0-9a-f]{64}$ ]] || problems+='- MOMO_BACKUP_KEY 没填，或者不是 64 位十六进制数字'$'\n'
  value=$(setting MOMO_DOMAIN)
  if ! [[ $value =~ ^[A-Za-z0-9.-]+$ ]]; then
    problems+='- MOMO_DOMAIN 没填，或者不是单独的域名或 IP（不带 https:// 和路径）'$'\n'
  elif [[ $value =~ ^(0|10|127|169\.254|192\.168|172\.(1[6-9]|2[0-9]|3[01]))\. ]] && ! [[ $value =~ [A-Za-z] ]]; then
    problems+='- MOMO_DOMAIN 填的是内网 IP，申请不到证书，要填公网 IP'$'\n'
  fi
  value=$(dc "$version" run --rm --no-deps -T api node --input-type=module -e '
    const { loadConfig } = await import("/momo/apps/api/dist/config.js");
    try { loadConfig(process.env); } catch (error) {
      if (!error.problems) throw error;
      for (const problem of error.problems) console.log("- " + problem);
    }' 2>/dev/null </dev/null) || problems+='- 读不出程序的设置，请运行 docker compose config 看原因'$'\n'
  [ -z "$value" ] || problems+="$value"$'\n'
  [ -z "$problems" ] || fail "没有部署，请先改好 .env：
${problems%$'\n'}
空着的口令和密钥可以用 ./momo.sh secrets 生成。"
  for name in MOMO_SAFETY_BASE_URL MOMO_ASR_BASE_URL; do
    host=$(setting $name)
    case $host in
      *//127.* | *//localhost*)
        say "注意：$name 填的是本机地址。程序在容器里，连不到这台服务器上的模型。同机请用 host.docker.internal。"
        ;;
    esac
  done
}

# How many migrations the database has had. A failure is a failure, never "none": none means there is nothing to back up.
applied() {
  local exists
  exists=$(psql "$1" -c "select to_regclass('drizzle.__drizzle_migrations') is not null" </dev/null) || return 1
  case $exists in
    t) psql "$1" -c 'select count(*) from drizzle.__drizzle_migrations' </dev/null ;;
    f) say 0 ;;
    *) return 1 ;;
  esac
}
# Written under another name, read back, and only then a backup.
backup() {
  local version=$1 file
  file="backups/$(date -u +%Y%m%dT%H%M%SZ)-$2.momo"
  if dc "$version" exec -T postgres pg_dump -U postgres -d momo -Fc </dev/null | seal "$version" seal >"$file.partial" &&
    seal "$version" open <"$file.partial" | dc "$version" exec -T postgres pg_restore -l >/dev/null; then
    mv "$file.partial" "$file"
    made=$file
    return 0
  fi
  rm -f "$file.partial"
  return 1
}
# Voice samples may have come along from another machine under another owner. The programs run as node.
samples() {
  chmod 755 samples &&
    docker run --rm --network none --user root -v "$PWD/samples:/samples" "momo-server:$1" chown -R node:node /samples
}
start() {
  # Without the folder samples are made again after each start, which is no reason to stay down.
  samples "$1" </dev/null || true
  dc "$1" up -d --wait --wait-timeout 180 api worker web </dev/null
}
# The end of the logs says why. They hold codes and names, never what anyone wrote.
explain() { dc "$1" logs --no-log-prefix --tail 15 api worker web 2>&1 | sed 's/^/    /' >&2 || true; }

# Neither stops a deployment: both can be put right while the programs run.
look() {
  local version=$1 domain port
  case $(setting MOMO_SAFETY_PROVIDER) in
    local) ;;
    *) say '注意：安全检查没有打开，只适合虚构账号调试。正式上线前要填 MOMO_SAFETY_PROVIDER=local。' ;;
  esac
  if [ -n "$(setting MOMO_SAFETY_BASE_URL)" ]; then
    dc "$version" exec -T api node --input-type=module -e '
      const at = process.env.MOMO_SAFETY_BASE_URL.replace(/\/+$/, "") + "/api/tags";
      await fetch(at, { signal: AbortSignal.timeout(5000) }).then(r => { if (!r.ok) throw 0; });
      ' </dev/null >/dev/null 2>&1 ||
      say '注意：连不上自己的千问。打开安全检查时，它恢复以前每条消息都只会得到固定提示；没打开时，只是意图、人物和习惯退回规则。'
  fi
  if [ "$(models_service)" = ollama ] && dc "$version" exec -T ollama ollama ps </dev/null 2>/dev/null | grep -q CPU; then
    say '注意：千问没有全部放进显卡，会很慢。运行 nvidia-smi 看显存是不是被别的程序占了。'
  fi
  command -v curl >/dev/null || return 0
  domain=$(setting MOMO_DOMAIN)
  port=${MOMO_HTTPS_PORT:-443}
  # The first certificate can take a minute.
  for _ in $(seq 30); do
    if curl -fsS ${MOMO_CURL_INSECURE:+-k} -o /dev/null --max-time 5 --connect-to "$domain:$port:127.0.0.1:$port" "https://$domain:$port/" 2>/dev/null; then
      say "网页：https://$domain"
      return 0
    fi
    sleep 2
  done
  say "注意：程序已经在运行，但 https://$domain 还打不开。请检查域名或 IP 是不是这台服务器的，80 和 443 端口有没有放行。"
}

deploy() {
  local next=$1 now count
  [[ $next =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$ ]] || fail '版本名只能用字母、数字、点、下划线和短横线。'
  images "$next"
  now=$(saved current)
  say '检查设置…'
  check "$next"
  [ -n "$now" ] || room
  say '启动数据库…'
  dc "$next" up -d --wait --wait-timeout 120 postgres </dev/null || fail '数据库没有起来，程序没有变。用 ./momo.sh logs postgres 看原因。'
  psql "$next" -f - <roles.sql >/dev/null || fail '数据库的角色没有设好，程序没有变。'
  made=''
  count=$(applied "$next") || fail "读不出数据库现在的状态，没有备份，也没有开始迁移。${now:+仍在运行 ${now}。}"
  if [ "$count" -gt 0 ]; then
    say '备份…'
    backup "$next" "before-$next" || fail "备份没有成功，所以没有开始迁移。${now:+仍在运行 ${now}。}"
    say "备份在 $made"
  fi
  if has_models; then
    say '启动千问…'
    start_models "$next" || fail "千问没有起来，没有开始迁移，原因见上面。用显卡时请检查驱动和 nvidia-container-toolkit。${now:+仍在运行 ${now}。}"
    model_ready "$next" || fail "千问还没有下载，或者不是登记的那一份。先运行 ./momo.sh models ${next}。${now:+仍在运行 ${now}。}"
  fi
  say '迁移数据库…'
  if ! dc "$next" run --rm --no-deps -T migrate </dev/null >state/migrate.log 2>&1 ||
    ! dc "$next" run --rm --no-deps -T migrate node dist/migrated.js </dev/null >>state/migrate.log 2>&1; then
    # drizzle-kit hides the reason. PostgreSQL does not.
    tail -n 3 state/migrate.log | sed 's/^/    /' >&2
    dc "$next" logs --no-log-prefix --since 2m postgres 2>&1 | grep -E 'ERROR|DETAIL' | tail -n 5 | sed 's/^/    /' >&2 || true
    fail "迁移没有全部生效，没有换成 ${next}。${now:+仍在运行 ${now}。}${made:+迁移前的备份在 ${made}。}"
  fi
  say "启动 ${next}…"
  if ! start "$next" >/dev/null 2>&1; then
    explain "$next"
    if [ -z "$now" ] || [ "$now" = "$next" ]; then
      fail "$next 没有通过健康检查，也没有别的版本可以回去。原因请看上面的日志。"
    fi
    start "$now" >/dev/null 2>&1 || fail "$next 没有通过健康检查，回到 $now 也没有成功。现在服务不可用，请看 ./momo.sh logs。"
    look "$now"
    fail "$next 没有通过健康检查，已经回到 ${now}。数据库的迁移保留着。${made:+迁移前的备份在 ${made}。}"
  fi
  if [ "$now" != "$next" ]; then
    [ -z "$now" ] || save previous "$now"
    save current "$next"
  fi
  say "$(date -u +%Y-%m-%dT%H:%M:%SZ) deploy $next" >>state/history
  say "正在运行 ${next}。"
  look "$next"
}

rollback() {
  local now back
  now=$(saved current)
  back=$(saved previous)
  [ -n "$back" ] || fail '没有上一个版本可以回去。'
  images "$back"
  check "$back"
  say "从 $now 回到 ${back}，数据库不动…"
  if ! start "$back" >/dev/null 2>&1; then
    explain "$back"
    start "$now" >/dev/null 2>&1 || fail "$back 没有通过健康检查，恢复 $now 也没有成功。现在服务不可用，请看 ./momo.sh logs。"
    look "$now"
    fail "$back 没有通过健康检查，没有回退，仍在运行 ${now}。"
  fi
  save previous "$now"
  save current "$back"
  say "$(date -u +%Y-%m-%dT%H:%M:%SZ) rollback $back" >>state/history
  say "正在运行 ${back}。再运行一次 rollback 会回到 ${now}。"
  look "$back"
}

secrets() {
  local name filled=''
  for name in MOMO_SESSION_KEY MOMO_BACKUP_KEY MOMO_DB_ADMIN_PASSWORD MOMO_DB_MIGRATE_PASSWORD MOMO_DB_API_PASSWORD MOMO_DB_WORKER_PASSWORD; do
    [ -z "$(setting $name)" ] || continue
    # Written with printf, so the value never becomes an argument other users of this machine could list.
    if grep -q "^$name=" .env; then
      while IFS= read -r line || [ -n "$line" ]; do
        case $line in "$name="*) printf '%s=%s\n' "$name" "$(random)" ;; *) printf '%s\n' "$line" ;; esac
      done <.env >.env.partial
      mv .env.partial .env
    else
      printf '%s=%s\n' "$name" "$(random)" >>.env
    fi
    filled+=" $name"
  done
  [ -n "$filled" ] || fail '没有空着的口令和密钥，什么都没有改。'
  say "已生成：$filled"
  case $filled in *BACKUP_KEY*) say '请把 MOMO_BACKUP_KEY 另存一份在这台服务器以外的地方。丢了它，备份就打不开。' ;; esac
}
random() { od -An -v -N 32 -t x1 /dev/urandom | tr -d ' \n'; }

status() {
  local now last
  now=$(saved current)
  say "版本：${now}（上一个：$(saved previous | grep . || say 无)）"
  dc "$now" ps --format 'table {{.Service}}\t{{.Status}}'
  say "迁移：$(applied "$now" || say 读不出) 条已生效"
  case $(setting MOMO_SAFETY_PROVIDER) in
    local) say '安全检查：开' ;;
    *) say '安全检查：关（只限虚构账号调试）' ;;
  esac
  last=$(find backups -name '*.momo' 2>/dev/null | sort | tail -n 1)
  say "最近的备份：${last:-没有}"
  say "试听录音：$(find samples -name '*.wav' 2>/dev/null | wc -l | tr -d ' ') 段，在 samples 目录"
  say "磁盘剩余：$(df -h . | awk 'NR == 2 { print $4 }')"
  # From the proxy to the API, the way a visitor's request goes.
  if dc "$now" exec -T web wget -q -O /dev/null http://127.0.0.1:8080/ </dev/null 2>/dev/null &&
    dc "$now" exec -T web wget -q -O /dev/null http://api:3000/health/ready </dev/null 2>/dev/null; then
    say '就绪检查：通过'
  else
    say '就绪检查：没有通过'
    return 1
  fi
}

switched() { psql "$1" -c "select admin.switch_on('$2')" </dev/null; }
signup() {
  local version open blockers
  version=$(saved current)
  case $1 in
    open)
      # The settings of the programs that are running, not the ones .env may have got since.
      blockers=$(dc "$version" exec -T api node apps/api/dist/signup-check.js </dev/null 2>/dev/null) ||
        fail '读不出正在运行的设置，没有打开。请看 ./momo.sh status。'
      [ -z "$blockers" ] || fail "没有打开邀请注册，还差：
${blockers}
改好 .env 以后要重新部署一次，再来打开。"
      psql "$version" -c "select admin.set_switch('registration',true)" </dev/null >/dev/null
      say '邀请注册已打开。拿到邀请码的人可以注册了。'
      say '提醒：打开前，负责人要按准入清单确认过，外部模型的评测也要通过。'
      ;;
    close)
      psql "$version" -c "select admin.set_switch('registration',false)" </dev/null >/dev/null
      say '邀请注册已关闭。已经发出的邀请码现在不能用。'
      ;;
    status)
      open=$(switched "$version" registration) || fail '读不出状态。'
      case $open in t) say '邀请注册：开' ;; *) say '邀请注册：关' ;; esac
      psql "$version" -F '  ' -c "select id,used||'/'||uses||' 人',to_char(expires_at at time zone 'Asia/Shanghai','YYYY-MM-DD HH24:MI')||' 到期',
        case when revoked_at is not null then '已作废' when expires_at<=now() then '已过期' when used>=uses then '已用完' else '可用' end
        from admin.invitations order by created_at desc limit 20" </dev/null
      ;;
  esac
}
invite() {
  local made
  made=$(psql "$(saved current)" -F ' ' -c "select code,id from admin.issue_invitation(null,'服务器命令',$1,$2)" </dev/null) || fail '没有发出邀请码。'
  say "邀请码：${made% *}（只显示这一次，$1 人可用，$2 天后过期）"
  say "编号：${made#* }，作废时用 ./momo.sh uninvite"
}
uninvite() {
  [ "$(psql "$(saved current)" -c "select admin.revoke_invitation(null,'服务器命令','$1')" </dev/null)" = t ] ||
    fail '没有这个编号，或者它已经作废了。'
  say '邀请码已作废。'
}

command=${1:-}
[ $# -eq 0 ] || shift
case $command:$# in
  secrets:0 | backup:0 | rollback:0 | status:0 | models:1 | deploy:1 | account:1 | app:2 | signup:1 | invite:2 | uninvite:1 | logs:0 | logs:1) need_env ;;
  *) fail "$usage" ;;
esac
[ "$command" = secrets ] || need_docker
case $command in secrets | deploy | models) ;; *) need_version ;; esac
case $command in secrets | deploy | models | rollback | backup) lock ;; esac
case $command in
  secrets) secrets ;;
  deploy) deploy "$1" ;;
  models)
    images "$1"
    models "$1"
    ;;
  rollback) rollback ;;
  backup)
    backup "$(saved current)" manual || fail '备份没有成功。'
    say "备份在 $made"
    ;;
  status) status ;;
  account) dc "$(saved current)" exec -T api node apps/api/dist/accounts.js create "$1" </dev/null ;;
  app)
    [[ $1 =~ ^(ios|android)$ && $2 =~ ^[0-9]{1,4}(\.[0-9]{1,4}){2}$ ]] || fail "$usage"
    printf "insert into app_versions(platform,minimum) values ('%s','%s') on conflict (platform) do update set minimum=excluded.minimum,changed_at=now();\n" "$1" "$2" |
      psql "$(saved current)"
    say "${1} 的 App 最低版本现在是 ${2}，10 秒内生效。"
    ;;
  signup)
    [[ $1 =~ ^(open|close|status)$ ]] || fail "$usage"
    signup "$1"
    ;;
  invite)
    [[ $1 =~ ^[1-9][0-9]?$|^100$ && $2 =~ ^[1-9]$|^[1-8][0-9]$|^90$ ]] || fail '人数填 1 到 100，天数填 1 到 90。'
    invite "$1" "$2"
    ;;
  uninvite)
    [[ $1 =~ ^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$ ]] || fail '编号的格式不对，用 ./momo.sh signup status 可以看到。'
    uninvite "$1"
    ;;
  logs) dc "$(saved current)" logs --tail 200 "$@" ;;
esac
