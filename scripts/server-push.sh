#!/usr/bin/env bash
# Takes a built version to the server and deploys it there (MOMO-US-402). .github/workflows/deploy.yml calls it.
#   scripts/server-push.sh <version> <file from server-image.mjs>
# Where to is in DEPLOY_HOST, DEPLOY_USER, DEPLOY_KEY and DEPLOY_KNOWN_HOSTS, with DEPLOY_PORT and DEPLOY_PATH if they are
# not 22 and /opt/momo. The log of a public repository is public, and momo.sh says what is not locked down yet, so its
# words stay on the server in state/deploy.log.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

fail() {
  printf '%s\n' "$*" >&2
  exit 1
}
[ $# -eq 2 ] || fail '用法：scripts/server-push.sh <版本> <镜像文件>'
version=$1 file=$2
[[ $version =~ ^[0-9a-f]{12,40}$ ]] || fail '版本要用提交号，只部署已经提交的代码。'
# The deployment files come from this checkout and have to belong to the images.
[[ $(git rev-parse HEAD) == "$version"* ]] || fail "现在检出的不是 ${version}，部署文件会和镜像对不上。"
[ -f "$file" ] || fail "没有镜像文件 ${file}。"
missing=''
for name in DEPLOY_HOST DEPLOY_USER DEPLOY_KEY DEPLOY_KNOWN_HOSTS; do [ -n "${!name:-}" ] || missing+=" $name"; done
[ -z "$missing" ] || fail "还没有设置：${missing# }。见 scripts/README.md 的「打版本 tag 自动部署」。"

private=$(mktemp -d)
trap 'rm -rf "$private"' EXIT
(
  umask 077
  printf '%s\n' "$DEPLOY_KEY" >"$private/key"
  printf '%s\n' "$DEPLOY_KNOWN_HOSTS" >"$private/known_hosts"
)
printf -v place %q "${DEPLOY_PATH:-/opt/momo}"
# Only the server whose fingerprint was noted down gets anything.
there() {
  ssh -i "$private/key" -p "${DEPLOY_PORT:-22}" -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes \
    -o UserKnownHostsFile="$private/known_hosts" -o ConnectTimeout=20 -o ServerAliveInterval=15 -o ServerAliveCountMax=8 \
    "$DEPLOY_USER@$DEPLOY_HOST" "cd $place && $1"
}

there '[ -f .env ] && [ -f momo.sh ] && mkdir -p state' </dev/null ||
  fail '连不上服务器，或者那个目录里还没有部署过 Momo。什么都没有改。第一次部署要手动做。'
echo '传送镜像…'
there '(umask 077 && docker load >state/deploy.log 2>&1)' <"$file" ||
  fail '镜像没有传完或装不进去，正在运行的版本没有变。原因见服务器上的 state/deploy.log。'
echo '更新部署文件…'
# Only what is in the repository. The settings, backups and everything else on the server stay.
git -c tar.umask=022 archive HEAD:deploy/server | there 'tar -xf - 2>>state/deploy.log' ||
  fail '部署文件没有传完，正在运行的版本没有变。重新运行一次。'
echo "部署 ${version}…"
# The nightly backup holds the same lock. It gets ten minutes.
code=0
there "for _ in \$(seq 60); do [ -d state/lock ] || break; sleep 10; done; ./momo.sh deploy $version >>state/deploy.log 2>&1" \
  </dev/null || code=$?
case $code in
  0) echo "正在运行 ${version}。" ;;
  255) fail '和服务器的连接断了，部署可能还在进行。请到服务器上运行 ./momo.sh status，并看 state/deploy.log。' ;;
  *) fail '没有部署成功，一般还在运行原来的版本。请到服务器上运行 ./momo.sh status 确认，原因在 state/deploy.log。' ;;
esac
