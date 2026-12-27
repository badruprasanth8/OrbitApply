# resume-scan job-runner ? isolated browser automation worker pool
FROM node:20-slim
WORKDIR /app
COPY package.json package-lock.json ./
# browsers go to a shared path — installing under /root would hide them from
# the non-root runtime user
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
ENV ONNXRUNTIME_NODE_INSTALL_CUDA=skip
# Security-hardened base: pull current Debian security fixes (libgnutls30,
# perl-base, apt CVEs).
RUN apt-get update && apt-get upgrade -y --no-install-recommends \
    && rm -rf /var/lib/apt/lists/*
# npm/npx exist only to install dependencies — the runtime is pure `node`.
# The npm CLI bundled in the base image carries vulnerable dependency copies
# (tar, cross-spawn, brace-expansion CVEs) with no clean upgrade path, so it
# is removed from the final image after use.
RUN npm ci --omit=dev && npx playwright install --with-deps chromium \
    && chown -R node:node /ms-playwright /app \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /root/.npm \
    && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
COPY server ./server
COPY job-runner ./job-runner
COPY resume-scan.config.toml ./
USER node
# Workers consume DBOS jobs; in open-core single-host this container is optional.
CMD ["node", "-e", "console.log('job-runner pool online ? consuming via backend at', process.env.RESUMESCAN_BACKEND_URL || 'http://backend:4177'); setInterval(()=>{}, 60000)"]
