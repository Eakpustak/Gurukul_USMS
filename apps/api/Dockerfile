# Build context = repo root (ADR-009): docker build -f apps/api/Dockerfile .
FROM node:22-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable && apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates wget \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /repo

FROM base AS build
COPY . .
RUN pnpm install --frozen-lockfile \
  && pnpm exec prisma generate \
  && pnpm --filter @usms/api build

# v1 keeps dev deps in the runtime image: `prisma migrate deploy` runs on boot (MODULES.md §6).
# Slimming (pnpm deploy + separate migrate job) is a later optimisation.
FROM base AS runtime
ENV NODE_ENV=production API_PORT=4000
COPY --from=build --chown=node:node /repo /repo
# Uploaded files (core.files local driver) — mount a volume here in production.
RUN mkdir -p /data/files && chown node:node /data/files
ENV FILES_DIR=/data/files
USER node
EXPOSE 4000
# Boot = `prisma migrate deploy` + provisioning every school + listeners: ~20 s on a fast laptop, more on a small
# server. Failed probes inside the start period don't count, and the first success marks it healthy straight away,
# so a generous start period only delays the verdict for a broken release, never a good one.
HEALTHCHECK --interval=15s --timeout=3s --start-period=120s --retries=5 \
  CMD wget -qO- http://127.0.0.1:4000/ready || exit 1
# Call binaries directly: pnpm (Corepack) is not provisioned for the runtime user.
CMD ["sh", "-c", "./node_modules/.bin/prisma migrate deploy && exec node apps/api/dist/main.js"]
