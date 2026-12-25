# OrbitApply

[![CI](../../actions/workflows/ci.yml/badge.svg)](../../actions/workflows/ci.yml) [![Release](../../actions/workflows/release.yml/badge.svg)](../../actions/workflows/release.yml)

**Open-core, local-first job-search automation** — a resume studio with real ATS feedback, a 1,000+ company directory, guided browser fill, and honest human-in-the-loop application tracking. Your data never leaves your machine.

## What it does (plain English)

You import your resume once; OrbitApply scores it locally, tailors it per job across 24 live-rendered templates, and helps you apply — but it **never submits anything without you**. When a site asks for a CAPTCHA, an email OTP, or a question it can't answer truthfully, the run pauses and waits for you instead of guessing.

- **Live A4 Resume Studio** — one parametric sheet engine (`shared/resumeSheet.mjs`) powers the live preview, direct print, and the downloaded PDF identically. 24 templates, per-card live renders, zoom inspection, and a "More like this" rail.
- **FlowCV-grade design controls** — columns & split ratio, header position, font pairings, spacing rhythm, accent colors, icon contact row, centered-rule headings, left-gutter dates, edge bands, section reorder/hide, A4/Letter.
- **ATS Breakdown Drawer** — every template card and the preview toolbar carries a compact `ATS 88` pill. Click it for a check-by-check slide-over: page fill & overflow, reading order, contact extractability, section headings, date consistency — all measured from your real profile, with one-click fixes (Auto-Fit 1 Page, Switch to Single Column).
- **Honest auto-apply** — durable workflows pause at `awaiting_human_input` / `awaiting_email_otp` / `awaiting_human_review`; no application is marked submitted without positive evidence. CAPTCHAs pause the run instead of failing it.
- **Declares degraded states** — offline, missing model, or unreachable APIs produce truthful banners and empty lists — never synthetic results.

## Architecture — 4 services, open core

```
┌─────────────────────────┐     ┌──────────────────────────────┐
│  React + WASM frontend  │────▶│  Node backend (:4177)        │
│  (vite, :5173)          │     │  SQLite/JSON state · DBOS    │
│  instant local scoring  │     │  durable workflows · MCP     │
└─────────────────────────┘     └──────────┬───────────────────┘
                                           │
          ┌────────────────────────────────┼─────────────────────┐
          ▼                                ▼                     ▼
┌───────────────────────┐   ┌────────────────────────┐  ┌────────────────────┐
│ Local model server    │   │ Chrome extension       │  │ Playwright browser │
│ (Docker, optional)    │   │ (thin fill broker)     │  │ automation         │
│ qwen2.5:1.5b · :8000  │   │ MV3 · pairs to backend │  │ guided fill        │
│ free offline AI       │   │ never submits for you  │  │ pause on CAPTCHA   │
└───────────────────────┘   └────────────────────────┘  └────────────────────┘
```

The API binds **loopback only** (`127.0.0.1`), gates browser origins, and stores credentials AES-256-GCM encrypted — see `SECURITY.md` and `docs/security-and-privacy.md`.

### Declarative subagent layer

Orbit AI is a declarative multi-agent system: five specialized **subagents** (`subagents/*.md` — YAML frontmatter + plain-English guardrails, hot-reloaded) and five domain **role packs** (`roles/*.yaml` — keywords, scoring weights, section expectations) plug in without code changes. Every chat turn runs a strict 5-stage pipeline:

```
Trust Shield → Subagent Router → Knowledge Graph Hydrator → LLM Reasoning → Hard Rule Engine
```

- **Trust Shield** — pre-model classification (<10ms) blocks prompt injection and career fabrication, redirects off-topic turns. Blocked turns never touch inference.
- **Auto-Route** — a sixth category pill classifies each turn into the right subagent and pivots mid-conversation, badged in the chat trace.
- **Hard Rule Engine** — deterministic invariants on every mutation: no invented numbers, no unverified employers/skills, 300-char outreach cap, strict draft-only isolation.
- **Manage Subagents studio** — inspect, toggle, edit guardrails live, or create new subagents from the Orbit AI header; the server hot-reloads `subagents/` and `roles/` with no restart.

**Honesty invariants, enforced in code and tested in the suite:**

- AI features hard-disable with a truthful banner when no model is connected — never a silent deterministic fake presented as AI output.
- LLM bullet rewrites pass through an anti-fabrication digit-token gate: any rewrite inventing numbers/metrics absent from your originals is structurally rejected.
- Copilot chat edits live in an **isolated draft** — your master profile is never overwritten until you click **Save to Active Profile** or **Save as Tailored Copy**.
- The extension never marks an application `Submitted` without your explicit confirmation; CAPTCHAs/OTPs pause the workflow instead of failing it.
- PDF exports are 100% selectable text (real text operators, embedded fonts) — never screenshots.

## Degraded & offline behavior

OrbitApply is designed to fail *honestly*:

- **No model server** → Orbit AI shows "model not connected"; deterministic extraction and local WASM scoring keep working.
- **No network** → job scans report per-source `fallback` status and return only what real APIs yielded — no fabricated "market index" rows.
- **Missing native modules** (e.g. `better-sqlite3`, `onnxruntime` on Android/Termux) → state, vault, and Q&A memory fall back to JSON files under `data/`; the ONNX checks report themselves skipped rather than faking embeddings.
- **Undetectable CPU** → the resource probe falls back to `os.availableParallelism()` and the UI shows "cores undetectable" instead of `0`.

## Quickstart

### Desktop app (recommended)

1. Download `OrbitApply-Setup-1.0.0-x64.exe` (Windows), `.dmg` (macOS), or `.AppImage` (Linux) from Releases.
2. Launch OrbitApply — the embedded backend starts automatically; heavy assets (Playwright Chromium, ONNX weights) download to your user-data folder on first run.
3. Import your resume PDF — extraction runs locally (deterministic always, AI-assisted when the model server is up).

Once running, the desktop app lives in your **system tray / menu bar** — left-click the status-dot icon for the Control Center (service start/stop/restart, live logs, launch-at-login, extension pairing code). Closing the window hides it to the tray so the browser extension stays paired; only **Quit OrbitApply** stops services. See `docs/content/07-system-tray-control-center.md`.

### Docker Compose

```bash
docker compose up -d    # backend :4177, frontend :5173, ollama :8000 — all published on 127.0.0.1
```

### From source

```bash
npm install
npm run build          # frontend → dist/
node server/index.mjs  # backend → http://127.0.0.1:4177
npm run dev            # frontend dev server → http://localhost:5173
```

### Free offline AI (optional but recommended)

```bash
docker compose up -d model-server          # ollama on :8000
docker exec orbit-apply-model-server-1 ollama pull qwen2.5:1.5b   # one-time ~1 GB
```

`orbitapply.config.toml` ships with `active_provider = "local_model_server"` — once the container is healthy, Orbit AI rewrites bullets, extracts resumes, and answers questions entirely offline. No GPU needed; ~15 tok/s on a modern CPU. Cloud providers (OpenAI, Azure, Anthropic) are drop-in alternatives in Settings → AI Provider Config.

### Chrome extension pairing

1. In the app: Settings → Extension → download the ZIP, unzip it.
2. `chrome://extensions` → enable Developer Mode → **Load unpacked** → select the folder.
3. Click the extension icon → **Pair** — the dashboard pill turns green. Fill runs are guided: the extension populates fields, you review and submit.

## Documentation

| Doc | Contents |
|-----|----------|
| `docs/architecture.md` | Module map + where each surface lives in the tree |
| `docs/security-and-privacy.md` | Bind/origin model, vault crypto, pairing, purge controls |
| `docs/ats-and-templates.md` | Template presets, the ATS score formula, adding templates |
| `docs/content/` | Seven in-app guides (setup → tray control center) |
| `CONTRIBUTING.md` | Dev setup, PR flow, quality gates, DCO sign-off |
| `SECURITY.md` | Vulnerability reporting + the security model |

## Community contributions

### Add companies to the directory

`employers/` holds the 1,000+ Bengaluru & Global company registry as small JSON files — drop one in and the directory picks it up (deduped by domain; include a working `careersUrl`).

### Write reusable `@skills`

`skills/<slug>/SKILL.md` defines an invocable copilot skill — users run it in Orbit AI with `@your-skill`. The best skills are evidence-bound: they tell the model what it may *not* invent, not just what to do.

### Ground rules

- `npx tsc --noEmit` and `npx vitest run` must stay green.
- Never introduce a mock presented as a live capability — honest degradation over fake success.
- No user-data dependencies in tests: pin `ORBITAPPLY_LLM_PROVIDER=byo_hbs_paste` for deterministic-layer tests.
- Sign off every commit (`git commit -s`) — see `CONTRIBUTING.md` for the DCO requirement.

## Packaging

```bash
npm run dist:win     # electron-builder → release/OrbitApply-Setup-*.exe (nsis)
npm run dist:mac     # .dmg (x64 + arm64)
npm run dist:linux   # .AppImage
```

Playwright Chromium and ONNX weights are deliberately externalized to first-run download, keeping the installer lightweight.

## CI/CD

- **Every push/PR to main** runs the full gate: `npx tsc --noEmit` + `npx vitest run` — see `.github/workflows/ci.yml`.
- **Every version tag** triggers `.github/workflows/release.yml`: the test suite gates first, then native runners build the Windows .exe (NSIS), macOS .dmg, and Linux .AppImage installers plus the Chrome extension .zip, and publish them all to GitHub Releases.
- macOS artifacts are unsigned in the open-core repo — users right-click → Open on first launch. Add Apple signing secrets to your fork to produce signed builds.

## License

**Eclipse Public License 2.0** (`SPDX-License-Identifier: EPL-2.0`) — see `LICENSE`. The open core is free to use, modify, and share under EPL-2.0's copyleft terms; commercial distribution is permitted with the usual EPL-2.0 source-availability requirements. Contributions require a DCO sign-off (`git commit -s`).
