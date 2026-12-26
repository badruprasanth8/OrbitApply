# OrbitApply backend ? API gateway + Knowledge Graph + DBOS coordinator
FROM node:20-slim
WORKDIR /app
ENV ONNXRUNTIME_NODE_INSTALL_CUDA=skip
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server ./server
COPY job-runner ./job-runner
COPY docs ./docs
COPY orbitapply.config.toml ./
# non-root runtime — the API writes vault/db under /app/server/data, so the
# named volume must start life owned by the node user
RUN mkdir -p /app/server/data && chown -R node:node /app
USER node
EXPOSE 4177
CMD ["node", "server/index.mjs"]
