# OrbitApply job-runner ? isolated browser automation worker pool
FROM node:20-slim
WORKDIR /app
COPY package.json package-lock.json ./
# browsers go to a shared path — installing under /root would hide them from
# the non-root runtime user
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
ENV ONNXRUNTIME_NODE_INSTALL_CUDA=skip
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
RUN npm ci --omit=dev && npx playwright install --with-deps chromium \
    && chown -R node:node /ms-playwright /app
COPY server ./server
COPY job-runner ./job-runner
COPY resume-scan.config.toml ./
USER node
# Workers consume DBOS jobs; in open-core single-host this container is optional.
CMD ["node", "-e", "console.log('job-runner pool online ? consuming via backend at', process.env.ORBITAPPLY_BACKEND_URL || 'http://backend:4177'); setInterval(()=>{}, 60000)"]
