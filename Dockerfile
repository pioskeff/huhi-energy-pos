FROM node:24-bookworm-slim

# Bootstrap TLS from signed security and update indexes before falling back to the full Debian index.
RUN node -e 'process.stdout.write(require("node:tls").rootCertificates.join("\n") + "\n")' > /tmp/debian-ca.pem \
    && cp /etc/apt/sources.list.d/debian.sources /tmp/debian.sources \
    && sed -i 's|http://deb.debian.org|https://deb.debian.org|g; s/Suites: bookworm bookworm-updates/Suites: bookworm-updates/' /etc/apt/sources.list.d/debian.sources \
    && (apt-get -o Acquire::https::CaInfo=/tmp/debian-ca.pem -o Acquire::Retries=2 update \
        && apt-get -o Acquire::https::CaInfo=/tmp/debian-ca.pem -o Acquire::Retries=2 install -y --no-install-recommends ca-certificates openssl \
        || (cp /tmp/debian.sources /etc/apt/sources.list.d/debian.sources \
            && apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl)) \
    && mv /tmp/debian.sources /etc/apt/sources.list.d/debian.sources \
    && rm -rf /var/lib/apt/lists/* /tmp/debian-ca.pem
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .

ENV NODE_ENV=production
ENV DATABASE_URL=file:/data/huhi.db
ENV SESSION_SECRET=build-only-session-secret-replace-at-runtime
RUN npm run db:generate && npm run build && rm -rf /app/.next/cache

RUN install -d -m 0750 -o node -g node /data /app/.next/cache
USER node
EXPOSE 3000
CMD ["sh", "-c", "node scripts/check-production.mjs && npm run db:deploy && exec node node_modules/next/dist/bin/next start"]
