# OrbitApply

[![CI](../../actions/workflows/ci.yml/badge.svg)](../../actions/workflows/ci.yml) [![Release](../../actions/workflows/release.yml/badge.svg)](../../actions/workflows/release.yml)

**Open-core job-search automation** — resume tailoring with real local AI, a 1,000+ company directory, guided browser fill, and honest human-in-the-loop application tracking. Your data never leaves your machine.

## Architecture — 4 services, open core

```
┌─────────────────────────┐     ┌──────────────────────────────┐
│  React + WASM frontend  │────▶│  Node backend (:4177)        │
│  (vite, :5173)          │     │  SQLite state · DBOS durable │
│  instant local scoring  │     │  workflows · MCP resume tools│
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

### Declarative subagent layer

Orbit AI is a declarative multi-agent system: five specialized **subagents** (`subagents/*.md` — YAML frontmatter + plain-English guardrails, hot-reloaded) and five domain **role packs** (`roles/*.yaml` — keywords, scoring weights, section expectations) plug in without code changes. Every chat turn runs a strict 5-stage pipeline:

```
Trust Shield → Subagent Router → Knowledge Graph Hydrator → LLM Reasoning → Hard Rule Engine
```

- **Trust Shield** — pre-model classification (<10ms) blocks prompt injection and career fabrication, redirects off-topic turns. Blocked turns never touch inference.
- **Auto-Route** — a sixth category pill classifies each turn into the right subagent and pivots mid-conversation, badged in the chat trace.
- **Hard Rule Engine** — deterministic invariants on every mutation: no invented numbers, no unverified employers/skills, 300-char outreach cap, strict draft-only isolation.
- **Manage Subagents studio** — inspect, toggle, edit guardrails live, or create new subagents from the Orbit AI header; the server hot-reloads `subagents/` and `roles/` with no restart.

### Single-source-of-truth renderer

Live Preview, Direct Print and Downloaded PDF all render from **one compiled `.hbs` A4 document** (794×1123 px) driven by the active theme config — zero visual drift. The preview is an isolated `<iframe srcDoc>`; printing calls `iframe.contentWindow.print()` so only the pristine A4 page reaches the printer.

**Honesty invariants, enforced in code and tested in the suite:**

- AI features hard-disable with a truthful banner when no model is connected — never a silent deterministic fake presented as AI output.
- LLM bullet rewrites pass through an anti-fabrication digit-token gate: any rewrite inventing numbers/metrics absent from your originals is structurally rejected.
- Copilot chat edits live in an **isolated draft** — your master profile is never overwritten until you click **Save to Active Profile** or **Save as Tailored Copy**.
- The extension never marks an application `Submitted` without your explicit confirmation; CAPTCHAs/OTPs pause the workflow instead of failing it.
- PDF exports are 100% selectable text (real text operators, embedded fonts) — never screenshots.

## 2-minute quickstart

### Desktop app (recommended)

1. Download `OrbitApply-Setup-1.0.0-x64.exe` (Windows), `.dmg` (macOS), or `.AppImage` (Linux) from Releases.
2. Launch OrbitApply — the embedded backend starts automatically; heavy assets (Playwright Chromium, ONNX weights) download to your user-data folder on first run.
3. Import your resume PDF — extraction runs locally (deterministic always, AI-assisted when the model server is up).

Once running, the desktop app lives in your **system tray / menu bar** — left-click the status-dot icon for the Control Center (service start/stop/restart, live logs, launch-at-login, extension pairing code). Closing the window hides it to the tray so the browser extension stays paired; only **Quit OrbitApply** stops services. See docs/content/07-system-tray-control-center.md.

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

## Community contributions

### Add companies to the directory

`employers/` holds the 1,000+ Bengaluru & Global company registry as small JSON files:

```json
{
  "name": "Acme India",
  "city": "Bengaluru",
  "country": "IN",
  "industry": "SaaS",
  "size": "501-1000",
  "careersUrl": "https://acme.example/careers",
  "ats": "greenhouse"
}
```

Drop in a file and the directory picks it up — no code changes. Please include a working `careersUrl`; entries are deduplicated by domain.

### Write reusable `@skills`

`skills/<slug>/SKILL.md` defines an invocable copilot skill:

```markdown
---
name: quantify-impact
description: Strengthen passive bullets with action verbs and measurable scope.
---
# Quantify Impact
Rewrite passive phrasing into high-impact statements.
Never invent metrics, employers, or tools…
```

Users invoke it in Orbit AI with `@quantify-impact`. Skills can be toggled in **Manage Skills**, and custom skills can be created from the same modal. The best skills are evidence-bound: they tell the model what it may *not* invent, not just what to do.

### Ground rules

- `npx tsc --noEmit` and `npx vitest run` must stay green (311+ tests).
- Never introduce a mock presented as a live capability — honest degradation over fake success.
- No user-data dependencies in tests: pin `ORBITAPPLY_LLM_PROVIDER=byo_hbs_paste` for deterministic-layer tests.

## Packaging

```bash
npm run dist:win     # electron-builder → release/OrbitApply-Setup-*.exe (nsis)
npm run dist:mac     # .dmg (x64 + arm64)
npm run dist:linux   # .AppImage
```

Playwright Chromium and ONNX weights are deliberately externalized to first-run download, keeping the installer lightweight.

## CI/CD

- **Every push/PR to main** runs the full gate: 
px tsc --noEmit + 
px vitest run (343 tests) — see .github/workflows/ci.yml.
- **Every version tag** (git tag v1.0.1 && git push --tags) triggers .github/workflows/release.yml: the test suite gates first, then native runners build the Windows .exe (NSIS), macOS .dmg, and Linux .AppImage installers plus the Chrome extension .zip, and publish them all to GitHub Releases with notes from RELEASE_NOTES_v1.0.md.
- macOS artifacts are unsigned in the open-core repo — users right-click → Open on first launch. Add Apple signing secrets to your fork to produce signed builds.


## License

Open core — see LICENSE. Community contributions welcome.
