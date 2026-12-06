# ── Stage 1: dependencies ─────────────────────────────────────────────────────
FROM node:22-alpine AS deps

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

# ── Stage 2: build ───────────────────────────────────────────────────────────
FROM node:22-alpine AS build

WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY . .

RUN npm run build

# ── Stage 3: runtime ─────────────────────────────────────────────────────────
FROM node:22-alpine

RUN addgroup -S app && adduser -S app -G app

WORKDIR /app

COPY --from=build /app/public ./public
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static

USER app

EXPOSE 3000

ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
# India time on the server, as in every trainer's browser. Today and Schedule are rendered on the server with
# `lib/today/time.ts`, which reads LOCAL time (`getHours`, `startOfDay` …); on a UTC host (App Platform, the e2e stack)
# the server drew a day 5½ hours behind the browser — React threw a hydration error (#418) on every load, and between
# midnight and 5:30 AM IST the server rendered yesterday. Node's bundled ICU resolves the zone; alpine needs no tzdata.
ENV TZ=Asia/Kolkata

CMD ["node", "server.js"]
