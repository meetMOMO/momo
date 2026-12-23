#!/bin/sh
# Starts the proxy for a name or for an address. They get different certificates.
case $MOMO_DOMAIN in
  *[!0-9.]*) MOMO_CERTIFICATE=name ;;
  *) MOMO_CERTIFICATE=address ;;
esac
export MOMO_CERTIFICATE
exec caddy run --config /etc/caddy/Caddyfile --adapter caddyfile
