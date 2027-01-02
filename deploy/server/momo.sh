#!/usr/bin/env bash
# Runs Momo on a server (MOMO-US-402). Needs Docker and this directory, nothing else. See scripts/README.md.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
umask 077
# Byte by byte, as from the timer. In UTF-8 Bash may take the end of a line in another encoding for a part of a letter, and
# read it as one with the next (MOMO-US-413).
export LC_ALL=C

usage='用法：./momo.sh <命令>
  secrets            把 .env 里留空的口令和密钥补上随机值
  deploy <版本>      部署一个版本。先备份，再迁移，起不来就回到原来的版本
  rollback           回到上一个版本，不动数据库
  backup             现在做一份加密备份，留在这台服务器上
  backup daily       做每天的那一次：备份，连同删除登记复制到服务器外，清掉过期的
  backup auto <时:分|off>
                     每天到点自动做，删除登记每 5 分钟核对一次。off 是停掉
  backup list        看这台服务器上和服务器外有哪些备份
  restore <备份> [lost]
                     从一份备份恢复，并重放以后的删除和撤权。原来的数据库已经没有了，才加 lost
  reopen [debug]     恢复以后重新对外开放。上线检查没通过就不开放。debug 只限虚构账号的调试服务器
  deletion list      看还没有全部完成的删除
  deletion finish <编号>
                     结束一次删除的备份步骤。还有删除以前的备份时不执行
  status             看版本、程序、数据库和备份的状态
  alerts pause <分钟|off>
                     维护以前先暂停故障通知，最多 1440 分钟，到时间自己恢复。off 是现在就恢复
  duty test          往值班群发一条测试通知。送到以后才能打开邀请注册，换了群要再发一次
  account <账号名>   开一个账号，口令只显示一次
  signup <open|close|status>
                     打开或关闭邀请注册。条件没满足时不会打开，并说明是哪一条
  invite <人数> <天数>
                     发一个邀请码，只显示一次。最多 100 人、90 天
  uninvite <编号>    作废一个邀请码
  operator add <账号名> <duty|ops|admin>
                     开一个后台账号，口令按提示输入。duty 是值班员，ops 是运维，admin 是管理员
  operator <password|enable|disable> <账号名>
                     换后台账号的口令，启用，或者停用
  operator list      看后台账号
  debug <open|close|status>
                     调试开关。打开时，管理员可以在后台看聊天、重置用户口令
  launch-check       公开上线前检查一遍，列出还没收紧的
  renew backup-key   换一把新的备份密钥。以前的备份仍要用旧的打开，两把都要另存
  renew accounts [账号名…]
                     测试账号（用 account 开的）全部换口令，或者只换写了名字的。新口令只写进一个文件
  app <ios|android> <版本>
                     低于这个版本的手机 App 不能再用，会提示去更新。版本写 0.0.0 就是不限制。马上生效
  models <版本>      下载自托管的千问，并核对是不是测试过的那一份。只在装千问的服务器上用
  voice <版本>       下载自托管的语音识别模型并启动它。只在有显卡的服务器上用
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
# What was written beside a file takes its place. It belongs to whoever has .env: root may be helping out on the server of
# another account, which has to be able to go on afterwards.
place() {
  local owner
  owner=$(ls -lnL .env | awk '{ print $3 ":" $4 }')
  [ "${owner%:*}" = "$(id -u)" ] || chown "$owner" "$1.partial" || return 1
  mv "$1.partial" "$1"
}
save() {
  printf '%s\n' "$2" >"state/$1.partial"
  place "state/$1"
}
# .env may be a link, and then the file it leads to is the one to change.
env_file() { readlink -f .env; }
# shellcheck source=backup.sh
. ./backup.sh
# shellcheck source=renew.sh
. ./renew.sh
# Every call names the version it is about. Standard input stays with the caller.
dc() {
  local version=$1
  shift
  MOMO_VERSION=$version docker compose "$@"
}
psql() { dc "$1" exec -T postgres psql -X -q -A -t -v ON_ERROR_STOP=1 -U postgres -d momo "${@:2}"; }
# With the key in use, unless another one is given.
seal() {
  local version=$1 key=${3:-}
  [ -n "$key" ] || key=$(setting MOMO_BACKUP_KEY)
  MOMO_BACKUP_KEY=$key docker run --rm -i --network none -e MOMO_BACKUP_KEY "momo-server:$version" \
    node packages/database/dist/seal.js "$2"
}

need_env() {
  [ -f .env ] || fail '还没有 .env。先运行 cp .env.example .env，填好以后再来。'
  # Only its owner and root can, and nobody else can read it either.
  chmod 600 .env 2>/dev/null ||
    fail "这个账号用不了这里的命令，什么都没有改。.env 是账号 $(ls -lL .env | awk '{ print $3 }') 的，用那个账号或者 root 登录再运行。"
}
need_docker() { docker info >/dev/null 2>&1 || fail '连不上 Docker。请先启动它，或者换有权限的账号。'; }
need_version() {
  [ -n "$(saved current)" ] || fail '还没有部署过。先运行 ./momo.sh deploy <版本>。'
}
# One change at a time. A second deployment would take the first one's half-finished state for its own.
lock() {
  mkdir -p state backups samples duty evidence
  mkdir state/lock 2>/dev/null || fail '另一条命令还在运行。确定没有的话，删掉 state/lock 再试。'
  trap 'rmdir state/lock 2>/dev/null || true' EXIT
}
images() {
  local image
  for image in "momo-server:$1" "momo-server-web:$1"; do
    docker image inspect "$image" >/dev/null 2>&1 || fail "这台服务器上没有镜像 ${image}。先用 docker load 装入。"
  done
}

# The files beside this script belong to the image: a new setting reaches a program only through compose.yaml. The image says
# which ones it was built with, a line for each as `sha256sum` writes it. Names those that are others here.
other_files() {
  local digest name
  while read -r digest name; do
    [ "$(sha256sum "$name" 2>/dev/null | cut -d ' ' -f 1)" = "$digest" ] || printf ' %s' "$name"
  done <<<"$1"
}
files() {
  local known other text
  known=$(docker image inspect --format '{{index .Config.Labels "momo.files"}}' "momo-server:$1" 2>/dev/null) || known=''
  [[ $known =~ ^[0-9a-f]{64} ]] || {
    say "注意：$1 的镜像没有记下要配哪一份部署文件，所以没有核对。"
    return
  }
  other=$(other_files "$known")
  [ -n "$other" ] || return 0
  # A draft is named after the commit it was made from.
  text="服务器上的部署文件和 $1 要的不是同一份，新的设置可能到不了程序。不一样的有：${other# }
在开发机的仓库目录里运行下面这条，再部署一次。服务器上的 .env、state 和备份不会动：
git archive ${1%%-draft-*}:deploy/server | ssh <服务器> 'tar -xf - -C $(printf %q "$PWD")'"
  # After a rollback the files are newer than what runs, and new settings still have to get in.
  [ "$(saved current)" = "$1" ] || fail "没有部署，程序没有变。$text"
  say "注意：$text"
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
  need=3840
  ! has_models || need=8448
  ! has_voice || need=$((need + 6144))
  [ "$left" -ge "$need" ] || fail "这台服务器只剩 $left MB 内存，至少要有 $need MB，才够 Momo 用又不影响别的程序。没有部署。"
}

# A full disk stops the database, and chat with it. Backups go into this folder, the rest to where Docker keeps it. Says what
# to do about it, or nothing.
disk() {
  local at left
  for at in . "$(docker info --format '{{.DockerRootDir}}' 2>/dev/null)"; do
    left=$(df -Pk "$at" 2>/dev/null | awk 'NR == 2 { print int($4 / 1048576) }') || continue
    [ -z "$left" ] || [ "$left" -ge 5 ] || {
      say "磁盘只剩 $left GB，至少要有 5 GB，不然数据库写满以后聊天会停。
用 docker image ls 找不用的旧镜像，再用 docker image rm 删掉。正在运行的和上一个版本不要删，用 ./momo.sh status 看是哪两个。
backups 目录里的旧备份也占地方。打开每日备份以后，过期的会自己清掉。"
      return
    }
  done
}
# The alarm may be about the disk of Docker, which need not be the one with this folder. The device, where it is mounted and
# the gigabytes left.
left_at() { df -Pk "$1" 2>/dev/null | awk 'NR == 2 { print $1, $NF, int($4 / 1048576) }'; }
tell_disk() {
  local here docker full
  here=$(left_at .) || true
  docker=$(left_at "$(docker info --format '{{.DockerRootDir}}' 2>/dev/null)") || true
  if [ -z "$docker" ] || [ "${docker% *}" = "${here% *}" ]; then
    say "磁盘剩余：${here##* } GB"
  else
    say "磁盘剩余：这个目录 ${here##* } GB，Docker 用的那块 ${docker##* } GB"
  fi
  full=$(disk)
  [ -z "$full" ] || say "注意：$full"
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

# Our own speech recognition on this server too (MOMO-US-410)? Docker Compose reads the same line.
has_voice() { case ":$(setting COMPOSE_FILE):" in *:compose.voice.yaml:*) ;; *) return 1 ;; esac; }
start_voice() {
  dc "$1" up -d --wait --wait-timeout 420 asr </dev/null >/dev/null 2>&1 && return 0
  dc "$1" logs --no-log-prefix --tail 3 asr 2>&1 | sed 's/^/    /' >&2 || true
  return 1
}
voice() {
  has_voice || fail '这台服务器不装语音识别。要装的话，在 .env 里填 COMPOSE_FILE=compose.yaml:compose.voice.yaml。'
  say '下载语音识别的模型，约 5 GB…'
  dc "$1" run --rm --no-deps -T asr-pull </dev/null >/dev/null 2>&1 || fail '模型没有下载成功，或者不是登记的那一份。再运行一次会接着下。'
  start_voice "$1" || fail '语音识别没有起来，原因见上面。聊天和千问不受影响。'
  say '语音识别已就绪。'
}

# Versions from before the console have none, and a rollback may lead to one of them.
has_console() { docker run --rm --network none "momo-server:$1" test -f apps/admin-api/dist/index.js </dev/null 2>/dev/null; }
programs() { if has_console "$1"; then say api worker admin web; else say api worker web; fi; }
# The running page of such a version, or of one with the console at a port of its own, has nothing under /admin/.
has_console_page() { dc "$1" exec -T web test -f /etc/caddy/console-path.caddy </dev/null 2>/dev/null; }
# Nor did the first consoles tell anyone about faults (MOMO-US-412).
has_watch() { docker run --rm --network none "momo-server:$1" test -f apps/admin-api/dist/watch.js </dev/null 2>/dev/null; }
# While the page is off on purpose, that is no fault.
tell_closed() {
  if [ ! -f state/closed ]; then rm -f evidence/closed; else [ -f evidence/closed ] || touch evidence/closed; fi
}
# What is missing before a crisis case reaches anyone, according to the running console.
duty_gaps() {
  dc "$1" exec -T admin node --input-type=module -e '
    const { loadPlan } = await import("/momo/packages/admission/dist/index.js");
    if (!loadPlan(process.env.MOMO_ONCALL_PLAN)) console.log("- 没有值班表。把 oncall.example.json 复制成 duty/oncall.json，填好真实的值班人");
    if (!process.env.MOMO_ADMIN_NOTIFY_URL) console.log("- 没有值班群。填 MOMO_ADMIN_NOTIFY_URL 和 MOMO_ADMIN_NOTIFY_KIND");
    ' </dev/null 2>/dev/null
}
# Can anybody open a case? Only the people on duty and administrators see them, and a restore turns everybody off.
desk_gap() {
  local all
  all=$(psql "$1" -c "select disabled_at is null,name from admin.operators where role in ('duty','admin')" </dev/null 2>/dev/null) ||
    { say '- 读不出后台账号，看 ./momo.sh logs postgres' && return; }
  case $'\n'$all in
    *$'\n''t|'*) ;;
    $'\n') say '- 没有能登录后台的值班账号，运行 ./momo.sh operator add <账号名> duty' ;;
    *) say '- 没有能登录后台的值班账号，运行 ./momo.sh operator enable <账号名>' ;;
  esac
}
# The chat service cannot see who is let into the console. So signup goes on when the last of them goes, and somebody has to
# be told.
tell_desk() {
  local gap
  gap=$(desk_gap "$1")
  case $gap in
    '') ;;
    *读不出*) say "注意：${gap#- }" ;;
    *)
      say "注意：危机个案现在没有人能打开，因为：
$gap"
      [ "$(switched "$1" registration 2>/dev/null)" != t ] || say '新的注册不会自己停下。补好以前，先运行 ./momo.sh signup close。'
      ;;
  esac
}
# The same, and whether they can open the case. Only `signup open` asks for the address of the console as well.
reach_gaps() {
  local address
  duty_gaps "$1" || say '- 读不出值班设置，看 ./momo.sh status'
  if ! address=$(page_setting "$1" '{MOMO_CONSOLE_DOMAIN:-$MOMO_ADMIN_DOMAIN}' 2>/dev/null); then
    say '- 读不出后台的网址，网页可能没有运行，看 ./momo.sh status'
  elif [ -z "$address" ]; then
    say '- 后台没有网址，值班的人打不开个案。填 MOMO_ADMIN_DOMAIN'
  fi
  desk_gap "$1"
  # The chat service of such a version does not ask for the note itself.
  [ -f evidence/duty.json ] || has_duty_test "$1" ||
    say '- 现在运行的版本发不了测试通知，不知道值班群收不收得到。部署新的版本，再运行 ./momo.sh duty test'
}
# What keeps new people out, by the settings of the programs that are running and not the ones .env may have got since.
signup_gaps() {
  dc "$1" exec -T api node apps/api/dist/signup-check.js </dev/null 2>/dev/null || say '- 读不出正在运行的设置，看 ./momo.sh status'
}
# Signup is on and takes nobody all the same. Whoever holds a code only reads that it is not open, so the operator is told
# why. With MOMO_SIGNUP=open nothing of it is asked for (D-41).
tell_stopped() {
  local gaps
  [ "$(switched "$1" registration 2>/dev/null)" = t ] || return 0
  gaps=$(signup_gaps "$1")
  case $gaps in '' | *MOMO_SIGNUP=open*) return 0 ;; esac
  say "注意：邀请注册开着，但现在不接受新的注册，因为：
$gaps"
}
# Versions from before the test notice (MOMO-US-206) cannot send one.
has_duty_test() { docker run --rm --network none "momo-server:$1" test -f apps/admin-api/dist/duty-test.js </dev/null 2>/dev/null; }
# Somebody chose who replies in a region, and that provider is off, as all of them are after a restore (MOMO-US-511). No
# notice goes out about it, because it was stopped on purpose, and every program is well.
tell_regions() {
  local silent
  silent=$(psql "$1" -c "select string_agg(g.name||' '||g.code,'、' order by g.code) from admin.regions g join admin.routes r on r.region=g.code
    where r.step='reply' and cardinality(r.providers)>0 and not exists(select 1 from admin.providers p where p.id=any(r.providers) and p.live is not null)" </dev/null 2>/dev/null) || silent=''
  [ -z "$silent" ] || say "注意：这些区域选的回复供应商没有启用，那里的人收不到回复，只有求助信息照常：${silent}。
用运维或管理员的账号登录后台，在「区域和供应商」里逐个看过，点「试一句」，再启用。"
}
# The mark of the group in .env. The running console has the one from the last deployment.
duty_mark() { dc "$1" run --rm --no-deps -T admin node apps/admin-api/dist/duty-test.js mark </dev/null 2>/dev/null; }
duty_moved() {
  local now
  now=$(dc "$1" exec -T admin node apps/admin-api/dist/duty-test.js mark </dev/null 2>/dev/null) || return 1
  [ "$now" != "$(duty_mark "$1" || true)" ]
}
# Did a test notice arrive at the group that is in .env now? The chat service reads the note, and takes nobody new without it
# (MOMO-US-206). It never gets the address, so a note about another group has to go before it starts. Versions from before
# the note do not look at it, and cannot say which group it is about.
check_duty_note() {
  local group
  [ -f evidence/duty.json ] && has_duty_test "$1" || return 0
  group=$(duty_mark "$1") || group=''
  [ -n "$group" ] && grep -qF "\"$group\"" evidence/duty.json || rm -f evidence/duty.json
}
duty_test() {
  local version said moved=''
  version=$(saved current)
  # What an earlier test proved still holds.
  has_duty_test "$version" || fail '现在运行的版本还不能发测试通知。部署新的版本，再运行一次。'
  ! duty_moved "$version" || moved='注意：.env 里的值班群和正在运行的不一样，还没有部署。这次用的是正在运行的那个群，部署以后要再发一次。'
  # Goes out even while the notices about faults are paused.
  said=$(dc "$version" exec -T admin node apps/admin-api/dist/duty-test.js </dev/null 2>/dev/null) || {
    # What arrived once proves nothing any more.
    rm -f evidence/duty.json
    fail "没有送到：${said:-后台没有运行，看 ./momo.sh status}。
送到以前不能打开邀请注册，已经打开的也不接受新的注册。${moved:+
$moved}"
  }
  printf '{ "at": "%s", "group": "%s" }\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$said" >evidence/duty.json.partial
  chmod 644 evidence/duty.json.partial
  place evidence/duty.json
  say '已送到值班群。请到群里看一眼，那条消息写着「测试消息」。'
  say "${moved:-换了值班群再部署以后，要重新发一次。}"
}
private_address() { [[ $1 =~ ^(0|10|127|169\.254|192\.168|172\.(1[6-9]|2[0-9]|3[01]))\. ]] && ! [[ $1 =~ [A-Za-z] ]]; }
# What one program says about its own settings. What Compose says when it does not get that far is not repeated here: for a
# quote without an end in .env it holds the value. The command in the message does the same once more and shows it.
own_problems() {
  dc "$1" run --rm --no-deps -T "$2" node --input-type=module -e '
    const { loadConfig } = await import(process.argv[1]);
    try { loadConfig(process.env); } catch (error) {
      if (!error.problems) throw error;
      for (const problem of error.problems) console.log("- " + problem);
    }' "/momo/apps/$3/dist/config.js" 2>/dev/null </dev/null ||
    say "- 读不出程序的设置，请运行 MOMO_VERSION=$1 docker compose run --rm --no-deps $2 node apps/$3/dist/config.js 看原因"
}
# What goes into the database. An empty password would not leave the one in force alone: PostgreSQL takes it away, and
# nobody gets in any more. An empty key for the console would be stored like any other.
password_problems() {
  local name value
  for name in MOMO_DB_ADMIN_PASSWORD MOMO_DB_MIGRATE_PASSWORD MOMO_DB_API_PASSWORD MOMO_DB_WORKER_PASSWORD MOMO_DB_CONSOLE_PASSWORD; do
    value=$(setting $name)
    if [ -z "$value" ]; then
      say "- 缺 ${name}（数据库口令）"
    elif ! [[ $value =~ ^[A-Za-z0-9_-]{16,128}$ ]]; then
      say "- $name 至少 16 位，只能用字母、数字、下划线和短横线"
    fi
  done
  ! has_console "$1" || [[ $(setting MOMO_ADMIN_ONCALL_KEY) =~ ^[A-Za-z0-9_-]{32,128}$ ]] ||
    say '- MOMO_ADMIN_ONCALL_KEY 没填，或者不是 32 位以上的字母、数字、下划线和短横线'
}

# Everything there is to fix, in one go. No value is ever printed.
all_problems() {
  local version=$1 problems='' name value
  value=$(password_problems "$version")
  [ -z "$value" ] || problems+="$value"$'\n'
  [[ $(setting MOMO_BACKUP_KEY) =~ ^[0-9a-f]{64}$ ]] || problems+='- MOMO_BACKUP_KEY 没填，或者不是 64 位十六进制数字'$'\n'
  [[ ,$(setting MOMO_BACKUP_KEY_OLD) =~ ^(,|(,[0-9a-f]{64})+)$ ]] || problems+='- MOMO_BACKUP_KEY_OLD 不是 64 位十六进制数字，几把之间用逗号隔开'$'\n'
  value=$(setting MOMO_DOMAIN)
  if ! [[ $value =~ ^[A-Za-z0-9.-]+$ ]]; then
    problems+='- MOMO_DOMAIN 没填，或者不是单独的域名或 IP（不带 https:// 和路径）'$'\n'
  elif private_address "$value"; then
    problems+='- MOMO_DOMAIN 填的是内网 IP，申请不到证书，要填公网 IP'$'\n'
  fi
  if has_console "$version"; then
    name=$(setting MOMO_ADMIN_DOMAIN)
    if [ -n "$name" ] && ! [[ $name =~ ^[A-Za-z0-9.-]+$ ]]; then
      problems+='- MOMO_ADMIN_DOMAIN 只填域名或公网 IP，不带 https://、端口和路径。没有子域名就填得和 MOMO_DOMAIN 一样'$'\n'
    elif private_address "$name"; then
      problems+='- MOMO_ADMIN_DOMAIN 填的是内网 IP，申请不到证书，要填公网 IP'$'\n'
    fi
    [[ $(setting MOMO_ADMIN_ALLOW) =~ ^[0-9A-Fa-f.:/\ ]*$ ]] || problems+='- MOMO_ADMIN_ALLOW 只能写 IP 或网段，用空格隔开'$'\n'
    value=$(own_problems "$version" admin admin-api)
    [ -z "$value" ] || problems+="$value"$'\n'
    if [ -f duty/oncall.json ]; then
      docker run --rm --network none -i "momo-server:$version" node --input-type=module -e '
        import { text } from "node:stream/consumers";
        const { parsePlan } = await import("/momo/packages/admission/dist/index.js");
        process.exit(parsePlan(JSON.parse(await text(process.stdin))) ? 0 : 1);
        ' <duty/oncall.json >/dev/null 2>&1 ||
        problems+='- duty/oncall.json 不能用。负责人和值班人要写真名，不能是「待定」，其余写法照 oncall.example.json'$'\n'
    fi
  fi
  # Neither of the two is needed to run. One without the other is a mistake.
  if [ -n "$(setting MOMO_OFFSITE)$(setting MOMO_BACKUP_DAYS)" ]; then
    value=$(offsite_problems)
    [ -z "$value" ] || problems+="$value"$'\n'
  fi
  value=$(own_problems "$version" api api)
  [ -z "$value" ] || problems+="$value"$'\n'
  printf %s "$problems"
}
check() {
  local problems name host
  problems=$(all_problems "$1")
  [ -z "$problems" ] || fail "没有部署，请先改好 .env：
$problems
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
# Written under another name, read back, and only then a backup. `pg_restore -l` stops after the table of contents. The rest
# is read as well: whether the file is whole shows only at its end, and `seal` must not lose its reader before that.
backup() {
  local version=$1 file
  file="backups/$(date -u +%Y%m%dT%H%M%SZ)-$2.momo"
  if dc "$version" exec -T postgres pg_dump -U postgres -d momo -Fc </dev/null | seal "$version" seal >"$file.partial" &&
    seal "$version" open <"$file.partial" | dc "$version" exec -T postgres sh -c 'pg_restore -l >/dev/null && cat >/dev/null'; then
    place "$file"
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
  local names name
  # Without the folder samples are made again after each start, which is no reason to stay down.
  samples "$1" </dev/null || true
  # The programs run as node and have to be able to read who is on duty, and what was proven (MOMO-US-206).
  mkdir -p evidence
  chmod 755 duty evidence
  tell_closed
  [ -n "$(setting MOMO_OFFSITE)" ] || rm -f evidence/offsite.json
  check_duty_note "$1"
  for name in duty/oncall.json evidence/409.json evidence/offsite.json evidence/pause.json; do [ ! -f $name ] || chmod 644 $name; done
  tell_backup || true
  names=$(programs "$1")
  # After a restore the page waits for `reopen`.
  [ ! -f state/closed ] || names=${names% web}
  case $names in *admin*) ;; *) dc "$1" rm -sf admin </dev/null >/dev/null 2>&1 || true ;; esac
  # shellcheck disable=SC2086
  dc "$1" up -d --wait --wait-timeout 180 $names </dev/null
}
# The end of the logs says why. They hold codes and names, never what anyone wrote.
explain() { dc "$1" logs --no-log-prefix --tail 15 api worker admin web 2>&1 | sed 's/^/    /' >&2 || true; }

# Neither stops a deployment: both can be put right while the programs run.
look() {
  local version=$1 gaps
  if [ -f state/closed ]; then
    say '注意：恢复以后服务还关着，外面打不开。运行 ./momo.sh reopen 重新开放。'
    return 0
  fi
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
  # Not `grep -q`: it leaves at the first match, and with pipefail whoever is still writing then counts as a failure.
  if [ "$(models_service)" = ollama ] && dc "$version" exec -T ollama ollama ps </dev/null 2>/dev/null |
    awk '/CPU/ { found = 1 } END { exit !found }'; then
    say '注意：千问没有全部放进显卡，会很慢。运行 nvidia-smi 看显存是不是被别的程序占了。'
  fi
  if has_voice; then
    start_voice "$version" || say '注意：自己的语音识别没有起来，原因见上面。打字聊天不受影响。'
  fi
  if has_console "$version"; then
    if [ -z "$(setting MOMO_ADMIN_DOMAIN)" ]; then
      say '注意：后台没有网址，谁都打不开。要用的话填 MOMO_ADMIN_DOMAIN。'
    elif ! has_console_page "$version"; then
      say '注意：这个版本的后台不在 /admin/ 下面，打不开。聊天照常。'
    else
      say "后台：https://$(setting MOMO_ADMIN_DOMAIN)/admin/"
      [ -n "$(setting MOMO_ADMIN_ALLOW)" ] || say '注意：后台在哪里都能打开。公开上线前要填 MOMO_ADMIN_ALLOW。'
    fi
    gaps=$(duty_gaps "$version") || gaps='- 读不出值班设置'
    if [ -n "$gaps" ]; then
      say "注意：出现危机个案时通知不到人：
$gaps"
    elif [ ! -f evidence/duty.json ]; then
      say '注意：还不知道通知能不能送到值班群。运行 ./momo.sh duty test 发一条测试通知。'
    fi
    tell_desk "$version"
  fi
  tell_regions "$version"
  tell_stopped "$version"
  [ -n "$(timer_time)" ] || say '注意：每日备份没有打开。填 MOMO_OFFSITE 和 MOMO_BACKUP_DAYS，再运行 ./momo.sh backup auto <时:分>。'
  # The first certificate can take a minute.
  names "$version" 30 || true
}
# Asks this machine for a name the way a browser would after looking it up. Says what is wrong, or nothing. Without the
# reason, a certificate that ran out looks the same as a server that is off (MOMO-US-412).
name_gap() {
  local port=${MOMO_HTTPS_PORT:-443} answer code=0
  # A proxy set in the shell, for pulling images, would look for this address on its own machine.
  answer=$(curl -sS --noproxy '*' ${MOMO_CURL_INSECURE:+-k} -o /dev/null -w '%{http_code}' --max-time 5 --connect-to "$1:$port:127.0.0.1:$port" "https://$1:$port/" 2>/dev/null) || code=$?
  case $code in
    0) [ "${answer:-200}" -lt 400 ] || say "注意：https://$1 有回答，但是回答的是错误 ${answer}，别人也打不开。看 443 端口是不是被别的程序占着，再运行 ./momo.sh logs web 看原因。" ;;
    51 | 60) say "注意：https://$1 的证书过期或不对，浏览器和手机 App 都会拦下来。先看 80 端口有没有放行，域名或 IP 是不是指向这台服务器，再运行 ./momo.sh logs web 看原因。" ;;
    *) say "注意：程序已经在运行，但 https://$1 还打不开。请检查域名或 IP 是不是这台服务器的，80 和 443 端口有没有放行。" ;;
  esac
}
# The page and the console can have a name each, with a certificate of its own. Tries so many times for both together.
names() {
  local version=$1 tries=$2 page console='' name gap bad=0
  command -v curl >/dev/null || return 0
  page=$(page_setting "$version" MOMO_DOMAIN 2>/dev/null) || page=$(setting MOMO_DOMAIN)
  ! has_console_page "$version" || console=$(page_setting "$version" '{MOMO_CONSOLE_DOMAIN:-$MOMO_ADMIN_DOMAIN}' 2>/dev/null) || console=''
  [ "$console" != "$page" ] || console=''
  for name in $page $console; do
    while gap=$(name_gap "$name") && [ -n "$gap" ] && [ "$tries" -gt 1 ]; do
      tries=$((tries - 1))
      sleep 2
    done
    if [ -n "$gap" ]; then
      say "$gap"
      bad=1
    elif [ "$name" = "$page" ]; then
      say "网页：https://$name"
    fi
  done
  return "$bad"
}

# The chat service and the console know each other by this key. The database keeps its digest.
service_key() {
  ! has_console "$1" ||
    printf "select admin.set_service_key('%s');\n" "$(setting MOMO_ADMIN_ONCALL_KEY)" | psql "$1" >/dev/null 2>&1
}
# roles.sql finds the passwords in the container of the database, which keeps those it was made with. This makes it again if
# .env has changed since, or the programs would start with others than the database gets.
database() { dc "$1" up -d --wait --wait-timeout 120 postgres </dev/null; }
# The passwords in .env, all of them or none. What is running has the old ones and cannot connect again after this, so it
# comes right before `start`.
passwords() { psql "$1" -1 -f - <roles.sql >/dev/null; }
# A release takes about 760 MB of its own, for good. The one that runs and the one a rollback leads to stay. Only versions
# from the history of this folder, so other people's images are safe, and without -f, so is one that is still in use.
drop_old() {
  local version old='' gone
  for version in $(awk '$2 == "deploy" && !seen[$3]++ { print $3 }' state/history); do
    case $version in "$(saved current)" | "$(saved previous)") ;; *) old+=" momo-server:$version momo-server-web:$version" ;; esac
  done
  [ -n "$old" ] || return 0
  # shellcheck disable=SC2086
  gone=$(docker image rm $old 2>/dev/null | sed -n 's/^Untagged: momo-server:/ /p' | tr -d '\n') || true
  [ -z "$gone" ] || say "已清掉更早版本的镜像：${gone# }"
}
deploy() {
  local next=$1 now count full
  [[ $next =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$ ]] || fail '版本名只能用字母、数字、点、下划线和短横线。'
  images "$next"
  files "$next"
  now=$(saved current)
  say '检查设置…'
  check "$next"
  [ -n "$now" ] || room
  # The version that runs brings nothing new. To deploy it again is how settings get in, and the way back after a restore.
  full=$(disk)
  [ -z "$full" ] || [ "$now" = "$next" ] || fail "没有部署，程序没有变。$full"
  [ -z "$full" ] || say "注意：$full"
  say '启动数据库…'
  database "$next" || fail '数据库没有起来，程序没有变。用 ./momo.sh logs postgres 看原因。'
  psql "$next" -v later=1 -f - <roles.sql >/dev/null || fail '数据库的角色没有设好，程序没有变。'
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
  service_key "$next" || fail "后台的密钥没有存进数据库，没有换成 ${next}。${now:+仍在运行 ${now}。}"
  passwords "$next" || fail "数据库的口令没有设好，没有换成 ${next}。${now:+仍在运行 ${now}。}"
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
  drop_old || true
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
  # A deployment that failed or was refused may have left new ones in .env, and the programs start with those.
  database "$back" && service_key "$back" && passwords "$back" ||
    fail '数据库没有起来，或者口令和密钥没有设好，没有回退，程序没有变。用 ./momo.sh logs postgres 看原因。'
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
  alerts_status "$back"
}

secrets() {
  local name file filled=''
  file=$(env_file)
  for name in MOMO_SESSION_KEY MOMO_BACKUP_KEY MOMO_DB_ADMIN_PASSWORD MOMO_DB_MIGRATE_PASSWORD MOMO_DB_API_PASSWORD MOMO_DB_WORKER_PASSWORD MOMO_DB_CONSOLE_PASSWORD MOMO_ADMIN_ONCALL_KEY MOMO_PROVIDER_KEY; do
    [ -z "$(setting $name)" ] || continue
    # Written with printf, so the value never becomes an argument other users of this machine could list.
    if grep -q "^$name=" .env; then
      while IFS= read -r line || [ -n "$line" ]; do
        case $line in "$name="*) printf '%s=%s\n' "$name" "$(random)" ;; *) printf '%s\n' "$line" ;; esac
      done <.env >"$file.partial"
      place "$file"
    else
      printf '%s=%s\n' "$name" "$(random)" >>.env
    fi
    filled+=" $name"
  done
  [ -n "$filled" ] || fail '没有空着的口令和密钥，什么都没有改。'
  say "已生成：$filled"
  case $filled in *BACKUP_KEY*) say '请把 MOMO_BACKUP_KEY 另存一份在这台服务器以外的地方。丢了它，备份就打不开。' ;; esac
  case $filled in *PROVIDER_KEY*) say 'MOMO_PROVIDER_KEY 也另存一份。丢了或者换了它，后台里填过的供应商密钥都要重新填，填好以前那些区域不回复。' ;; esac
}
random() { od -An -v -N 32 -t x1 /dev/urandom | tr -d ' \n'; }

# The console reads this one (MOMO-US-412). Nobody has to remember to turn the notices on again.
pause_alerts() {
  mkdir -p evidence
  chmod 755 evidence
  if [ "$1" = off ]; then
    rm -f evidence/pause.json
  else
    printf '{ "until": %s }\n' "$(($(clock) + $1 * 60))" >evidence/pause.json.partial
    chmod 644 evidence/pause.json.partial
    place evidence/pause.json
  fi
  alerts_status
}
# With a version, whether that one is there to send them.
alerts_status() {
  local until
  until=$(tr -dc 0-9 2>/dev/null <evidence/pause.json || true)
  if [ -z "$(setting MOMO_ADMIN_NOTIFY_URL)" ]; then
    say '故障通知：没有填值班群的地址，不会发'
  elif [ $# -gt 0 ] && ! has_watch "$1"; then
    say '故障通知：这个版本不会发'
  elif [ $# -gt 0 ] && [ -z "$(dc "$1" ps --status running -q admin </dev/null 2>/dev/null)" ]; then
    say '故障通知：后台没有运行，不会发'
  elif [ "${until:-0}" -gt "$(clock)" ]; then
    say "故障通知：暂停到 $(shown "$until")，到时间自己恢复"
  else
    say '故障通知：开'
  fi
}
status() {
  local now last
  now=$(saved current)
  [ ! -f state/closed ] || say "服务关着，外面打不开（$(saved closed)）。运行 ./momo.sh reopen 重新开放。"
  say "版本：${now}（上一个：$(saved previous | grep . || say 无)）"
  dc "$now" ps --format 'table {{.Service}}\t{{.Status}}'
  say "迁移：$(applied "$now" || say 读不出) 条已生效"
  case $(setting MOMO_SAFETY_PROVIDER) in
    local) say '安全检查：开' ;;
    *) say '安全检查：关（只限虚构账号调试）' ;;
  esac
  if has_console "$now"; then
    case $(switched "$now" debug) in
      t) say '调试开关：开（管理员可以看聊天、重置用户口令）' ;;
      f) say '调试开关：关' ;;
      *) say '调试开关：读不出' ;;
    esac
    tell_desk "$now"
  fi
  tell_regions "$now"
  tell_stopped "$now"
  last=$(find backups -name '*.momo' 2>/dev/null | sort | tail -n 1)
  say "最近的备份：${last:-没有}"
  backup_status
  [ ! -f state/backup-key.next ] || say '更换备份密钥没有做完。先把 .env 里的 MOMO_BACKUP_KEY 和 MOMO_BACKUP_KEY_OLD 分开另存到别处，再运行一次 ./momo.sh renew backup-key'
  [ ! -f state/new-passwords.next ] || say '更换测试账号的口令没有做完。再运行一次 ./momo.sh renew accounts'
  [ ! -f state/new-passwords ] || say '测试账号的新口令还在 state/new-passwords。存到别处以后删掉它'
  alerts_status "$now"
  say "试听录音：$(find samples -name '*.wav' 2>/dev/null | wc -l | tr -d ' ') 段，在 samples 目录"
  tell_disk
  # From the proxy to the API, the way a visitor's request goes. All of it can be well inside while nobody gets in.
  if dc "$now" exec -T web wget -q -O /dev/null http://127.0.0.1:8080/ </dev/null 2>/dev/null &&
    dc "$now" exec -T web wget -q -O /dev/null http://api:3000/health/ready </dev/null 2>/dev/null &&
    names "$now" 1; then
    say '就绪检查：通过'
  else
    say '就绪检查：没有通过'
    return 1
  fi
}

# A server in mainland China has to show its filing number (MOMO-US-404). Only a reminder: nobody can tell from here how far
# the filing is. It asks what is running, which .env may be ahead of. Where the server stands is an optional setting. While
# it is empty, the country of the users is the best guess.
tell_filing() {
  [ "$(dc "$1" exec -T api sh -c '[ -n "$MOMO_ICP_FILING" ] || printf %s "${MOMO_SERVER_COUNTRY:-$MOMO_SUPPORT_REGION}"' </dev/null 2>/dev/null)" != CN ] ||
    say '提醒：登录页还没有写网站备案号。服务器在境内要先办好备案，再填 MOMO_ICP_FILING，重新部署一次。'
}
switched() { psql "$1" -c "select admin.switch_on('$2')" </dev/null; }
signup() {
  local version open blockers missing later='' anyone=''
  version=$(saved current)
  blockers=$(signup_gaps "$version")
  # Open to anyone while debugging (D-41). It asks for nothing else, but says what is missing. The program says so itself: a
  # version from before D-41 gets the setting too and goes on asking for an invitation.
  case $blockers in *MOMO_SIGNUP=open*) anyone=1 ;; esac
  case $1 in
    open)
      # Both programs may miss the roster.
      missing=$(printf '%s\n' "$blockers" "$(reach_gaps "$version")" | awk 'NF && !seen[$0]++')
      # Once signup was open, `reopen` wants the launch check to pass (MOMO-US-508). Better known now than after a restore.
      # The restore itself closes the debug switch. What cannot be read now is among the missing already.
      later=$(launch_problems "$version") || later=''
      later=$(printf '%s\n' "$later" | grep -v '^- 调试开关还开着' | grep -vxF -e "$missing" || true)
      [ -z "$later" ] || later="打开过注册的服务器，从备份恢复以后要通过上线检查才能重新开放。照现在的设置，到时还会被这些拦下：
$later"
      if [ -n "$anyone" ]; then
        psql "$version" -c "select admin.set_switch('registration',true)" </dev/null >/dev/null
        now_public
        say '注册已对所有人开放，不用邀请码。停下来用 ./momo.sh signup close。'
        say "这只适合调试。正式上线前还差：
${missing}"
        [ -z "$later" ] || say "$later"
        tell_filing "$version"
        return
      fi
      [ -z "$missing" ] || fail "没有打开邀请注册，还差：
${missing}
都补好以后再来打开。改了 .env 的话，要先重新部署一次。${later:+
$later}"
      psql "$version" -c "select admin.set_switch('registration',true)" </dev/null >/dev/null
      now_public
      say '邀请注册已打开。拿到邀请码的人可以注册了。'
      say '有两条只在打开时核对：后台有网址，有值班员或管理员能登录。以后没有了，注册不会自己停，要先运行 ./momo.sh signup close。'
      say '别的条件以后少了一条，新的注册会自动停下。'
      say '提醒：打开前，负责人要按准入清单确认过。'
      tell_filing "$version"
      [ -z "$later" ] || say "$later"
      ;;
    close)
      psql "$version" -c "select admin.set_switch('registration',false)" </dev/null >/dev/null
      say '注册已关闭。已经发出的邀请码现在不能用。'
      ;;
    status)
      open=$(switched "$version" registration) || fail '读不出状态。'
      case $open:$anyone in t:1) say '注册：开，谁都可以注册' ;; t:) say '邀请注册：开' ;; *) say '注册：关' ;; esac
      [ "$open" != t ] || [ -n "$anyone" ] || [ -z "$blockers" ] || say "现在不接受新的注册，因为：
${blockers}"
      [ "$open" != t ] || tell_desk "$version"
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
  # Whoever gets the code only reads that it cannot be used.
  if [ "$(switched "$(saved current)" registration 2>/dev/null)" = f ]; then
    say '注意：注册现在关着，这个码要等 ./momo.sh signup open 以后才能用。'
  else
    tell_stopped "$(saved current)"
    tell_desk "$(saved current)"
  fi
}
uninvite() {
  [ "$(psql "$(saved current)" -c "select admin.revoke_invitation(null,'服务器命令','$1')" </dev/null)" = t ] ||
    fail '没有这个编号，或者它已经作废了。'
  say '邀请码已作废。'
}

operator() {
  local version name=${2:-} known words again kept
  version=$(saved current)
  has_console "$version" || fail '现在运行的版本还没有后台。'
  if [ "$1" = list ]; then
    psql "$version" -F '  ' -c "select name,case role when 'admin' then '管理员' when 'ops' then '运维' else '值班员' end,case when disabled_at is null then '可用' else '已停用' end
      from admin.operators order by name" </dev/null
    return
  fi
  known=$(psql "$version" -c "select count(*) from admin.operators where name='$name'" </dev/null) || fail '读不出后台账号，没有改动。'
  case $1:$known in
    add:1) fail "已经有 $name 了。换口令用 operator password，启用用 operator enable。" ;;
    add:0) ;;
    *:0) fail "没有 $name 这个后台账号。" ;;
  esac
  case $1 in
    enable | disable)
      known=$(psql "$version" -c "select admin.set_operator('$name',$([ "$1" = enable ] && say true || say false))" </dev/null) || fail '没有改动。'
      case $known:$1 in
        t:enable) say "$name 可以登录后台了。" ;;
        t:disable) say "$name 已停用，正在用的登录也结束了。" ;;
        *) say "$name 本来就是这样，没有改动。" ;;
      esac
      [ "$1" = enable ] || tell_desk "$version"
      return
      ;;
  esac
  # The password goes from the keyboard to one program that keeps nothing. It is in no argument, no file and no log.
  if [ -t 0 ]; then
    IFS= read -rsp '口令（12 到 128 位，输入时不显示）：' words
    printf '\n再输一次：' >&2
    IFS= read -rs again
    printf '\n' >&2
    [ "$words" = "$again" ] || fail '两次输入的不一样，没有改动。'
  else
    IFS= read -r words || true
  fi
  kept=$(printf '%s\n' "$words" | docker run --rm -i --network none "momo-server:$version" node apps/admin-api/dist/operator-key.js "$name") ||
    fail '没有改动。'
  printf "select admin.save_operator('%s','%s','%s','%s');\n" "$name" "${3:-duty}" "${kept% *}" "${kept#* }" |
    psql "$version" >/dev/null 2>&1 || fail '没有存进数据库，没有改动。'
  case $1:${3:-} in
    add:admin) say "已开后台账号 ${name}，管理员。" ;;
    add:ops) say "已开后台账号 ${name}，运维。" ;;
    add:*) say "已开后台账号 ${name}，值班员。" ;;
    *)
      say "$name 的口令已换，原来的登录都结束了。"
      # As after a restore. Whoever only tries the new password would look for the mistake there.
      [ "$(psql "$version" -c "select disabled_at is null from admin.operators where name='$name'" </dev/null)" != f ] ||
        say "注意：$name 现在是停用的，用新口令也登录不了。要让他进来，再运行 ./momo.sh operator enable $name"
      ;;
  esac
}

debug() {
  local version
  version=$(saved current)
  has_console "$version" || fail '现在运行的版本还没有后台。'
  case $1 in
    open)
      psql "$version" -c "select admin.set_switch('debug',true)" </dev/null >/dev/null
      say '调试开关已打开。管理员可以在后台看聊天、重置用户口令，只限同意过说明的账号。'
      say '用户看到的说明会改成「工作人员可以看到聊天内容」。公开上线前要关闭。'
      ;;
    close)
      psql "$version" -c "select admin.set_switch('debug',false)" </dev/null >/dev/null
      say '调试开关已关闭。工作人员看不到聊天，也不能重置口令，没用过的临时口令一起失效。'
      ;;
    status)
      case $(switched "$version" debug) in t) say '调试开关：开' ;; f) say '调试开关：关' ;; *) fail '读不出状态。' ;; esac
      ;;
  esac
}

# What the page starts with. After a restore it is not running yet.
page_setting() {
  if [ -f state/closed ]; then
    dc "$1" run --rm --no-deps -T web sh -c "printf %s \"\$$2\"" </dev/null 2>/dev/null
  else
    dc "$1" exec -T web sh -c "printf %s \"\$$2\"" </dev/null
  fi
}
# Before anyone from the public comes in (MOMO-US-508). It asks the programs that are running, not .env, which may have
# changed since. Prints what is missing. Without an answer it prints why and fails. With `restored` it leaves out what
# only the console can mend, which opens together with the page.
launch_problems() {
  local version=$1 problems address domain allow gaps
  has_console "$version" || { say '现在运行的版本还没有后台，不能检查。' && return 1; }
  problems=$(dc "$version" exec -T api node apps/api/dist/signup-check.js ${2:+"$2"} </dev/null 2>/dev/null) ||
    { say '读不出正在运行的设置，没有通过。请看 ./momo.sh status。' && return 1; }
  case $(switched "$version" debug) in
    f) ;;
    t) problems+=$'\n''- 调试开关还开着，工作人员能看聊天、重置口令。运行 ./momo.sh debug close' ;;
    *) say '读不出调试开关，没有通过。' && return 1 ;;
  esac
  # The page may still be the one from before /admin/, which calls it by its name in .env.
  address=$(page_setting "$version" '{MOMO_CONSOLE_DOMAIN:-$MOMO_ADMIN_DOMAIN}') || { say '读不出后台的网址，没有通过。' && return 1; }
  domain=$(page_setting "$version" MOMO_DOMAIN) || { say '读不出网页的网址，没有通过。' && return 1; }
  # A fault in the chat page could then act for whoever is signed in to the console (D-40).
  [ -z "$address" ] || [ "$address" != "$domain" ] ||
    problems+=$'\n''- 后台和聊天页在同一个网址上。MOMO_ADMIN_DOMAIN 换成一个子域名，再部署一次'
  allow=$(page_setting "$version" MOMO_ADMIN_ALLOW) || { say '读不出后台的来源限制，没有通过。' && return 1; }
  case " $allow " in
    '  ' | *'/0 '*) [ -z "$address" ] || problems+=$'\n''- 后台在哪里都能打开。填 MOMO_ADMIN_ALLOW，再部署一次' ;;
  esac
  gaps=$(duty_gaps "$version") || { say '读不出值班设置，没有通过。' && return 1; }
  # The chat service and the console may both miss the roster.
  printf '%s\n' "$problems" "$gaps" "$(desk_gap "$version")" | awk 'NF && !seen[$0]++'
}
launch_check() {
  local problems
  problems=$(launch_problems "$(saved current)") || fail "$problems"
  [ -z "$problems" ] || fail "没有通过，还差：
$problems"
  now_public
  say '通过。调试开关、模型和后台的访问来源都已收紧。'
  say '提醒：这条命令只看设置。具名人员的签字、评测和值班演练要另外确认。'
}

command=${1:-}
[ $# -eq 0 ] || shift
case $command:$# in
  secrets:0 | backup:[012] | restore:[12] | reopen:[01] | deletion:[12] | rollback:0 | status:0 | models:1 | voice:1 | deploy:1 | account:1 | app:2 | signup:1 | invite:2 | uninvite:1 | operator:[123] | debug:1 | launch-check:0 | alerts:2 | duty:1 | renew:[1-9] | renew:[1-9][0-9] | logs:0 | logs:1) need_env ;;
  *) fail "$usage" ;;
esac
case $command in secrets | alerts) ;; *) need_docker ;; esac
case $command in secrets | deploy | models | voice | alerts) ;; *) need_version ;; esac
case $command:${1:-} in
  backup:register | backup:list | deletion:list) mkdir -p state backups ;;
  backup:daily)
    mkdir -p state
    wait_turn
    lock
    ;;
  secrets:* | deploy:* | models:* | voice:* | rollback:* | backup:* | restore:* | reopen:* | deletion:* | renew:* | duty:*) lock ;;
esac
case $command in
  secrets) secrets ;;
  deploy) deploy "$1" ;;
  models)
    images "$1"
    models "$1"
    ;;
  voice) voice "$1" ;;
  rollback) rollback ;;
  backup)
    case ${1:-}:$# in
      :0)
        backup "$(saved current)" manual || fail '备份没有成功。'
        say "备份在 $made"
        ;;
      daily:1)
        daily
        # A change of the key that was stopped before is at its end now, too.
        end_key_change
        ;;
      auto:2)
        [[ $2 =~ ^(off|([01][0-9]|2[0-3]):[0-5][0-9])$ ]] || fail '时间写成 03:30 这样，停掉写 off。'
        auto "$2"
        ;;
      list:1) backup_list ;;
      # For the timer.
      register:1) register ;;
      *) fail "$usage" ;;
    esac
    ;;
  restore)
    [[ ${2:-lost} = lost ]] || fail "$usage"
    restore "$(saved current)" "$1" "${2:-}"
    ;;
  reopen)
    [[ ${1:-debug} = debug ]] || fail "$usage"
    reopen "${1:-}"
    ;;
  deletion)
    case $1:$# in
      list:1) deletion_list "$(saved current)" ;;
      finish:2)
        [[ $2 =~ ^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$ ]] || fail '编号的格式不对，用 ./momo.sh deletion list 可以看到。'
        deletion_finish "$(saved current)" "$2"
        ;;
      *) fail "$usage" ;;
    esac
    ;;
  status) status ;;
  alerts)
    [ "$1" = pause ] || fail "$usage"
    [[ $2 =~ ^(off|[1-9][0-9]{0,3})$ ]] && { [ "$2" = off ] || [ "$2" -le 1440 ]; } || fail '分钟填 1 到 1440，马上恢复写 off。'
    pause_alerts "$2"
    ;;
  duty)
    [ "$1" = test ] || fail "$usage"
    duty_test
    ;;
  account) dc "$(saved current)" exec -T api node apps/api/dist/accounts.js create "$1" </dev/null ;;
  app)
    [[ $1 =~ ^(ios|android)$ && $2 =~ ^[0-9]{1,4}(\.[0-9]{1,4}){2}$ ]] || fail "$usage"
    # This can lock out every phone. The version before goes into the record of operators, or nothing is changed.
    psql "$(saved current)" >/dev/null <<SQL || fail '没有改成，还是原来的最低版本。'
with old as (select minimum from app_versions where platform='$1'),
  new as (insert into app_versions(platform,minimum) values ('$1','$2')
    on conflict (platform) do update set minimum=excluded.minimum,changed_at=now())
select admin.command('app_minimum','$1',jsonb_build_object('from',(select minimum from old),'to','$2'));
SQL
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
  operator)
    case $1:$# in
      list:1) ;;
      add:3) [[ $3 =~ ^(duty|ops|admin)$ ]] || fail "$usage" ;;
      password:2 | enable:2 | disable:2) ;;
      *) fail "$usage" ;;
    esac
    [ $# -eq 1 ] || [[ $2 =~ ^[a-z0-9_-]{1,32}$ ]] || fail '后台账号名只能用小写字母、数字、下划线和短横线，最长 32 位。'
    operator "$@"
    ;;
  debug)
    [[ $1 =~ ^(open|close|status)$ ]] || fail "$usage"
    debug "$1"
    ;;
  launch-check) launch_check ;;
  renew)
    case $1:$# in
      backup-key:1) renew_backup_key ;;
      accounts:*)
        for name in "${@:2}"; do [[ $name =~ ^[a-z0-9_-]{1,32}$ ]] || fail '账号名只能用小写字母、数字、下划线和短横线，最长 32 位。'; done
        renew_accounts "${@:2}"
        ;;
      *) fail "$usage" ;;
    esac
    ;;
  logs) dc "$(saved current)" logs --tail 200 "$@" ;;
esac
