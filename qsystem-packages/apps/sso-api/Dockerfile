# syntax=docker/dockerfile:1.7

FROM node:22-alpine AS builder
WORKDIR /app
RUN apk add --no-cache openssl && corepack enable

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages/sso-client/package.json ./packages/sso-client/
COPY apps/sso-api/package.json ./apps/sso-api/

RUN pnpm install --frozen-lockfile --filter @qsystem/sso-client... --filter @qsystem/sso-api...

COPY packages/sso-client ./packages/sso-client
COPY apps/sso-api ./apps/sso-api

RUN pnpm --filter @qsystem/sso-client build && pnpm --filter @qsystem/sso-api build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
RUN apk add --no-cache openssl && corepack enable

COPY --from=builder /app/pnpm-lock.yaml /app/pnpm-workspace.yaml /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/sso-client ./packages/sso-client
COPY --from=builder /app/apps/sso-api/package.json ./apps/sso-api/package.json
COPY --from=builder /app/apps/sso-api/node_modules ./apps/sso-api/node_modules
COPY --from=builder /app/apps/sso-api/prisma ./apps/sso-api/prisma
COPY --from=builder /app/apps/sso-api/scripts ./apps/sso-api/scripts
COPY --from=builder /app/apps/sso-api/src/generated ./apps/sso-api/src/generated
COPY --from=builder /app/apps/sso-api/dist ./apps/sso-api/dist

WORKDIR /app/apps/sso-api
ENV SSO_API_PORT=4100
USER node
EXPOSE 4100

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4100/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "scripts/run-with-secret-db.mjs", "node", "dist/main.js"]
