# shellcheck shell=bash
# Backups away from this server, their removal, and the way back (MOMO-US-402). A part of momo.sh, never run by itself.

# One night may go wrong before the copy counts as missing. The API uses the same 36 hours (MOMO-US-206).
copy_lasts=129600

clock() { date +%s; }
# Linux first, then the Mac the drills run on.
stamp() { date -u -d "@$1" +%Y%m%dT%H%M%SZ 2>/dev/null || date -u -r "$1" +%Y%m%dT%H%M%SZ; }
shown() { date -d "@$1" '+%Y-%m-%d %H:%M' 2>/dev/null || date -r "$1" '+%Y-%m-%d %H:%M'; }
# The name says when it was made, so nothing here trusts the time on a file, which changes when it is carried around.
is_backup() { [[ $1 =~ ^[0-9]{8}T[0-9]{6}Z-[A-Za-z0-9._-]+\.momo$ ]]; }
root() { dc "$(saved current)" exec -T postgres psql -X -q -A -t -v ON_ERROR_STOP=1 -U postgres -d postgres "$@"; }

# ---------- The other place ----------
# Where copies go and how long they stay is the operator's decision. There is no default for either.
offsite_problems() {
  local at days host
  at=$(setting MOMO_OFFSITE)
  days=$(setting MOMO_BACKUP_DAYS)
  if [ -z "$at" ]; then
    say '- 没填 MOMO_OFFSITE，备份不知道复制到哪里。填另一台机器的 ssh://账号@地址/目录，或者挂载到这台服务器上的网络存储目录'
  elif [[ $at == *..* ]] || ! [[ $at =~ ^(ssh://[A-Za-z0-9_][A-Za-z0-9._-]*@[A-Za-z0-9][A-Za-z0-9.-]*(:[0-9]{1,5})?)?(/[A-Za-z0-9._-]+)+/?$ ]]; then
    say '- MOMO_OFFSITE 要写成 ssh://账号@地址/目录 或者 /挂载的目录，只能用字母、数字、点、下划线和短横线'
  elif [[ $at == ssh://* ]]; then
    host=${at#*@}
    host=${host%%/*}
    case ${host%%:*} in
      localhost | 127.* | "$(setting MOMO_DOMAIN)") say '- MOMO_OFFSITE 填的是这台服务器自己。它坏了，备份会一起丢' ;;
    esac
  fi
  [[ $days =~ ^[1-9][0-9]{0,2}$ && $days -le 365 ]] || say '- 没填 MOMO_BACKUP_DAYS，备份不知道留几天。填 1 到 365'
}
# Runs a line of shell where the copies are. The address was checked above, so it can stand in the line as it is. What
# went wrong is in state/offsite.log.
away() {
  local at host port=22 source
  at=$(setting MOMO_OFFSITE)
  if [[ $at == ssh://* ]]; then
    host=${at#ssh://}
    at=/${host#*/}
    host=${host%%/*}
    [[ $host != *:* ]] || port=${host##*:}
    # Nobody is there at night to answer a question, and a connection that hangs must not hold up the next night.
    ssh -o BatchMode=yes -o ConnectTimeout=15 -o ServerAliveInterval=15 -o ServerAliveCountMax=4 -p "$port" "${host%%:*}" \
      "umask 077 && mkdir -p $at && cd $at && $1" 2>state/offsite.log
  else
    # While the share is not mounted, its folder is an ordinary one on this very disk.
    source=$(df -P "$at" 2>/dev/null | awk 'NR == 2 { print $1 }')
    case $source in
      //*) ;;
      '' | /* | tmpfs | devtmpfs | overlay | shm | none)
        say "$at 不是挂载好的网络存储" >state/offsite.log
        return 1
        ;;
    esac
    (cd "$at" && umask 077 && sh -c "$1") 2>state/offsite.log
  fi
}
there() { away 'ls -1A' </dev/null; }
# Under another name first, and read back whole. Only then may it take its place.
bring() { away "cat >$2.partial" <"$1" && away "cat $2.partial" </dev/null | cmp -s - "$1"; }
put() { bring "$1" "$2" && away "mv -f $2.partial $2" </dev/null; }

# ---------- Keys that were replaced ----------
# The one in use first, then every other one in the file, on however many lines they are. What was closed before a change
# still needs the one from then (MOMO-US-413). A wrong key shows only at the end of a file, so each is tried on all of it.
backup_keys() {
  local file=${1:-.env}
  {
    sed -n 's/^MOMO_BACKUP_KEY=//p' "$file" | tail -n 1
    # The last line may have no end.
    echo
    sed -n -e 's/^MOMO_BACKUP_KEY=//p' -e 's/^MOMO_BACKUP_KEY_OLD=//p' "$file"
  } | tr -c '0-9A-Za-z' '\n' | awk 'NF && !seen[$0]++'
}
key_of() {
  local key
  for key in $(backup_keys); do
    if seal "$1" open "$key" <"$2" >/dev/null 2>&1; then say "$key" && return; fi
  done
  return 1
}

# ---------- The register of deletions and revocations ----------
# It has to know more than any backup, so it is copied on its own, minutes after a change. Beside it is a note with the
# time and the head that was confirmed. The two together show a register that was cut short or put back from earlier.
# If the first copy was cut off between the two, the note is still waiting under its other name.
register_marker() {
  local note
  note=$(away 'if [ -s register.checked ]; then cat register.checked
    elif [ ! -e register.momo ]; then :
    elif [ -s register.checked.partial ]; then cat register.checked.partial
    else echo lost; fi' </dev/null) || return 1
  [ -z "$note" ] || [[ $note =~ ^[0-9]{8}T[0-9]{6}Z\ [0-9]+\ ([0-9a-f]{64}|genesis)$ ]] || note=broken
  say "$note"
}
read_register() { dc "$1" run --rm --no-deps -T migrate node dist/replay.js read </dev/null 2>/dev/null; }
# Is this place in a register ours? Every digest stands on all before it, so then everything up to there is ours too.
knows() {
  [ "$(psql "$1" -c "select $2=0 and '$3'='genesis' or exists(select 1 from recovery.journal where seq=$2 and digest='$3')" </dev/null 2>/dev/null)" = t ]
}
# What the register over there says. Bash complains about the bytes a wrong key turns up.
far_register() {
  local key copy
  for key in $(backup_keys); do
    if { copy=$(away 'cat register.momo' </dev/null | seal "$1" open "$key"); } 2>/dev/null; then say "$copy" && return; fi
  done
  return 1
}
# Without a readable note the register over there speaks for itself, once it has been opened to its end. One without entries
# could be anybody's. It counts only when it says nothing at all, so that nothing can be lost with it.
own_register() {
  local copy shape='^\{"head":\{"seq":([1-9][0-9]*),"digest":"([0-9a-f]{64})"\},'
  copy=$(far_register "$1") || return 1
  [ "$copy" != '{"head":{"seq":0,"digest":"genesis"},"journal":[],"sent":[]}' ] || return 0
  [[ ${copy:0:200} =~ $shape ]] && knows "$1" "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}"
}
# Says what went wrong, or nothing.
copy_register() {
  local version=$1 head kept note copy seq digest place='' told='' now
  now=$(clock)
  head=$(psql "$version" -F ' ' -c 'select seq,digest from recovery.head' </dev/null 2>/dev/null) || head=''
  [ -n "$head" ] || { say '读不出数据库里的删除登记' && return; }
  kept=$(saved register)
  # Nothing new, and confirmed within the hour.
  [ "${kept#* }" != "$head" ] || [ $((now - ${kept%% *})) -ge 3600 ] || return 0
  # Versions before this one did not write down that they let people in.
  [ "$(was_public "$version" 2>/dev/null)" != t ] || keep_public
  note=$(register_marker) || { say '连不上服务器外的存放位置，删除登记没有复制。原因在 state/offsite.log' && return; }
  # A new, empty server with the old settings would otherwise put its empty register in place of the only full one.
  if [ "$note" = broken ]; then
    own_register "$version" || {
      say '服务器外的删除登记缺了核对记录，也认不出是不是这个数据库写的，没有动它。这是新装的服务器的话，先从备份恢复。确定就是这台服务器写的，到存放的地方给 register.momo 和 register.checked（有的话）的名字后面加上 .old，下一次会重新放一份'
      return
    }
  elif [ -n "$note" ]; then
    read -r _ seq digest <<<"$note"
    knows "$version" "$seq" "$digest" || {
      say '服务器外的删除登记比这个数据库新，或者对不上，没有动它。这是新装的服务器的话，先从备份恢复'
      return
    }
  fi
  # The note alone is not enough: the file may be damaged, closed with a key that was changed since, or older than the note
  # when the connection went after the note was written and before the new file took its place.
  if [ "${note#* }" != "$head" ] || ! { copy=$(away 'cat register.momo' </dev/null | seal "$version" open); } 2>/dev/null ||
    [[ $copy != "{\"head\":{\"seq\":${head% *},\"digest\":\"${head#* }\"},"* ]]; then
    if ! read_register "$version" | seal "$version" seal >state/register.momo; then
      rm -f state/register.momo
      # The register is read with the password in .env, which the database learns only from a deployment.
      say "删除登记没有读出来，或者没有加密成功。改过 .env 里的数据库口令、还没有部署的话，先运行 ./momo.sh deploy ${version}"
      return
    fi
    bring state/register.momo register.momo || { say '删除登记没有复制到服务器外' && return; }
    rm -f state/register.momo
    place='mv -f register.momo.partial register.momo && '
  fi
  [ ! -f state/public ] || told=" && $(tell_public)"
  # One command for both files, with the note written before either takes its place. Whenever the connection goes, what is
  # over there can still be told from the register of another database.
  away "echo '$(stamp "$now") $head' >register.checked.partial && ${place}mv -f register.checked.partial register.checked$told" </dev/null ||
    { say '删除登记和它的核对记录没有放到服务器外' && return; }
  save register "$now $head"
}
# Real people from now on: a restore may no longer open this server the way it opens one for debugging (MOMO-US-508). The
# other place is told too, for the server that may have to take over from this one. If it cannot be reached now, the
# register takes it along next time.
now_public() {
  keep_public
  rm -f state/register
  [ -n "$(offsite_problems)" ] || away "$(tell_public)" </dev/null || true
}
keep_public() { [ -f state/public ] || save public "$(date -u +%Y-%m-%dT%H:%M:%SZ)"; }
tell_public() { say "echo '$(saved public)' >register.public"; }
# What the database knows about it: signup was opened at some time, or somebody came in with an invitation.
was_public() {
  psql "$1" -c "select exists(select 1 from admin.invitations where used>0) or
    exists(select 1 from admin.audit where action='switch' and target='registration' and detail->>'to'='true')" </dev/null
}
# One at a time, or an older copy could land on a newer one.
register_turn() {
  # Left behind by a run that was killed.
  [ -z "$(find state/register-lock -maxdepth 0 -mmin +30 2>/dev/null)" ] || rmdir state/register-lock
  mkdir state/register-lock 2>/dev/null
}
wait_register_turn() { for _ in $(seq 60); do register_turn && return || sleep 2; done; }
# From the timer, every five minutes. Another command may be busy with the database, and then the next time will do.
register() {
  local problem
  [ ! -d state/lock ] || return 0
  register_turn || return 0
  trap 'rmdir state/register-lock 2>/dev/null || true' EXIT
  problem=$(offsite_problems)
  [ -n "$problem" ] || problem=$(copy_register "$(saved current)")
  [ -n "$problem" ] || {
    rm -f state/register-problem
    return 0
  }
  save register-problem "$(shown "$(clock)") $problem"
  fail "$problem"
}

# ---------- Every night ----------
# For the console, which tells the people on duty (MOMO-US-412). Only the kind of trouble and when: the sentence in
# state/backup-problem can name the place the copies go to.
tell_backup() {
  local daily=false last watched kind since
  if [ -n "$(timer_time)" ]; then
    daily=true
    [ -f state/backup-watched ] || save backup-watched "$(clock)"
  fi
  # Before the first backup, the wait counts from when the timer was set.
  last=$(saved backup-ok)
  watched=$(saved backup-watched)
  [ "${last:-0}" -ge "${watched:-0}" ] || last=$watched
  read -r kind since <<<"$(saved backup-kind)"
  if [ -n "$kind" ]; then kind="\"$kind\""; else kind=null since=null; fi
  printf '{ "daily": %s, "last": %s, "problem": %s, "since": %s }\n' "$daily" "${last:-0}" "$kind" "$since" >evidence/backup.json.partial
  chmod 644 evidence/backup.json.partial
  place evidence/backup.json
}
# What it could not finish stays written down until a later run finishes. That includes being killed halfway.
# The kind is `failed`, `offsite` or `expired`. The same trouble as last time goes on counting from then.
broken() {
  save backup-problem "$(shown "$(clock)") $2"
  [[ $(saved backup-kind) = "$1 "* ]] || save backup-kind "$1 $(clock)"
  tell_backup || true
  fail "$2"
}
# Everything older than the days that were chosen, here and there. Only names we gave are touched.
expire() {
  local version=$1 limit name names databases gone=''
  limit=$(stamp $(($(clock) - $(setting MOMO_BACKUP_DAYS) * 86400)))
  for name in $(ls -1A backups); do
    if is_backup "${name%.partial}" && { [[ $name == *.partial ]] || [[ ${name%%-*} < $limit ]]; }; then rm -f "backups/$name" || return 1; fi
  done
  names=$(there) || return 1
  for name in $names; do
    if is_backup "${name%.partial}" && { [[ $name == *.partial ]] || [[ ${name%%-*} < $limit ]]; }; then gone+=" $name"; fi
  done
  [ -z "$gone" ] || away "rm -f$gone" </dev/null || return 1
  # A database a restore had to leave behind is an old backup too.
  drop_unfinished || return 1
  databases=$(old_databases before) || return 1
  for name in $databases; do
    [[ $(tr 'a-z' 'A-Z' <<<"${name##*_}") > $limit ]] || root -c "drop database $name with (force)" </dev/null || return 1
  done
}
old_databases() { root -c "select datname from pg_database where datname like 'momo\_$1\_%'" </dev/null; }
# Left behind by a restore that was killed. It holds an old backup, and its name does not say how old. Only one command at
# a time gets this far, so nobody is still working on it.
drop_unfinished() {
  local name names
  names=$(old_databases restore) || return 1
  for name in $names; do root -c "drop database $name with (force)" </dev/null || return 1; done
}
# A deployment may be running. It ends within minutes, unless it was killed and left its lock behind.
wait_turn() {
  for _ in $(seq 60); do
    [ -d state/lock ] || return 0
    sleep 30
  done
  broken failed '等了半小时，另一条命令一直没有结束。确定没有的话，删掉 state/lock'
}
daily() {
  local version problem
  version=$(saved current)
  save backup-problem "$(shown "$(clock)") 开始的那一次没有做完"
  problem=$(offsite_problems)
  [ -z "$problem" ] || broken offsite "$problem"
  say '备份…'
  backup "$version" daily || broken failed '备份没有成功'
  say '复制删除和撤权的登记…'
  # Not only what changed since the last five minutes: look at all of it once a day.
  rm -f state/register
  wait_register_turn
  problem=$(copy_register "$version")
  rmdir state/register-lock 2>/dev/null || true
  [ -z "$problem" ] || broken offsite "$problem"
  say '复制到服务器外…'
  put "$made" "${made##*/}" || broken offsite "备份做好了，在 ${made}，但没有复制到服务器外。原因在 state/offsite.log"
  # There is a new one now, even if the old ones stay.
  save backup-ok "$(clock)"
  say '清掉过期的…'
  expire "$version" || broken expired '备份已经复制，但过期的没有清干净'
  rm -f state/backup-problem state/backup-kind state/register-problem
  tell_backup
  # The API reads this one, as another user.
  printf '{ "at": "%s" }\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >evidence/offsite.json.partial
  chmod 644 evidence/offsite.json.partial
  place evidence/offsite.json
  say "完成。${made##*/} 在这台服务器和服务器外各有一份，留 $(setting MOMO_BACKUP_DAYS) 天。"
}
# This server's own timer. Other people's lines in it are not ours to lose. Every account has a crontab of its own and sees
# no other, so `auto` leaves a note with the time and whose it is. Without one, as from before, only the own one counts.
timer_mark() { say "# momo-server $PWD"; }
timer_owner() { saved timer | cut -d ' ' -f 2; }
timer_elsewhere() { [[ -n $(timer_owner) && $(timer_owner) != "$(id -un)" ]]; }
own_timer() {
  { crontab -l 2>/dev/null || true; } | awk -v end=" backup daily >state/daily.log 2>&1 $(timer_mark)" \
    'substr($0, length($0) - length(end) + 1) == end { printf "%02d:%02d", $2, $1 }'
}
timer_time() { if timer_elsewhere; then saved timer | cut -d ' ' -f 1; else own_timer; fi; }
# From before the note: two accounts may have turned it on, each without seeing the other.
timer_twice() { timer_elsewhere && [ -n "$(own_timer)" ]; }
auto() {
  local mark lines problem other more path='PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin'
  command -v crontab >/dev/null || fail '这台服务器没有 crontab，不能定时。先装上 cron，或者自己每天运行 ./momo.sh backup daily，每 5 分钟运行 ./momo.sh backup register。'
  [[ $PWD =~ ^[A-Za-z0-9._/-]+$ ]] || fail '这个目录的路径里有特殊字符，不能写进 crontab。'
  other="每日备份已经由账号 $(timer_owner) 打开了，每天 $(timer_time)。"
  # Its own an account may always take back. The other one goes on, and so do the notices about it.
  if timer_elsewhere && { [ "$1" != off ] || ! timer_twice; }; then
    more='再开一个，每天就会备份两次。'
    ! timer_twice || more='这个账号里也有一个以前开的，现在每天备份两次。运行 ./momo.sh backup auto off 停掉它，另一个不受影响。'
    [ "$1" != off ] || more=''
    ! id -u "$(timer_owner)" >/dev/null 2>&1 || fail "没有改动。$other$more
要改时间或者停掉，用 $(timer_owner) 登录再运行。"
    # Only then does nothing run any more that the note is about.
    fail "没有改动。$other$more
那个账号已经没有了，定时也就不会运行。删掉 state/timer，再运行一次。"
  fi
  mark=$(timer_mark)
  if ! lines=$(LC_ALL=C crontab -l 2>state/crontab.log); then
    grep -qi 'no crontab' state/crontab.log || fail '读不出现有的 crontab，没有改动。'
    lines=''
  fi
  rm -f state/crontab.log
  lines=$(awk -v end="$mark" 'substr($0, length($0) - length(end) + 1) != end' <<<"$lines")
  if [ "$1" != off ]; then
    problem=$(offsite_problems)
    [ -z "$problem" ] || fail "没有打开每日备份，请先改好 .env：
$problem"
    lines+=$'\n'"$((10#${1#*:})) $((10#${1%:*})) * * * cd $PWD && $path ./momo.sh backup daily >state/daily.log 2>&1 $mark"
    lines+=$'\n'"*/5 * * * * cd $PWD && $path ./momo.sh backup register >/dev/null 2>&1 $mark"
  fi
  sed '/./,$!d' <<<"$lines" | crontab - || fail 'crontab 没有写进去。'
  if timer_elsewhere; then
    say "这个账号里的定时已停掉。$other"
    return
  fi
  if [ "$1" = off ]; then rm -f state/timer; else save timer "$1 $(id -un)"; fi
  rm -f state/backup-watched
  # What failed before is no news on the day it is turned on again.
  [ "$1" != off ] || rm -f state/backup-kind
  tell_backup
  if [ "$1" = off ]; then
    say '每日备份已停掉。'
  else
    say "每天 ${1}（这台服务器的时间）自动备份并复制到服务器外，删除登记每 5 分钟核对一次。"
    say '现在先运行一次 ./momo.sh backup daily，看看能不能成功。'
  fi
}
backup_list() {
  local name
  say '这台服务器上：'
  (cd backups && ls -1A) | sed 's/^/  /'
  if [ -z "$(setting MOMO_OFFSITE)" ]; then
    say '服务器外：没填 MOMO_OFFSITE'
  else
    name=$(there) || fail '连不上服务器外的存放位置。原因在 state/offsite.log。'
    say '服务器外：'
    printf '%s\n' "$name" | sed 's/^/  /'
  fi
}
backup_status() {
  local last kept problem now time
  now=$(clock)
  time=$(timer_time)
  if [ -n "$time" ]; then say "每日备份：每天 $time 自动运行$([ -z "$(timer_owner)" ] || say "，定时在账号 $(timer_owner) 里")"; else say '每日备份：没有打开。用 ./momo.sh backup auto <时:分> 打开'; fi
  ! timer_twice || say '注意：这个账号里也有一个定时，现在每天备份两次。运行 ./momo.sh backup auto off 停掉它，另一个不受影响。'
  last=$(saved backup-ok)
  if [ -z "$last" ]; then
    say '服务器外的备份：还没有成功过'
  else
    say "服务器外的备份：$(shown "$last") 成功$([ $((now - last)) -lt "$copy_lasts" ] || say '。备份有问题：已经超过 36 小时')"
  fi
  problem=$(saved backup-problem)
  [ -z "$problem" ] || say "备份有问题：$problem"
  kept=$(saved register)
  if [ -n "$kept" ]; then
    say "删除登记：$(shown "${kept%% *}") 核对过$([ $((now - ${kept%% *})) -lt 7200 ] || [ -z "$time" ] || say '。登记有问题：已经超过 2 小时')"
  fi
  problem=$(saved register-problem)
  [ -z "$problem" ] || say "登记有问题：$problem"
}

# ---------- The way back ----------
# From here on nobody outside gets in until `reopen`, whatever goes wrong in between.
halt() {
  root -c "drop database if exists $side with (force)" </dev/null >/dev/null 2>&1 || true
  fail "$1
没有恢复，原来的数据库没有动。服务现在关着，不对外开放。要照恢复以前的样子开放，运行 ./momo.sh reopen。"
}
# A program of ours on the copy, or the migration if none is named. The password stays out of the arguments, which others
# on this machine could list.
on_side() {
  DATABASE_URL="postgres://momo_migrate:$(setting MOMO_DB_MIGRATE_PASSWORD)@postgres/$side" \
    dc "$(saved current)" run --rm --no-deps -T -e DATABASE_URL migrate "$@"
}
restore() {
  local version=$1 name=$2 lost=${3:-} file key mark base live copy=null marker=null note='' seq digest problem kinds old public='' still='服务照常' staff
  is_backup "$name" || fail '没有这份备份。用 ./momo.sh backup list 看有哪些，写文件名，不带目录。'
  file=backups/$name
  # The one before may have stopped halfway.
  [ ! -f state/closed ] || still='服务仍然关着'
  docker run --rm --network none "momo-server:$version" test -f packages/database/dist/replay.js </dev/null 2>/dev/null ||
    fail "现在运行的版本还没有恢复功能，先部署新的版本。没有开始，${still}。"
  # After a rollback the register may say things that only the newer version knows. This one would take it for damaged, and
  # say so after the service was stopped. A database that does not answer is looked at further down.
  kinds=$(psql "$version" -c "select distinct record::jsonb->>'op' from recovery.journal" </dev/null 2>/dev/null) || kinds=''
  # shellcheck disable=SC2016,SC2086
  docker run --rm --network none "momo-server:$version" sh -c 'for kind; do
      grep -q "'"'"'$kind'"'"'" packages/database/dist/recovery.js || exit 1
    done' sh $kinds </dev/null 2>/dev/null ||
    fail "删除登记是比 $version 新的版本写的，$version 读不懂，恢复不了，加 lost 也不行。先部署写下登记的那个版本，或者更新的，再恢复。没有开始，${still}。"
  # As before a deployment. Further down the service is stopped already, and the programs would not start again.
  problem=$(all_problems "$version")
  [ -z "$problem" ] || fail "没有开始，${still}。请先改好 .env：
$problem
空着的口令和密钥运行 ./momo.sh secrets 生成，再恢复一次。"
  if [ -n "$lost" ] || [ -n "$(setting MOMO_OFFSITE)" ]; then
    problem=$(offsite_problems)
    [ -z "$problem" ] || fail "没有开始，请先改好 .env：
$problem"
    note=$(register_marker) || fail "连不上服务器外的存放位置，核对不了删除登记。没有开始，${still}。"
    # A note that cannot be read must not pass for "nothing was ever copied".
    if [ "$note" = broken ]; then
      [ -z "$lost" ] || fail '服务器外的删除登记缺了核对记录，不知道它全不全，不能用来恢复。没有开始。'
      # Or `backup register` would find nothing new for the rest of the hour.
      rm -f state/register
      fail "服务器外的删除登记缺了核对记录。没有开始，${still}。先运行 ./momo.sh backup register，它会补上，或者说明怎么办。"
    elif [ -n "$note" ]; then
      read -r _ seq digest <<<"$note"
      marker="{\"seq\":$seq,\"digest\":\"$digest\"}"
    fi
    # Real people may have been on the server that this one takes over from.
    public=$(away 'if [ -e register.public ]; then echo t; fi' </dev/null) || fail "连不上服务器外的存放位置。没有开始，${still}。"
    [ "$public" != t ] || keep_public
  fi
  if [ ! -f "$file" ]; then
    [ -n "$(setting MOMO_OFFSITE)" ] || fail '没有这份备份。用 ./momo.sh backup list 看有哪些。'
    say '从服务器外取回…'
    away "cat $name" </dev/null >"$file.partial" && mv "$file.partial" "$file" || {
      rm -f "$file.partial"
      fail "没有取回这份备份。没有开始，${still}。"
    }
  fi
  mark=$(stamp "$(clock)" | tr 'A-Z' 'a-z')
  side=momo_restore_$mark
  say '打开备份，放进单独的数据库…'
  drop_unfinished || fail "上一次没做完的恢复留下的数据库删不掉。没有开始，${still}。"
  root -c "create database $side" </dev/null
  if ! root -c "revoke connect on database $side from public" -c "grant connect,create on database $side to momo_migrate" </dev/null ||
    ! key=$(key_of "$version" "$file") ||
    ! seal "$version" open "$key" <"$file" | dc "$version" exec -T postgres pg_restore -U postgres --exit-on-error --single-transaction -d "$side" >/dev/null 2>&1 ||
    ! base=$(dc "$version" exec -T postgres psql -X -q -A -t -F ' ' -U postgres -d "$side" -c 'select seq,digest from recovery.head' </dev/null) ||
    [ -z "$base" ]; then
    root -c "drop database if exists $side with (force)" </dev/null >/dev/null 2>&1 || true
    fail "这份备份打不开：不完整，被改动过，或者是用另一把密钥加密的。换过密钥的话，把那时的密钥填进 .env 的 MOMO_BACKUP_KEY_OLD。没有恢复，${still}。"
  fi
  say '把它迁移到现在的版本…'
  # The migration signs in with the password in .env, which may not have been deployed yet. The programs that run keep
  # theirs. Not over the database in use: with `lost` it may be broken.
  if ! database "$version" ||
    ! dc "$version" exec -T postgres psql -X -q -v ON_ERROR_STOP=1 -U postgres -d "$side" -v later=1 -f - <roles.sql >/dev/null; then
    root -c "drop database if exists $side with (force)" </dev/null >/dev/null 2>&1 || true
    fail '数据库没有起来，或者角色没有设好。没有恢复，程序没有变。用 ./momo.sh logs postgres 看原因，改好以后再恢复一次。'
  fi
  if ! on_side </dev/null >state/migrate.log 2>&1 ||
    ! on_side node dist/migrated.js </dev/null >>state/migrate.log 2>&1; then
    root -c "drop database if exists $side with (force)" </dev/null >/dev/null 2>&1 || true
    tail -n 3 state/migrate.log | sed 's/^/    /' >&2
    fail "备份迁移不到现在的版本。没有恢复，${still}。"
  fi
  # The replay turns everybody off. Whoever was off already in the backup was so for a reason, and looks the same then.
  staff=$(dc "$version" exec -T postgres psql -X -q -A -t -F ' ' -U postgres -d "$side" -c "select name,case role when 'admin' then '管理员' when 'ops' then '运维' else '值班员' end
    from admin.operators where disabled_at is null order by name" </dev/null 2>/dev/null) || staff=''

  say '停下服务…'
  save closed "$(shown "$(clock)") 开始恢复 $name"
  dc "$version" stop web api worker admin </dev/null >/dev/null 2>&1 || halt '服务没有停下来。'
  # The programs are gone, so the register cannot grow any more behind our back.
  made=''
  say '给现在的数据库留一份备份…'
  backup "$version" before-restore || [ -n "$lost" ] || halt '现在的数据库备份不出来。它确实坏了、找不回来，才在命令最后加 lost。'
  live=$(read_register "$version") || live=null
  if [ -n "$lost" ]; then
    copy=$(far_register "$version") || halt '服务器外没有删除登记，或者打不开。'
  fi
  say '重放备份以后的删除和撤权…'
  # shellcheck disable=SC2086
  if ! printf '{"live":%s,"copy":%s,"marker":%s,"lost":%s}' "${live:-null}" "${copy:-null}" "$marker" "$([ -n "$lost" ] && say true || say false)" |
    on_side node dist/replay.js replay $base >state/restore.log 2>&1; then
    problem=$(grep -v '^ *$' state/restore.log | tail -n 1) || problem='程序中途停了，没有写原因'
    halt "删除和撤权的登记用不了：$problem"
  fi
  # Versions before this one did not write down that they let people in, and the backup may be from before. The database
  # that is about to go knows.
  public=$(was_public "$version" 2>/dev/null) || public=''
  if [ "$public" = t ]; then
    keep_public
  elif [ "$public" != f ] && [ -z "$lost" ]; then
    halt '读不出现在的数据库有没有打开过邀请注册。'
  fi
  say '换上恢复好的数据库…'
  old=momo_before_$mark
  # Both names change together or not at all.
  root -f - >/dev/null 2>&1 <<SQL || halt '数据库没有换上。'
select pg_terminate_backend(pid) from pg_stat_activity where datname='momo';
begin;
alter database momo rename to $old;
alter database $side rename to momo;
grant connect on database momo to public;
commit;
SQL
  # The off-site note is checked against this database from now on.
  rm -f state/register
  say "$(date -u +%Y-%m-%dT%H:%M:%SZ) restore $name" >>state/history
  if [ -n "$made" ]; then
    root -c "drop database $old with (force)" </dev/null || say "注意：原来的数据库还在，叫 ${old}，到期会清掉。"
    say "恢复以前的样子也留了一份，在 ${made}。"
  else
    say "原来的数据库没有备份成功，留在 PostgreSQL 里，叫 ${old}，到期会清掉。"
  fi
  [ -z "$lost" ] || say "注意：删除登记最后一次复制出来是 ${note%% *}（世界时间）。那以后到数据库坏掉之间的删除和撤权不在里面，要问清楚再补做。"
  say '备份以后的删除和撤权都已重放。所有登录都失效了，后台账号全部停用，调试开关和邀请注册都已关闭。'
  # Who may come back is for a person to decide: somebody who was let go after the backup is in it as well.
  [ -z "$staff" ] || say "备份的那一刻，这些后台账号能登录。只启用现在还该进后台的人，备份以后才停用的也在里面：
$(sed 's|^\([^ ]*\) |  ./momo.sh operator enable \1  # |' <<<"$staff")
备份以前就停用的不在里面，用 ./momo.sh operator list 看得到全部。"
  [ "$(psql "$version" -c 'select exists(select 1 from admin.providers)' </dev/null 2>/dev/null)" != t ] ||
    say '后台里填过的供应商也都停用了，区域都不再开放注册。服务重新开放以后，到后台「区域和供应商」里逐个看过，点「试一句」，再启用，再开放区域。启用以前，选了它们的区域收不到回复。'
  reopen ''
}
# Opens the service again after a restore. An old backup brings an old state along, so everything is looked at first
# (MOMO-US-508). `debug` is for a server nobody real has ever used.
reopen() {
  local version problems public
  version=$(saved current)
  [ -f state/closed ] || fail '服务没有因为恢复关着。看 ./momo.sh status。'
  problems=$(password_problems "$version")
  [ -z "$problems" ] || fail "服务仍然关着。请先改好 .env：
$problems
空着的口令和密钥运行 ./momo.sh secrets 生成，再运行 ./momo.sh reopen。"
  say '启动程序，先不对外开放…'
  # They start with the passwords and the key in .env. What was changed there may not have been deployed yet, and after a
  # restore the key in the database is an old one.
  database "$version" && service_key "$version" && passwords "$version" ||
    fail '数据库没有起来，或者口令和密钥没有设好。服务仍然关着。用 ./momo.sh logs postgres 看原因，改好以后再运行 ./momo.sh reopen。'
  start "$version" >/dev/null 2>&1 || {
    explain "$version"
    fail '程序没有起来，原因见上面。服务仍然关着。改好以后运行 ./momo.sh reopen。'
  }
  if [ "$1" = debug ]; then
    [ ! -f state/public ] || fail '这台服务器打开过邀请注册，或者通过过上线检查，不能再按调试开放。服务仍然关着。'
    public=$(was_public "$version") || fail '读不出数据库有没有打开过邀请注册，不能按调试开放。服务仍然关着。'
    [ "$public" = f ] || fail '这个数据库打开过邀请注册，或者有人用邀请码注册过，不能再按调试开放。服务仍然关着。'
  else
    problems=$(launch_problems "$version" restored) || fail "$problems
服务仍然关着。"
    [ -z "$problems" ] || fail "服务仍然关着，没有对外开放，还差：
$problems
都补好以后再运行 ./momo.sh reopen。改了 .env 的话，要先运行 ./momo.sh deploy ${version}。
只有虚构账号的调试服务器可以运行 ./momo.sh reopen debug，不看这些。"
  fi
  rm -f state/closed
  if ! start "$version" >/dev/null 2>&1; then
    save closed "$(shown "$(clock)") 没有开放成功"
    tell_closed
    dc "$version" stop web </dev/null >/dev/null 2>&1 || true
    explain "$version"
    fail '网页没有起来，原因见上面。改好以后再运行 ./momo.sh reopen。'
  fi
  say "$(date -u +%Y-%m-%dT%H:%M:%SZ) reopen${1:+ $1}" >>state/history
  say '服务已重新开放。'
  look "$version"
}

# ---------- The last step of a deletion ----------
deletion_list() {
  psql "$1" -F '  ' -c "select d.id,to_char(d.created_at at time zone 'Asia/Shanghai','YYYY-MM-DD HH24:MI'),
    case when d.fact_key='all' then '全部数据' else '一部分' end,
    string_agg(case o.operation when 'online' then '线上' when 'external' then '外部' else '备份' end||
      case when o.state='done' then '完成' else '未完成' end,' ' order by o.operation desc)
    from deletions d join outbox o on o.reference=d.id and o.operation in ('online','external','backup')
    group by d.id having bool_or(o.state<>'done') order by d.created_at limit 200" </dev/null
}
# Only when no copy from before the deletion exists any more, here or there. The list that showed it is kept, and its
# digest is the receipt in the database.
deletion_finish() {
  local version=$1 id=$2 found at state names databases name old='' strange='' limit receipt
  found=$(psql "$version" -F ' ' -c "select ceil(extract(epoch from d.created_at))::bigint,
    (select string_agg(o.operation||'-'||o.state,',') from outbox o where o.reference=d.id) from deletions d where d.id='$id'" </dev/null) ||
    fail '读不出删除记录，没有改动。'
  [ -n "$found" ] || fail '没有这个编号的删除。用 ./momo.sh deletion list 看。'
  at=${found%% *}
  state=",${found#* },"
  [[ $state != *,backup-done,* ]] || fail '这次删除的备份步骤已经结束了。'
  [[ $state == *,online-done,* && $state == *,external-done,* ]] || fail '线上清理或外部一步还没完成，没有改动。先看 ./momo.sh logs worker。'
  name=$(offsite_problems)
  [ -z "$name" ] || fail "看不到服务器外还有没有旧备份，没有改动。请先改好 .env：
$name"
  names=$(there) || fail '连不上服务器外的存放位置，看不到那边还有没有旧备份，没有改动。'
  databases=$(old_databases '%') || fail '读不出数据库的名单，没有改动。'
  names=$(
    (cd backups && ls -1A) | sed 's/^/here /'
    printf '%s\n' "$names" | sed -n 's/^\(.\)/there \1/p'
    printf '%s\n' "$databases" | sed -n 's/^\(.\)/database \1/p'
  )
  # A backup shows the moment it was started. One minute more covers a deletion that was being written just then. What a
  # restore left unfinished is named after the restore, and the backup in it may be from any time before.
  limit=$(stamp $((at + 60)))
  while read -r _ name; do
    case $name in
      '' | register.*) ;;
      momo_restore_*) old+=$'\n'"- ${name}（没做完的恢复留下的，下一次每日备份就会清掉）" ;;
      momo_*) [[ $(tr 'a-z' 'A-Z' <<<"${name##*_}") > $limit ]] || old+=$'\n'"- $name" ;;
      *) if ! is_backup "$name"; then strange+=$'\n'"- $name"; elif ! [[ ${name%%-*} > $limit ]]; then old+=$'\n'"- $name"; fi ;;
    esac
  done <<<"$names"
  [ -z "$old" ] || fail "还有删除以前的备份，里面可能有要删的内容，没有改动：$(sort -u <<<"$old")
它们过了 MOMO_BACKUP_DAYS 天会在每日备份时清掉。"
  [ -z "$strange" ] || fail "备份的地方有认不出的文件，说不准里面有没有要删的内容，没有改动：$(sort -u <<<"$strange")
看清楚是什么，移走或删掉，再来一次。"
  mkdir -p state/deletions
  printf '%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ) $id" "$names" >"state/deletions/$id.txt"
  receipt=$(dc "$version" exec -T postgres sha256sum <"state/deletions/$id.txt") || fail '没有算出回执，没有改动。'
  [ "$(psql "$version" -c "select recovery.finish_archive('$id',h.seq,h.digest,'${receipt%% *}') from recovery.head h" </dev/null)" = t ] ||
    fail '数据库没有接受，没有改动。'
  say "这次删除的备份步骤已经结束。核对过的清单在 state/deletions/$id.txt。"
  case $(psql "$version" -c "select receipt from outbox where reference='$id' and operation='external'" </dev/null) in
    local-only/*) ;;
    *) say '内容发给过外部服务，那边的副本仍按对方的规则保留，用户看到的进度里也是这样写。' ;;
  esac
  say '提醒：自己另外拷走的备份，这条命令看不到。'
}
