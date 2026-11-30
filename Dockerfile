# Meridian ITOps — single service: API + built SPA, SQLite working copy
# mirrored into Postgres (DATABASE_URL) on Render.
FROM oven/bun:1-slim

WORKDIR /app

COPY package.json ./
COPY web/package.json ./web/package.json
RUN bun install && cd web && bun install

COPY server ./server
COPY web ./web
RUN cd web && bun run build

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8787

EXPOSE 8787
CMD ["bun", "run", "server/index.js"]
