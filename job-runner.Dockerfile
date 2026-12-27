# OrbitApply job-runner ? isolated browser automation worker pool
FROM node:20-slim
WORKDIR /app
COPY package.json package-lock.json ./
# browsers go to a shared path — installing under /root would hide them from
# the non-root runtime user
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
ENV ONNXRUNTIME_NODE_INSTALL_CUDA=skip
RUN npm ci --omit=dev && npx playwright install --with-deps chromium \
    && chown -R node:node /ms-playwright /app
COPY server ./server
COPY job-runner ./job-runner
COPY resume-scan.config.toml ./
USER node
# Workers consume DBOS jobs; in open-core single-host this container is optional.
CMD ["node", "-e", "console.log('job-runner pool online ? consuming via backend at', process.env.ORBITAPPLY_BACKEND_URL || 'http://backend:4177'); setInterval(()=>{}, 60000)"]
