# The pages are the same on every processor, so they are built on the builder's own.
FROM --platform=$BUILDPLATFORM node:26.12.0-bookworm-slim AS page
WORKDIR /momo
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
RUN npm install -g "$(node -p 'require("./package.json").packageManager')"
COPY scripts/preinstall.mjs scripts/
COPY patches/ patches/
COPY apps/admin/package.json apps/admin/
COPY apps/web/package.json apps/web/
COPY packages/admission/package.json packages/admission/
COPY packages/contract/package.json packages/contract/
COPY packages/core/package.json packages/core/
COPY packages/display/package.json packages/display/
COPY packages/probe/package.json packages/probe/
COPY packages/wording/package.json packages/wording/
RUN --mount=type=cache,target=/pnpm/store pnpm install --frozen-lockfile --store-dir=/pnpm/store
COPY packages/ packages/
COPY apps/admin/ apps/admin/
COPY apps/web/ apps/web/
# The console shows it (MOMO-US-504).
COPY docs/duty-handbook.md docs/
RUN pnpm -r --filter '@meetmomo/momo-web^...' exec tsc -p tsconfig.json \
  && pnpm --dir apps/web exec vite build --mode server \
  && pnpm --dir apps/admin exec vite build

FROM caddy:2.11.9-alpine
COPY deploy/server/Caddyfile deploy/server/certificate-*.caddy deploy/server/console-*.caddy deploy/server/web.sh /etc/caddy/
COPY --from=page /momo/apps/web/dist-server /srv
COPY --from=page /momo/apps/admin/dist /srv-admin
# The Mac app of the same release (MOMO-US-608). Empty when the image was built without one.
COPY apps/desktop/installer/ /srv/download/
CMD ["/etc/caddy/web.sh"]
