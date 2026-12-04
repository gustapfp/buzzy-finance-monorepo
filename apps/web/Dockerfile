# Built from the repository root: docker build -f apps/web/Dockerfile .
FROM node:22-alpine AS build
ENV CI=true NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --filter @buzzy-finance/web
COPY apps/web apps/web
# Only used by the /api rewrite when the web container is reached without Caddy in front.
ARG SERVICE_URL=http://api:8080
ENV SERVICE_URL=$SERVICE_URL
RUN pnpm --filter @buzzy-finance/web build

FROM node:22-alpine
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=node:node /repo/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
