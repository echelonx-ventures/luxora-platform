# LUXORA Platform — Multi-stage Dockerfile for production
# Build stage
FROM node:22-alpine AS builder

# Install build dependencies
RUN apk add --no-cache python3 make g++ git

WORKDIR /app

# Copy package files
COPY package*.json ./

# Install all dependencies (including dev for build/test)
RUN npm ci

# Copy source code
COPY . .

# Run tests and syntax checks
RUN npm test

# Production stage
FROM node:22-alpine AS production

# Install runtime dependencies only
RUN apk add --no-cache \
    dumb-init \
    curl \
    ca-certificates \
    && addgroup -g 1000 -S luxora \
    && adduser -u 1000 -S luxora -G luxora

WORKDIR /app

# Copy package files
COPY package*.json ./

# Install production dependencies only
RUN npm ci --omit=dev && npm cache clean --force

# Copy built application from builder
COPY --from=builder --chown=luxora:luxora /app/lib ./lib
COPY --from=builder --chown=luxora:luxora /app/scripts ./scripts
COPY --from=builder --chown=luxora:luxora /app/public ./public
COPY --from=builder --chown=luxora:luxora /app/server.js ./
COPY --from=builder --chown=luxora:luxora /app/.github ./.github

# Create non-root user directories
RUN mkdir -p /app/logs /app/tmp && chown -R luxora:luxora /app

# Switch to non-root user
USER luxora

# Health check
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
    CMD curl -f http://localhost:3000/health || exit 1

# Expose port
EXPOSE 3000

# Use dumb-init for proper signal handling
ENTRYPOINT ["dumb-init", "--"]

# Start application
CMD ["node", "server.js"]

# ===========================================
# SBOM Generation Stage (separate image for CI)
# ===========================================
FROM node:22-alpine AS sbom

RUN apk add --no-cache curl

WORKDIR /app

# Install syft for SBOM generation
RUN curl -sSfL https://raw.githubusercontent.com/anchore/syft/main/install.sh | sh -s -- -b /usr/local/bin

# Copy package files for SBOM
COPY package*.json ./
RUN npm ci --omit=dev

# Generate SBOM in SPDX format
RUN syft packages dir:. -o spdx-json=/app/sbom.spdx.json

# ===========================================
# Cosign Signing Stage (separate image for CI)
# ===========================================
FROM gcr.io/projectsigstore/cosign:v2.2.3 AS cosign

# This stage is used in CI to sign images
# Usage: docker run --rm -v $(pwd):/workspace cosign sign --key cosign.key luxora:tag