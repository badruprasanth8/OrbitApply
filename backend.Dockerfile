# resume-scan backend ? API gateway + Knowledge Graph + DBOS coordinator
# Multi-stage: the SPA is built in a throwaway stage and shipped inside the
# backend image — all-in-one/container deployments (cloud tenants, single-
# container self-hosting) need the API to serve the frontend it pairs with;
# server/index.mjs already serves dist/ statically when it exists.

# ---- stage 1: build the SPA (wasm + typecheck + rsbuild) ----
FROM node:20-slim AS frontend-build
WORKDIR /build
ENV ONNXRUNTIME_NODE_INSTALL_CUDA=skip
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# rsbuild output lands in dist/; wasm/tsc are part of the build chain
RUN npm run build

# ---- stage 2: runtime backend + bundled SPA ----
FROM node:20-slim
WORKDIR /app
ENV ONNXRUNTIME_NODE_INSTALL_CUDA=skip
# the same parametric renderer used by the preview is printed to PDF inside
# headless Chromium; install it in a shared path visible to the node user
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
COPY package.json package-lock.json ./
# Security-hardened base: pull current Debian security fixes (libgnutls30,
# perl-base, apt CVEs).
RUN apt-get update && apt-get upgrade -y --no-install-recommends \
    && rm -rf /var/lib/apt/lists/*
# npm/npx exist here only to install dependencies — the runtime is pure
# `node` and no server code spawns them. The npm CLI bundled in the base
# image carries its own vulnerable dependency copies (tar, cross-spawn,
# brace-expansion CVEs) that have no clean upgrade path, so they are
# removed from the final image entirely after use.
# better-sqlite3 is an optionalDependency (CI tolerance), so npm ci silently
# ships images WITHOUT it when the prebuilt download or source build fails —
# fatal on arm64 where prebuilds often miss. It is NOT optional at runtime:
# the hiring store hard-requires it. Build toolchain first (source fallback
# needs python3/make/g++), then npm ci, then VERIFY it loads — a broken
# native module must fail the image build loudly, never ship broken.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/* \
    && npm ci --omit=dev \
    && (node -e "const db=new (require('better-sqlite3'))(':memory:'); db.exec('create table t(x)'); db.close()" 2>/dev/null || npm install better-sqlite3 --no-save --omit=dev --build-from-source) \
    && node -e "const db=new (require('better-sqlite3'))(':memory:'); db.exec('create table t(x)'); db.close(); console.log('better-sqlite3 native binding OK')" \
    && npx playwright-core install --with-deps chromium --only-shell \
    && chown -R node:node /ms-playwright \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /root/.npm \
    && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
COPY server ./server
COPY job-runner ./job-runner
COPY shared ./shared
COPY templates ./templates
COPY capabilities ./capabilities
COPY docs ./docs
COPY --chown=node:node extension ./extension
COPY --chown=node:node roles ./roles
COPY --chown=node:node subagents ./subagents
COPY --chown=node:node skills ./skills
COPY resume-scan.config.toml ./
COPY --from=frontend-build --chown=node:node /build/dist ./dist
# non-root runtime — the API writes vault/db under /app/data, so the
# named volume must start life owned by the node user
RUN mkdir -p /app/data && chown node:node /app/data
USER node
EXPOSE 4177
CMD ["node", "server/index.mjs"]
