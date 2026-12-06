# syntax=docker/dockerfile:1.7

FROM node:22.14.0-bookworm-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable && corepack prepare pnpm@10.27.0 --activate

FROM base AS deps
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# Next.js inlines these public values into the browser build; server secrets stay runtime-only.
ARG NEXT_PUBLIC_SUPABASE_URL="https://build-placeholder.supabase.co"
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY="build-placeholder-anon-key"
RUN pnpm run build

FROM node:22.14.0-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"
ENV MAIGRET_PYTHON_PATH="/opt/maigret/bin/python"

COPY scripts/requirements-maigret.txt /tmp/requirements-maigret.txt
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv ca-certificates wget && \
    python3 -m venv /opt/maigret && \
    /opt/maigret/bin/pip install --no-cache-dir -r /tmp/requirements-maigret.txt && \
    rm -rf /var/lib/apt/lists/* /tmp/requirements-maigret.txt

RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs && \
    install -d -m 0700 -o nextjs -g nodejs /app/.data/telegram

COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/agents ./agents
COPY --from=builder --chown=nextjs:nodejs /app/scripts ./scripts

USER nextjs
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1

CMD ["node", "server.js"]
