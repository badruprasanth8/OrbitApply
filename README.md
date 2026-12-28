# resume-scan

[![CI](../../actions/workflows/ci.yml/badge.svg)](../../actions/workflows/ci.yml) [![Documentation](../../actions/workflows/docs.yml/badge.svg)](../../actions/workflows/docs.yml) [![Release](../../actions/workflows/release.yml/badge.svg)](../../actions/workflows/release.yml)

<p align="left">
  <img src="docs/assets/brand/resume-scan-social.png" alt="resume-scan — local-first AI resume scanning and trusted job application workflows" width="720" />
</p>

**Open-source, local-first AI resume workspace — for job seekers and recruiters.** Everything runs on your machine: parsing, ATS scoring, matching, and the optional local LLM. No cloud, no API keys, no career data leaving your disk.

## What you can do with it

**As a job seeker**
- Upload your resume (PDF/DOCX/TXT, even scans) — see your ATS readiness score and exactly what to fix
- Edit with 120 declarative AI capabilities through a chat-like editor — every change evidence-bound, nothing invented
- Render professional templates, tailor against real job descriptions, track applications
- Scan job boards with honest fit ranking — assisted form fill that never auto-submits

**As a recruiter**
- Create or paste a JD — get matching resumes **instantly, in real time**, ranked with quoted evidence
- Upload a resume — it's immediately scored against every open JD
- See **why** each score: the local AI explains in plain language, verified fact-by-fact before it's shown
- Pin a JD for its **KPI cockpit**: score distribution, requirement-coverage heatmap, funnel, vendor quality
- Manage clients, projects, teams, vendors, duplicates review, anonymized shortlist exports

## On your phone

The same app is an installable **Progressive Web App** — open it in Chrome on Android, *Add to Home screen*, and it launches standalone with no browser chrome. The hiring workspace (matches review, duplicates, shortlists) is designed for phone widths. No app store, no native build, no fake offline mode — details and the HTTPS requirement in `docs/mobile-and-pwa.md`.

| ![resume-scan installed on an Android home screen](docs/assets/screenshots/mobile-pwa-homescreen.png) | ![Hiring workspace running as a standalone Android app](docs/assets/screenshots/mobile-pwa-hiring.png) |
|---|---|

## Quick start

```bash
git clone https://github.com/badruprasanth8/resume-scan.git
cd resume-scan
docker compose --profile core up -d   # → http://localhost:5173
```

No Docker? `npm ci && npm run build && node server/index.mjs` → `http://127.0.0.1:4177`.
Desktop installers (Windows/macOS/Linux) and the browser extension are on the [releases page](../../releases).

## Screenshots

| Profile editor + ATS readiness | 50-template live gallery |
|---|---|
| ![Profile editor with live ATS scoring and resume preview](docs/assets/screenshots/profile-editor-ats.png) | ![Measured template gallery rendering your real content](docs/assets/screenshots/template-gallery.png) |

| AI Editor — 120 declarative capabilities | Job discovery with market verification |
|---|---|
| ![AI Editor routing natural-language edits through Trust-Shielded capabilities](docs/assets/screenshots/ai-editor.png) | ![Search-first location picker with direct job-board verification links](docs/assets/screenshots/job-discovery.png) |

| Recruiter matches with quoted evidence | KPI cockpit for a pinned JD |
|---|---|
| ![Hiring matches with quoted resume evidence](docs/assets/hiring-matches.png) | ![KPI cockpit at 2000-candidate scale](docs/assets/screenshots/hiring-cockpit.png) |

| Pin-to-cockpit flow | Evidence-checked pool narrative |
|---|---|
| ![Pinning a JD and opening its cockpit](docs/assets/screenshots/hiring-cockpit-demo.gif) | ![AI pool narrative with honest rule-based fallback](docs/assets/screenshots/hiring-cockpit-narrative.png) |

## Why it's different

**The AI can never lie to you.** Every AI-written claim passes the Trust Shield before it's shown: quoted evidence must appear verbatim in the resume, every number must come from real inputs, no skill may be discussed that wasn't evaluated, claimed gaps must be requirements the matcher actually reported missing. Anything unverifiable — or the model being offline — degrades honestly to exact rule-based facts, labeled as such.

**Realtime evidence-based matching.** Matching is deterministic and immediate: scores count explicitly found JD requirements, and each match shows the exact resume line used as evidence. Create a JD, the pool is scored before you finish blinking; upload a resume, every open JD is scored against it. No manual "run matching" step.

**Local-first privacy.** Deterministic scoring and editing work fully offline; the optional local LLM (Ollama-compatible, qwen2.5) runs on your machine. Original resume files are never retained; audit trails carry no names, emails, or phone numbers. Hide-names mode redacts PII inside explanations while preserving dates.

**Human approval for external effects.** CAPTCHA, OTP, low-confidence fields, final submission, and scheduling pause or require explicit approval. The browser extension reviews every fill and never silently submits.

**Scale-proven.** Validated at 2,000 candidates × 20,000 match rows across 10 requisitions in 4 departments — paging and full-text search sub-millisecond, cockpit aggregation ~11 ms.

## Architecture

```text
┌─────────────────────────┐     ┌──────────────────────────────┐
│ React + WASM frontend   │────▶│ Node backend (:4177)         │
│ local scoring + studio  │     │ state · workflows · MCP      │
└─────────────────────────┘     └──────────┬───────────────────┘
                                           │
          ┌────────────────────────────────┼─────────────────────┐
          ▼                                ▼                     ▼
┌───────────────────────┐   ┌────────────────────────┐  ┌────────────────────┐
│ Ollama-compatible AI  │   │ Chromium extension     │  │ Durable workflow   │
│ optional local LLM    │   │ guided form fill       │  │ checkpoints/audit  │
└───────────────────────┘   └────────────────────────┘  └────────────────────┘
```

The API binds loopback by default. See `SECURITY.md` and `docs/security-and-privacy.md` for the trust boundary.

## Setup types

| Type | How |
|---|---|
| Desktop app | Download the installer from [releases](../../releases) — starts local services, tray control center, extension pairing |
| Docker | `docker compose --profile core up -d` (minimal) or `--profile full` (adds local model service + job runner) |
| From source | `npm ci && npm run build && node server/index.mjs`, or `npm run dev` for the dev server |
| Extension | Settings → download package → load unpacked in Chromium developer mode |
| Offline | Pull a local model while online (`ollama pull qwen2.5:1.5b`), then disconnect — everything except external discovery keeps working |

## Compatibility

See `docs-site/content/compatibility.md` for the full matrix. Summary: Node 20 LTS, Docker Compose v2, Chromium MV3 extension, Linux/macOS/Windows, PDF/DOCX/TXT plus supported scanned images.

## Validation

```bash
npx tsc --noEmit && npx vitest run && npm run validate:templates && npm run build
```

CI runs typecheck, the full test suite, template validation, production build, and strict Trivy scanning. Releases ship only when the security gate passes — including per-architecture desktop installers.

## Documentation

| Document | Contents |
|---|---|
| `docs-site/` | Hugo-powered product documentation — setup, compatibility, security, templates, capabilities |
| `docs/hiring-workspace.md` | Recruiter workspace guide, scoring rules, data controls, API |
| `docs/mobile-and-pwa.md` | Installable Android/mobile PWA — what works, HTTPS requirement, honest offline limits |
| `docs/capability-system.md` | Declarative capability implementation contract |
| `docs/security-and-privacy.md` | Local trust boundary and privacy implementation |
| `docs/ats-and-templates.md` | ATS scoring and template renderer details |
| `CONTRIBUTING.md` | Contributor setup, quality gates, DCO sign-off, coding standards |
| `SECURITY.md` | Vulnerability reporting and security policy |

## Honesty boundaries

resume-scan is not a "guaranteed interview" product. It does not claim employer-side ATS scores, fabricate market demand, bypass application controls, auto-submit without review, or pass deterministic fallback output off as AI-generated. Those boundaries are product features, not missing polish.

## License

[EPL-2.0](LICENSE) — contributions welcome, see [CONTRIBUTING.md](CONTRIBUTING.md).
