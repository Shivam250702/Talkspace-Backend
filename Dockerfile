# syntax=docker/dockerfile:1
FROM node:22-alpine AS base
WORKDIR /app
ENV NODE_ENV=production

FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM base AS dev
ENV NODE_ENV=development
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
EXPOSE 5500
CMD ["npm", "run", "dev"]

FROM base AS prod
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN mkdir -p storage && chown -R node:node storage
USER node
EXPOSE 5500
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://localhost:5500/api/health || exit 1
CMD ["node", "server.js"]
