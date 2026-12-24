# LUXORA Platform — the production image. `docker compose up` builds it; CI builds and starts it.
# The test suite runs in CI (.github/workflows/ci.yml), not here: tests are not in the build context.
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

FROM node:22-alpine
RUN apk add --no-cache dumb-init
WORKDIR /app
ENV NODE_ENV=production PORT=3000

COPY package.json server.js ./
COPY --from=deps /app/node_modules ./node_modules
COPY lib ./lib
COPY scripts ./scripts
COPY public ./public
# read at start: the registry's sources and the documents it is compiled from (lib/seed/ucos.json)
COPY _registry ./_registry
COPY Architecture*.txt UCOS*.md UCRS*.md ./
COPY docs/api/openapi.json ./docs/api/openapi.json

# the one place the app writes: a volume mounted here takes this folder's owner
RUN mkdir -m 0700 data && chown node:node data
USER node

# /readyz answers 200 only while the database answers and no shutdown has begun
HEALTHCHECK --interval=30s --timeout=5s --start-period=90s --retries=3 \
    CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/readyz" || exit 1
EXPOSE 3000
ENTRYPOINT ["dumb-init", "--"]
CMD ["node", "server.js"]
