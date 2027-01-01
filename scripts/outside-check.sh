#!/bin/sh
# Looks at a Momo server from outside and tells the group on duty when it is gone (MOMO-US-412). A server that is off
# cannot say so itself. This file is all it takes: a shell, curl, and a timer that runs it once a minute on a machine that
# does not share the server's power, network or account. Nothing here is on until somebody writes the settings.
#
#   outside-check.sh <settings>        look once
#   outside-check.sh <settings> week   how much of the last seven days the server was there (D-31)
#
# The settings are a file that only its owner can read:
#   CHECK_URL='https://…'     an address behind the proxy, such as …/api/v1/. Any answer below 500 counts
#   NOTIFY_URL='https://…'    the robot of the group
#   NOTIFY_KIND='feishu'      or dingtalk, or wecom
#   CHECK_NAME='Momo 服务器'   what the message calls it, never an address
#   PAUSED_UNTIL='2027-01-01 03:00'   optional, always Beijing time. After that the notices are back by themselves
set -u
umask 077
export LC_ALL=C TZ=CST-8

settings=${1:-}
[ -n "$settings" ] && [ -r "$settings" ] || { echo '没有设置文件，什么也不检查。' >&2; exit 1; }
case $settings in /*) ;; *) settings=./$settings ;; esac
CHECK_URL='' NOTIFY_URL='' NOTIFY_KIND='' CHECK_NAME='Momo 服务器' PAUSED_UNTIL=''
# shellcheck source=/dev/null
. "$settings"
case $NOTIFY_KIND in feishu | dingtalk | wecom) ;; *) NOTIFY_URL='' ;; esac
[ -n "$CHECK_URL" ] && [ -n "$NOTIFY_URL" ] || { echo '设置没有填完，什么也不检查。' >&2; exit 1; }

now=$(date +%s)
if [ "${2:-}" = week ]; then
  [ -f "$settings.log" ] || { echo '还没有记录'; exit 0; }
  awk -v from=$((now - 604800)) '$1 >= from { all++; up += $2 }
    END { if (all) printf "%.2f%%，检查了 %d 次\n", 100 * up / all, all; else print "还没有记录" }' "$settings.log"
  exit
fi

# Gone for three minutes before anything is said, an hour between two reminders, five minutes after a notice that failed.
lasts=180 remind=3600 retry=300
# down: gone since. well: back since. told and failed: the last notice that arrived, and a later one that did not. calm: how
# long it was back in between, before anyone was told.
down=0 well=0 told=0 failed=0 calm=0
[ ! -f "$settings.state" ] || read -r down well told failed calm <"$settings.state"

code=$(curl -s -o /dev/null -m 10 -w '%{http_code}' "$CHECK_URL")
# A certificate that ran out, or is for another name. The server is there, and no browser lets anyone in.
case $? in
  51 | 60) certificate='证书过期或不对，看 80 端口和域名解析' ;;
  *) certificate='' ;;
esac
if [ "${code:-0}" -ge 100 ] && [ "$code" -lt 500 ]; then up=1; else up=0; fi
echo "$now $up" >>"$settings.log"
# A month is enough to look back on.
if [ "$(date +%H%M)" = 0400 ]; then
  awk -v from=$((now - 2592000)) '$1 >= from' "$settings.log" >"$settings.log.new" && mv "$settings.log.new" "$settings.log"
fi

shown() { date -d "@$1" '+%Y-%m-%d %H:%M' 2>/dev/null || date -r "$1" '+%Y-%m-%d %H:%M'; }
# To the minute, as digits. A time that cannot be read must not keep the notices away for good.
pause=0
case $PAUSED_UNTIL in
  '') ;;
  20[0-9][0-9]-[0-9][0-9]-[0-9][0-9]?[0-9][0-9]:[0-9][0-9]*) pause=$(echo "$PAUSED_UNTIL" | tr -dc 0-9 | cut -c 1-12) ;;
  *) echo 'PAUSED_UNTIL 要写成 2027-01-01 03:00 这样，现在当作没有暂停。' >&2 ;;
esac
paused() { [ "$(date +%Y%m%d%H%M)" -lt "$pause" ]; }
send() {
  text=$(printf '%s' "$1" | tr -d '"\\')
  case $NOTIFY_KIND in
    feishu) body="{\"msg_type\":\"text\",\"content\":{\"text\":\"$text\"}}" ;;
    *) body="{\"msgtype\":\"text\",\"text\":{\"content\":\"$text\"}}" ;;
  esac
  # The address is a secret, so it does not stand in the list of processes. These robots answer 200 to a message they threw
  # away, and say so in the body.
  printf 'url = "%s"\n' "$NOTIFY_URL" |
    curl -s -m 10 -K - -H 'Content-Type: application/json' --data-binary "$body" |
    grep -Eq '"(errcode|code|StatusCode)" *: *0 *[,}]'
}

text=''
if [ "$up" = 0 ]; then
  [ "$down" != 0 ] || down=$now
  [ "$well" = 0 ] || calm=$((calm + now - well))
  well=0
  if [ "$told" = 0 ]; then
    [ $((now - down - calm)) -lt $lasts ] ||
      text="Momo 故障通知：$CHECK_NAME 从外面连不上，从 $(shown "$down") 开始。${certificate:-先看服务器有没有开机，网络通不通}"
  elif [ $((now - told)) -ge $remind ]; then
    text="Momo 故障提醒：$CHECK_NAME 还是连不上，从 $(shown "$down") 开始${certificate:+。$certificate}"
  fi
elif [ "$down" != 0 ]; then
  [ "$well" != 0 ] || well=$now
  if [ $((now - well)) -ge $lasts ]; then
    if [ "$told" = 0 ] && [ "$failed" = 0 ]; then
      down=0 well=0 calm=0
    else
      text="Momo 恢复通知：$CHECK_NAME 恢复了，断了 $(((well - down + 59) / 60)) 分钟，从 $(shown "$down") 开始"
    fi
  fi
fi
if [ -n "$text" ] && [ $((now - failed)) -ge $retry ] && ! paused; then
  if ! send "$text"; then
    failed=$now
    echo "$(shown "$now") 通知没有送到" >&2
  elif [ "$up" = 1 ]; then
    down=0 well=0 told=0 failed=0 calm=0
  else
    told=$now failed=0
  fi
fi
echo "$down $well $told $failed $calm" >"$settings.state.new" && mv "$settings.state.new" "$settings.state"
