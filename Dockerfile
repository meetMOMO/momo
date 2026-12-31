FROM node:26.12.0-bookworm-slim
WORKDIR /momo
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
RUN npm install -g "$(node -p 'require("./package.json").packageManager')"
COPY scripts/preinstall.mjs scripts/
COPY patches/ patches/
COPY apps/admin-api/package.json apps/admin-api/
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY packages/admission/package.json packages/admission/
COPY packages/contract/package.json packages/contract/
COPY packages/core/package.json packages/core/
COPY packages/database/package.json packages/database/
COPY packages/display/package.json packages/display/
COPY packages/llm/package.json packages/llm/
COPY packages/probe/package.json packages/probe/
COPY packages/wording/package.json packages/wording/
RUN --mount=type=cache,target=/pnpm/store pnpm install --frozen-lockfile --store-dir=/pnpm/store
COPY tsconfig.base.json ./
COPY packages/ packages/
COPY apps/ apps/
RUN pnpm -r --filter '@meetmomo/momo-*' exec tsc -p tsconfig.json
USER node
ARG MOMO_EVENT_FORMAT=2
ENV MOMO_EVENT_FORMAT=$MOMO_EVENT_FORMAT
