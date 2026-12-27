---
title: "Docker Compose setup"
description: "Run frontend, backend, and optional local AI services in containers."
---

```bash
docker compose up -d
```

The default local deployment exposes the frontend on `127.0.0.1:5173` and backend on `127.0.0.1:4177`. Optional profile-only services must be stopped with the same profile flag used to start them.

For local AI:

```bash
docker compose up -d model-server
docker exec orbit-apply-model-server-1 ollama pull qwen2.5:1.5b
```

Docker networking note: `host.docker.internal` normally resolves to the Docker bridge gateway, not host loopback. Configure provider URLs from the container's point of view.
