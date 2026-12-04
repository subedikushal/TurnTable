# syntax=docker/dockerfile:1.7
FROM node:24-bookworm-slim AS build
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
WORKDIR /workspace
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json eslint.config.mjs .prettierrc.json ./
COPY apps/web/package.json apps/web/package.json
COPY packages/api-client/package.json packages/api-client/package.json
COPY packages/contracts/package.json packages/contracts/package.json
COPY packages/tsconfig/package.json packages/tsconfig/package.json
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY apps/web apps/web
COPY packages/api-client packages/api-client
COPY packages/contracts packages/contracts
COPY packages/tsconfig packages/tsconfig
RUN pnpm --filter @turntable/web... build

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /workspace
RUN groupadd --system turntable && useradd --system --gid turntable --home-dir /workspace turntable
COPY --from=build --chown=turntable:turntable /workspace/apps/web/.next /workspace/apps/web/.next
COPY --from=build --chown=turntable:turntable /workspace/apps/web/public /workspace/apps/web/public
COPY --from=build --chown=turntable:turntable /workspace/apps/web/package.json /workspace/apps/web/package.json
COPY --from=build --chown=turntable:turntable /workspace/node_modules /workspace/node_modules
COPY --from=build --chown=turntable:turntable /workspace/apps/web/node_modules /workspace/apps/web/node_modules
USER turntable
WORKDIR /workspace/apps/web
EXPOSE 3001
CMD ["node", "node_modules/next/dist/bin/next", "start", "-p", "3001", "-H", "0.0.0.0"]
