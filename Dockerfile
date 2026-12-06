# syntax=docker/dockerfile:1.7

# ---- build ----------------------------------------------------------------
FROM node:24-bookworm-slim AS build

ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
ENV CI=true

RUN corepack enable && corepack prepare pnpm@11.7.0 --activate

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/

RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm build

# Isolate the server with production dependencies. better-sqlite3 ships
# prebuilt binaries, so no compiler toolchain is needed at any stage.
RUN pnpm --filter @magflow/server deploy --prod --ignore-scripts /out \
    && cp -r apps/web/dist /out/web \
    && node -e "const fs=require('fs');const p=require('/out/package.json');delete p.scripts;fs.writeFileSync('/out/package.json',JSON.stringify(p,null,2))"

# ---- runtime --------------------------------------------------------------
FROM node:24-bookworm-slim AS runtime

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8080 \
    DATABASE_PATH=/data/magflow.db \
    WEB_DIST=/app/web

WORKDIR /app

COPY --from=build --chown=node:node /out /app
RUN mkdir -p /data && chown node:node /data

USER node

VOLUME ["/data"]
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/index.js"]
