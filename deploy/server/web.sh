#!/bin/sh
# Starts the proxy. A name and an address get different certificates, and the console only has a site when it has an address.
certificate() {
  case $1 in
    *[!0-9.]*) echo name ;;
    *) echo address ;;
  esac
}
MOMO_CERTIFICATE=$(certificate "$MOMO_DOMAIN")
MOMO_ADMIN_CERTIFICATE=$(certificate "${MOMO_ADMIN_DOMAIN%:*}")
MOMO_CONSOLE=${MOMO_ADMIN_DOMAIN:+on}
MOMO_CONSOLE=${MOMO_CONSOLE:-off}
MOMO_ADMIN_ALLOW=${MOMO_ADMIN_ALLOW:-0.0.0.0/0 ::/0}
export MOMO_CERTIFICATE MOMO_ADMIN_CERTIFICATE MOMO_CONSOLE MOMO_ADMIN_ALLOW
exec caddy run --config /etc/caddy/Caddyfile --adapter caddyfile
