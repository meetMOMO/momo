FROM node:26.12.0-bookworm-slim
WORKDIR /ember
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
RUN npm install -g "$(node -p 'require("./package.json").packageManager')"
COPY scripts/preinstall.mjs scripts/
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY packages/admission/package.json packages/admission/
COPY packages/database/package.json packages/database/
COPY packages/probe/package.json packages/probe/
RUN --mount=type=cache,target=/pnpm/store pnpm install --frozen-lockfile --store-dir=/pnpm/store
COPY tsconfig.base.json ./
COPY packages/ packages/
COPY apps/ apps/
RUN pnpm -r --filter '@aiao/ember-*' exec tsc -p tsconfig.json
USER node
ARG EMBER_EVENT_FORMAT=2
ENV EMBER_EVENT_FORMAT=$EMBER_EVENT_FORMAT
