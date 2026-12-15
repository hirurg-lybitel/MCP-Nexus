ARG NODE_VERSION=24.11.1
FROM node:${NODE_VERSION}-slim AS base

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable

# node-firebird-native-api (node-gyp) + libfbclient at runtime
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        python3 \
        make \
        g++ \
        libfbclient2 \
    && FB_SO2="$(find /usr/lib -name 'libfbclient.so.2' ! -path '*/firebird/*' -print -quit)" \
    && test -n "$FB_SO2" \
    && FB_LIB="$(dirname "$FB_SO2")" \
    && ln -sf libfbclient.so.2 "$FB_LIB/libfbclient.so" \
    && test -e "$FB_LIB/libfbclient.so" \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# ---
FROM base AS builder

ARG NEXT_PUBLIC_MCP_PORT=4005
ENV NEXT_PUBLIC_MCP_PORT=$NEXT_PUBLIC_MCP_PORT

COPY apps/web ./apps/web
COPY packages/db-firebird ./packages/db-firebird
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json ./

# Build db-firebird dist; remove only @mcp-nexus/db-firebird* path aliases so Next uses package exports.
# Keep @/* for the web app.
RUN pnpm install --frozen-lockfile \
    && pnpm --filter @mcp-nexus/db-firebird build \
    && node -e "const fs=require('fs');const p='apps/web/tsconfig.json';const j=JSON.parse(fs.readFileSync(p,'utf8'));const paths=j.compilerOptions&&j.compilerOptions.paths;if(paths){for(const k of Object.keys(paths)){if(k.startsWith('@mcp-nexus/db-firebird'))delete paths[k];}}fs.writeFileSync(p,JSON.stringify(j,null,2));" \
    && pnpm turbo run build --filter=web... \
    && pnpm --filter web deploy --prod --legacy ./out \
    && cp -rL /app/apps/web/.next /app/out/.next \
    && cd /app/out && pnpm rebuild node-firebird-native-api \
    && rm -rf /app/apps /app/packages /app/node_modules /app/.turbo \
    && pnpm store prune

# ---
FROM node:${NODE_VERSION}-slim AS runner

RUN apt-get update \
    && apt-get install -y --no-install-recommends libfbclient2 \
    && FB_SO2="$(find /usr/lib -name 'libfbclient.so.2' ! -path '*/firebird/*' -print -quit)" \
    && test -n "$FB_SO2" \
    && FB_LIB="$(dirname "$FB_SO2")" \
    && ln -sf libfbclient.so.2 "$FB_LIB/libfbclient.so" \
    && test -e "$FB_LIB/libfbclient.so" \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs && \
    install -d -m 0700 -o nextjs -g nodejs /app/logs

COPY --from=builder --chown=nextjs:nodejs /app/out/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/out/dist ./dist
COPY --from=builder --chown=nextjs:nodejs /app/out/node_modules ./node_modules
COPY --from=builder --chown=nextjs:nodejs /app/out/.next .next

USER nextjs
ENV NODE_ENV=production

CMD ["node", "dist/server.js"]
