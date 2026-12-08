# syntax=docker/dockerfile:1.7

FROM node:22-alpine AS builder
WORKDIR /app
RUN corepack enable

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/sso-web/package.json ./apps/sso-web/

RUN pnpm install --frozen-lockfile --filter @qsystem/sso-web...

COPY apps/sso-web ./apps/sso-web

ARG SSO_API_URL=http://sso-api:4100
ARG NEXT_PUBLIC_SSO_BASE_PATH=
ENV SSO_API_URL=${SSO_API_URL}
ENV NEXT_PUBLIC_SSO_BASE_PATH=${NEXT_PUBLIC_SSO_BASE_PATH}

RUN pnpm --filter @qsystem/sso-web build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
RUN corepack enable

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/apps/sso-web/package.json ./apps/sso-web/package.json
COPY --from=builder /app/apps/sso-web/next.config.mjs ./apps/sso-web/next.config.mjs
COPY --from=builder /app/apps/sso-web/.next ./apps/sso-web/.next
COPY --from=builder /app/apps/sso-web/node_modules ./apps/sso-web/node_modules

WORKDIR /app/apps/sso-web
ENV PORT=3100
ENV HOSTNAME=0.0.0.0
ENV SSO_API_URL=http://sso-api:4100
USER node
EXPOSE 3100

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3100' + (process.env.NEXT_PUBLIC_SSO_BASE_PATH || '') + '/login').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"

CMD ["node_modules/.bin/next", "start", "--port", "3100"]
