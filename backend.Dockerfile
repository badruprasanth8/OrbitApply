# OrbitApply backend ? API gateway + Knowledge Graph + DBOS coordinator
FROM node:20-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server ./server
COPY job-runner ./job-runner
COPY orbitapply.config.toml ./
EXPOSE 4177
CMD ["node", "server/index.mjs"]
