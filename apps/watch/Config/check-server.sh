#!/bin/sh
# The same rule as for the phone (apps/mobile/app.config.ts): a build to hand out talks to one https server by name.
# `0` comes from the phone: it is not to be handed out, only built the fast way.
[ "$CONFIGURATION" = Release ] && [ "$MOMO_APP_RELEASE" != 0 ] || exit 0
case "$MOMO_APP_SERVER" in
  https://localhost* | https://127.* | https://10.* | https://192.168.* | https://172.1[6-9].* | https://172.2[0-9].* | https://172.3[01].* | https://\[* | *.local | https://*/*) ;;
  https://?*) exit 0 ;;
esac
echo "error: 发出去的版本要写明 MOMO_APP_SERVER，例如 https://momo.example.com，不能是本机或内网，后面不带路径"
exit 1
