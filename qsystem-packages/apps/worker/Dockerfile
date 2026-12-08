# syntax=docker/dockerfile:1.7

FROM node:22-alpine AS builder
WORKDIR /app
RUN apk add --no-cache openssl && corepack enable

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages/contracts/package.json ./packages/contracts/
COPY packages/domain-events/package.json ./packages/domain-events/
COPY packages/sso-client/package.json ./packages/sso-client/
COPY apps/api/package.json ./apps/api/
COPY apps/worker/package.json ./apps/worker/

RUN pnpm install --frozen-lockfile --filter @qsystem/contracts... --filter @qsystem/domain-events... --filter @qsystem/sso-client... --filter api... --filter @qsystem/worker...

COPY packages/contracts ./packages/contracts
COPY packages/domain-events ./packages/domain-events
COPY packages/sso-client ./packages/sso-client
COPY apps/api ./apps/api
COPY apps/worker ./apps/worker

RUN pnpm --filter api db:generate && pnpm --filter @qsystem/worker build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV API_EMBEDDED_WORKERS=false
RUN apk add --no-cache openssl && corepack enable

COPY --from=builder /app/pnpm-lock.yaml /app/pnpm-workspace.yaml /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/contracts ./packages/contracts
COPY --from=builder /app/packages/domain-events ./packages/domain-events
COPY --from=builder /app/packages/sso-client ./packages/sso-client
COPY --from=builder /app/apps/api/package.json ./apps/api/package.json
COPY --from=builder /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=builder /app/apps/api/prisma ./apps/api/prisma
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/apps/worker/package.json ./apps/worker/package.json
COPY --from=builder /app/apps/worker/node_modules ./apps/worker/node_modules
COPY --from=builder /app/apps/worker/dist ./apps/worker/dist

WORKDIR /app/apps/worker
USER node

CMD ["node", "dist/main.js"]
