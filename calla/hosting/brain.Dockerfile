FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY apps/brain/package.json apps/brain/tsconfig.json apps/brain/
COPY apps/brain/src apps/brain/src
COPY shared/package.json shared/tsconfig.json shared/
COPY shared/src shared/src
COPY apps/edge/package.json apps/edge/
COPY apps/ui/package.json apps/ui/
RUN npm ci --no-fund --no-audit --workspace @calla/shared --workspace @calla/brain && npm run build -w @calla/shared && npm run build -w @calla/brain && npm prune --omit=dev --no-fund --no-audit --workspace @calla/shared --workspace @calla/brain
FROM node:22-bookworm-slim
WORKDIR /app
COPY --from=build /app/ /app/
ENV NODE_ENV=production PORT=3000 LIBSQL_URL=file:/data/calla.db
RUN mkdir -p /data && chown node:node /data /app
VOLUME /data
USER node
EXPOSE 3000
CMD ["node","apps/brain/dist/server.js"]
