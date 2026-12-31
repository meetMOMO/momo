# shellcheck shell=bash
# New ones for secrets that got out (MOMO-US-413). A part of momo.sh, never run by itself.
#
# Both commands may be stopped anywhere, even killed, and run again. So whatever is new is on the disk first, in a file of
# its own (`*.next`), before anything is closed or opened with it. The file goes last. While it is there, the same new
# value is used again, and none is made a second time. None of the values is printed, or an argument others could list.

# Whole or not at all, and on the disk before the next step.
settle() { printf '%s\n' "$2" >"$1.partial" && sync && place "$1" && sync; }

# ---------- The key of the backups ----------
is_key() { [[ $1 =~ ^[0-9a-f]{64}$ ]]; }
# Both lines change together, so that there is no moment without the old key. What is about to take the place of .env is
# read again first: without one of its keys there would be backups that nobody can open.
swap_key() {
  local file keys old line lines=''
  file=$(env_file) || return 1
  keys=$(printf '%s\n' "$1" "$(backup_keys)" | awk '!seen[$0]++')
  old=${keys#*$'\n'}
  while IFS= read -r line || [ -n "$line" ]; do
    case $line in
      MOMO_BACKUP_KEY=* | MOMO_BACKUP_KEY_OLD=*)
        [ -z "$old" ] || lines+="MOMO_BACKUP_KEY=$1"$'\n'"MOMO_BACKUP_KEY_OLD=${old//$'\n'/,}"$'\n'
        old=''
        ;;
      *) lines+=$line$'\n' ;;
    esac
  done <.env
  if printf '%s' "$lines" >"$file.partial" && sync && [ "$(backup_keys "$file.partial")" = "$keys" ] && place "$file"; then
    sync
  else
    rm -f "$file.partial"
    return 1
  fi
}
# Everything new is closed with the new key. The file goes last.
end_key_change() {
  [ -f state/backup-key.next ] && [ "$(saved backup-key.next)" = "$(setting MOMO_BACKUP_KEY)" ] || return 0
  say "$(date -u +%Y-%m-%dT%H:%M:%SZ) renew backup-key" >>state/history
  rm -f state/backup-key.next
}
renew_backup_key() {
  local version next problem='' offsite=''
  version=$(saved current)
  is_key "$(setting MOMO_BACKUP_KEY)" || fail '.env 里没有能用的 MOMO_BACKUP_KEY，没有改动。先运行 ./momo.sh secrets。'
  [ -z "$(setting MOMO_OFFSITE)$(setting MOMO_BACKUP_DAYS)" ] || offsite=1
  next=$(saved backup-key.next)
  # Nobody may be putting the register there with the old key while the new one takes its place.
  [ ! -d state/register-lock ] || say '等删除登记的核对结束，最多两分钟…'
  wait_register_turn
  if is_key "$next"; then
    say '上一次没有做完，接着做，用的还是那一次的新密钥。它也泄露了的话，做完以后再运行一次。'
  else
    if [ -n "$offsite" ]; then
      # What comes later needs the other place. Better to know now, with the old key still in use.
      say '先核对服务器外的存放位置…'
      problem=$(offsite_problems)
      rm -f state/register
      [ -n "$problem" ] || problem=$(copy_register "$version")
    fi
    next=$(random)
    is_key "$next" || problem='没有生成新的密钥'
    [ -n "$problem" ] || settle state/backup-key.next "$next"
  fi
  [ -n "$problem" ] || [ "$(setting MOMO_BACKUP_KEY)" = "$next" ] || swap_key "$next" || problem='- .env 没有改成'
  rmdir state/register-lock 2>/dev/null || true
  [ -z "$problem" ] || fail "没有开始，还在用原来的密钥：
$problem"
  say '新的备份密钥已经换上。后面要是停了，再运行一次这条命令，会接着做完。'
  # Now, not at the end: from here on there are backups that only this server could open.
  say '现在就把两把密钥分开另存到这台服务器以外的地方。它们都在 .env 里，这里不显示：MOMO_BACKUP_KEY 是新的，MOMO_BACKUP_KEY_OLD 是旧的。'
  if [ -n "$offsite" ]; then
    daily
  else
    backup "$version" manual || fail '备份没有成功。'
    say "备份在 ${made}。没有打开每日备份，服务器外没有东西要换。"
  fi
  say '备份密钥已换。新的备份和服务器外的删除登记只有新密钥打得开。'
  say '以前的备份还要用旧密钥打开，它们都过期清掉以后才能删掉旧的。'
  # Last, so that a run after this one was told is a new change.
  end_key_change
}

# ---------- The passwords of the test accounts ----------
# A test account is one that was opened with a server command. Accounts from before that was written down have no origin,
# and nobody can tell what they are, so they have to be named.
password_accounts() {
  psql "$1" -F ' ' -c "select substr(a.user_id,7),coalesce(r.origin,'unknown') from accounts a
    join local_credentials c using(user_id) left join registrations r using(user_id) order by 1" </dev/null
}
renew_accounts() {
  local version found name origin word chosen='' unknown='' kept changed
  version=$(saved current)
  has_console "$version" || fail '现在运行的版本太旧，还没有操作记录，不能用这条命令。没有改动。'
  [ ! -f state/new-passwords ] || fail '上一次已经换完，新口令还在 state/new-passwords。存到别处，删掉这个文件，才能再换。'
  found=$(password_accounts "$version") || fail '读不出账号，没有改动。'
  for name in "$@"; do
    case $'\n'"$found"$'\n' in
      *$'\n'"$name command"$'\n'* | *$'\n'"$name unknown"$'\n'*) ;;
      *$'\n'"$name "*) fail "$name 是用户自己注册的，不是测试账号。没有改动。" ;;
      *) fail "没有 $name 这个账号，或者它没有口令。没有改动。" ;;
    esac
  done
  while read -r name origin; do
    # Some of what an earlier run had begun with may be in the database already.
    word=$(sed -n "s/^$name password=//p" state/new-passwords.next 2>/dev/null) || word=''
    case $origin:" $* " in
      command:'  ' | command:*" $name "* | unknown:*" $name "*) ;;
      command:* | unknown:*)
        if [ -z "$word" ]; then
          [ "$origin" = command ] || unknown+=" $name"
          continue
        fi
        ;;
      *) continue ;;
    esac
    if [ -z "$word" ]; then
      word=$(random)
      is_key "$word" || fail '没有生成新的口令，没有改动。'
    fi
    chosen+="$name password=${word:0:20}"$'\n'
  done <<<"$found"
  if [ -n "$chosen" ]; then
    # Now, and not after the change: a password that is only in the database would be lost with this program.
    settle state/new-passwords.next "${chosen%$'\n'}"
    say '换口令…'
    kept=$(docker run --rm -i --network none "momo-server:$version" node --input-type=module -e '
      import { text } from "node:stream/consumers";
      const { keep } = await import("/momo/packages/probe/dist/secret.js");
      for (const line of (await text(process.stdin)).trim().split("\n")) {
        const [name, word] = line.split(" password=");
        const { salt, key } = await keep(word);
        console.log(["local:" + name, salt, key].join("\t"));
      }' <state/new-passwords.next) || fail '没有算出来，还没有改动。再运行一次。'
    changed=$(put_passwords "$kept" | psql "$version" 2>/dev/null) || fail '没有做完。再运行一次这条命令，会接着做。'
    mv state/new-passwords.next state/new-passwords
    sync
    say "$(date -u +%Y-%m-%dT%H:%M:%SZ) renew accounts" >>state/history
    say "已换 $(wc -l <<<"$changed" | tr -d ' ') 个测试账号的口令：${changed//$'\n'/ }"
    say '新口令每个都不同，只写在 state/new-passwords 里，只有管理员能读。存到别处以后删掉它。'
    say '原来的口令和恢复码不能用了，这些账号的登录都已结束。用新口令登录时会给一个新的恢复码。'
  else
    say '没有用服务器命令开的账号，没有改动。'
  fi
  [ -z "$unknown" ] || say "注意：这几个账号没有登记是怎么来的，没有动：${unknown# }
确定是虚构的，就在 ./momo.sh renew accounts 后面写上它们的名字。"
}
# All of them or none. The account is held first, as a login does it, so that one which is just being let in with the old
# password is ended with the others.
put_passwords() {
  printf '%s\n' 'begin;' 'create temp table fresh(user_id text primary key,salt text not null,key text not null) on commit drop;' \
    'copy fresh from stdin;' "$1" '\.'
  cat <<'SQL'
do $$ begin
  perform 1 from accounts a join fresh f using(user_id) order by a.user_id for update of a;
  if exists(select 1 from fresh join registrations using(user_id) where origin<>'command') then raise exception 'not a test account'; end if;
  update local_credentials c set salt=f.salt,verifier=f.key,version=version+1,temporary=null,
    recovery_salt=null,recovery_verifier=null,recovery_version=recovery_version+1 from fresh f where c.user_id=f.user_id;
  delete from login_sessions s using fresh f where s.user_id=f.user_id;
  insert into admin.audit(operator_name,action,target,reason)
    select '服务器命令','password_reset',user_id,'更换测试账号的口令' from fresh join local_credentials using(user_id);
end $$;
select substr(user_id,7) from fresh join local_credentials using(user_id) order by 1;
commit;
SQL
}
