# Multi-stage build — smaller image than Nixpacks (avoids unpack/disk failures on Coolify).
FROM node:22-slim AS build

WORKDIR /app

COPY package.json package-lock.json .npmrc ./
RUN npm ci

COPY . .

ARG VITE_GOOGLE_CLIENT_ID
ENV VITE_GOOGLE_CLIENT_ID=$VITE_GOOGLE_CLIENT_ID

ARG VITE_PIMLICO_API_KEY
ENV VITE_PIMLICO_API_KEY=$VITE_PIMLICO_API_KEY

# Cap V8 heap so the build GCs under memory pressure instead of being OOM-killed
# on constrained deploy hosts (Coolify box shares RAM with Postgres + helper).
ENV NODE_OPTIONS=--max-old-space-size=2048

RUN npm run build

# ── Runtime ───────────────────────────────────────────────────────────────────
FROM node:22-slim AS runtime

WORKDIR /app

ENV NODE_ENV=production

COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev --omit=optional

COPY --from=build /app/dist ./dist
COPY --from=build /app/server ./server
COPY --from=build /app/public ./public

EXPOSE 3000

CMD ["npm", "run", "start"]
