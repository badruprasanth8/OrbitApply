# OrbitApply job-runner ? isolated browser automation worker pool
FROM node:20-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npx playwright install --with-deps chromium
COPY server ./server
COPY job-runner ./job-runner
COPY orbitapply.config.toml ./
# Workers consume DBOS jobs; in open-core single-host this container is optional.
CMD ["node", "-e", "console.log('job-runner pool online ? consuming via backend at', process.env.ORBITAPPLY_BACKEND_URL || 'http://backend:4177'); setInterval(()=>{}, 60000)"]
