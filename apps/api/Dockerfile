# Built from the repository root: docker build -f apps/api/Dockerfile .
FROM node:22-alpine AS base
ENV CI=true
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/

FROM base AS build
RUN pnpm install --frozen-lockfile --filter @buzzy-finance/api
COPY apps/api apps/api
RUN pnpm --filter @buzzy-finance/api build

FROM base AS prod-deps
RUN pnpm install --frozen-lockfile --prod --filter @buzzy-finance/api

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /repo/apps/api
COPY --from=prod-deps /repo /repo
COPY --from=build /repo/apps/api/dist ./dist
USER node
EXPOSE 8080
CMD ["node", "dist/app/api/server.js"]
