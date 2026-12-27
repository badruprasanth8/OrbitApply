---
title: "Compatibility matrix"
description: "Supported runtimes, operating systems, browsers, AI providers, file types, and deployment modes."
---

## Runtime compatibility

| Component | Supported | Recommended | Notes |
|---|---|---|---|
| Node.js | 20.x | 20 LTS | Backend, build, tests, and Electron tooling |
| npm | 10.x | npm bundled with Node 20 | Use `npm ci` for reproducible installs |
| Docker Compose | v2 | Current Docker Desktop/Engine | Compose profiles control optional services |
| Electron | packaged app or `xvfb-run` on Linux | packaged desktop release | Headless Linux requires Xvfb |
| Chromium/Chrome | current stable | current stable | Browser extension is MV3 |
| Firefox | partial web-app support | latest | Extension automation is Chromium-first |
| Ollama | compatible `/v1/chat/completions` endpoints | `qwen2.5:1.5b` or `qwen2.5:0.5b` | Optional; deterministic local features continue without it |

## Operating systems

| OS | Web app | Docker | Desktop/Electron | Notes |
|---|---:|---:|---:|---|
| Linux x64 | Yes | Yes | Yes | Primary CI/QA target |
| macOS | Yes | Yes | Expected | Native module prebuilds depend on architecture |
| Windows | Yes | Yes | Expected | Use WSL2 for the most consistent contributor setup |
| Android/Termux | Degraded | No | No | `sharp`, ONNX, and SQLite native modules are optional/fallback-safe |

## AI provider compatibility

| Provider type | Status | Privacy |
|---|---|---|
| Ollama/OpenAI-compatible local endpoint | Supported | Best; local-first |
| OpenAI-compatible hosted endpoint | Supported through provider config | Depends on provider |
| No provider | Degraded but usable | Deterministic parsing/scoring/editing still work |

## Resume input compatibility

| Input | Status | Behavior |
|---|---|---|
| Text PDF | Supported | Text-layer extraction preferred |
| DOCX | Supported | Structured document extraction |
| TXT/UTF-8 | Supported | Unicode-aware parsing |
| PNG/JPEG/WebP scans | Supported with OCR | Orientation correction, confidence warnings, typed rejection for corrupt files |
| GIF/BMP/TIFF | Format-dependent | Unsupported/undecodable inputs must fail with clean 4xx errors |
| Empty/corrupt/password-protected files | Rejected safely | No crash, no silent success, no 5xx |

## Deployment modes

| Mode | Best for | Data boundary |
|---|---|---|
| Source development | Contributors | Local checkout and local state |
| Docker Compose | Self-hosters | Loopback-published services by default |
| Desktop/Electron | End users | User-data folder, embedded service lifecycle |
| Chromium extension + local backend | Guided portal fill | Local pairing; no silent submission |
| Offline/air-gapped | Privacy-first use | No job-source refresh; local model required for AI generation |
