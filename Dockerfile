FROM node:24-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .

ENV NODE_ENV=production
ENV DATABASE_URL=file:/data/huhi.db
ENV SESSION_SECRET=build-only-session-secret-replace-at-runtime
RUN npm run db:generate && npm run build

RUN mkdir -p /data && chown -R node:node /app /data
USER node
EXPOSE 3000
CMD ["sh", "-c", "npm run db:deploy && npm run start"]
