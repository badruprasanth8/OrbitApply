# resume-scan backend ? API gateway + Knowledge Graph + DBOS coordinator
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
RUN npm ci --omit=dev && npx playwright-core install --with-deps chromium --only-shell \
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
# non-root runtime — the API writes vault/db under /app/data, so the
# named volume must start life owned by the node user
RUN mkdir -p /app/data && chown node:node /app/data
USER node
EXPOSE 4177
CMD ["node", "server/index.mjs"]
