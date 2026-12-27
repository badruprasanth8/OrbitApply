---
title: "Offline and air-gapped setup"
description: "Run deterministic features and local AI without external network calls."
---

Use Docker Compose or source setup with a local Ollama-compatible endpoint, pull the model while online, then disconnect. In offline mode:

- deterministic parsing, editing, templates, ATS checks, history, and local state continue;
- local model inference works when the model server is available;
- external job discovery is degraded honestly;
- capabilities whose evidence or side effects are unavailable return truthful unavailable/degraded responses instead of fabricating results.

Keep local model weights out of git.
