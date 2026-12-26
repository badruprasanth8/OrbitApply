# OrbitApply frontend ? React 18 + WASM client scorer
FROM node:20-slim AS build
WORKDIR /app
ENV ONNXRUNTIME_NODE_INSTALL_CUDA=skip
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build:web || npx rsbuild build
FROM node:20-slim
WORKDIR /app
ENV ORBITAPPLY_BACKEND_URL=http://backend:4177
COPY frontend-server.mjs ./frontend-server.mjs
COPY --from=build /app/dist ./dist
USER node
EXPOSE 5173
CMD ["node", "frontend-server.mjs"]
