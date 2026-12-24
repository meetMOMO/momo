# The page is the same on every processor, so it is built on the builder's own.
FROM --platform=$BUILDPLATFORM node:26.12.0-bookworm-slim AS page
WORKDIR /momo
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
RUN npm install -g "$(node -p 'require("./package.json").packageManager')"
COPY scripts/preinstall.mjs scripts/
COPY patches/ patches/
COPY apps/web/package.json apps/web/
COPY packages/admission/package.json packages/admission/
COPY packages/contract/package.json packages/contract/
COPY packages/core/package.json packages/core/
COPY packages/probe/package.json packages/probe/
COPY packages/wording/package.json packages/wording/
RUN --mount=type=cache,target=/pnpm/store pnpm install --frozen-lockfile --store-dir=/pnpm/store
COPY packages/ packages/
COPY apps/web/ apps/web/
RUN pnpm -r --filter '@meetmomo/momo-web^...' exec tsc -p tsconfig.json \
  && pnpm --dir apps/web exec vite build --mode server

FROM caddy:2.11.9-alpine
COPY deploy/server/Caddyfile deploy/server/certificate-*.caddy deploy/server/web.sh /etc/caddy/
COPY --from=page /momo/apps/web/dist-server /srv
CMD ["/etc/caddy/web.sh"]
