# OrbitApply backend ? API gateway + Knowledge Graph + DBOS coordinator
FROM node:20-slim
WORKDIR /app
ENV ONNXRUNTIME_NODE_INSTALL_CUDA=skip
# the same parametric renderer used by the preview is printed to PDF inside
# headless Chromium; install it in a shared path visible to the node user
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
COPY package.json package-lock.json ./
# Security-hardened base: pull current Debian security fixes (libgnutls30,
# perl-base, apt CVEs) and replace the npm CLI bundled inside node:20-slim -
# its internals (tar 6.x, cross-spawn, brace-expansion) carry flagged CVEs
# that only exist in npm's own node_modules, never in the app runtime.
# Pinned to npm@11: npm 12 requires node >=22, and npm 11.21.x already
# bundles the fixed tar 7.5.22 / drops cross-spawn / brace-expansion 5.x.
RUN apt-get update && apt-get upgrade -y --no-install-recommends \
    && rm -rf /var/lib/apt/lists/* \
    && npm install -g npm@11 \
    && npm cache clean --force
RUN npm ci --omit=dev && npx playwright-core install --with-deps chromium --only-shell \
    && chown -R node:node /ms-playwright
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
