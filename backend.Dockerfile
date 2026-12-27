# OrbitApply backend ? API gateway + Knowledge Graph + DBOS coordinator
FROM node:20-slim
WORKDIR /app
ENV ONNXRUNTIME_NODE_INSTALL_CUDA=skip
# the same parametric renderer used by the preview is printed to PDF inside
# headless Chromium; install it in a shared path visible to the node user
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
COPY package.json package-lock.json ./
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
