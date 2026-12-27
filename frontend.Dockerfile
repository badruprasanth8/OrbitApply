# resume-scan frontend ? React 18 + WASM client scorer
FROM node:20-slim AS build
WORKDIR /app
ENV ONNXRUNTIME_NODE_INSTALL_CUDA=skip
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build:web || npx rsbuild build
FROM node:20-slim
WORKDIR /app
# Security-hardened final stage: Debian security fixes, and no npm CLI at
# all — this stage only serves static files with `node`, so the vulnerable
# dependency copies inside npm's own internals are removed outright.
RUN apt-get update && apt-get upgrade -y --no-install-recommends \
    && rm -rf /var/lib/apt/lists/* \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /root/.npm \
    && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
ENV RESUMESCAN_BACKEND_URL=http://backend:4177
COPY frontend-server.mjs ./frontend-server.mjs
COPY --from=build /app/dist ./dist
USER node
EXPOSE 5173
CMD ["node", "frontend-server.mjs"]
