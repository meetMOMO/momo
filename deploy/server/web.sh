#!/bin/sh
# Starts the proxy. A name and an address get different certificates. The console is under /admin/, either on the chat's own
# address or on another one. Without an address it is nowhere.
certificate() {
  case $1 in
    *[!0-9.]*) echo name ;;
    *) echo address ;;
  esac
}
MOMO_CERTIFICATE=$(certificate "$MOMO_DOMAIN")
MOMO_CONSOLE_CERTIFICATE=$(certificate "$MOMO_CONSOLE_DOMAIN")
MOMO_CONSOLE_INSIDE=none
MOMO_CONSOLE_BESIDE=none
case $MOMO_CONSOLE_DOMAIN in
  '') ;;
  "$MOMO_DOMAIN") MOMO_CONSOLE_INSIDE=path ;;
  *) MOMO_CONSOLE_BESIDE=site ;;
esac
MOMO_ADMIN_ALLOW=${MOMO_ADMIN_ALLOW:-0.0.0.0/0 ::/0}
export MOMO_CERTIFICATE MOMO_CONSOLE_CERTIFICATE MOMO_CONSOLE_INSIDE MOMO_CONSOLE_BESIDE MOMO_ADMIN_ALLOW
exec caddy run --config /etc/caddy/Caddyfile --adapter caddyfile
