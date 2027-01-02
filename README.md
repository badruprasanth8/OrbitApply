# resume-scan

[![Website](https://img.shields.io/badge/website-resume--scan.com-0052CC)](https://resume-scan.com) [![Hosted app](https://img.shields.io/badge/try_hosted-app.resume--scan.com-10B981)](https://app.resume-scan.com) [![CI](../../actions/workflows/ci.yml/badge.svg)](../../actions/workflows/ci.yml) [![Documentation](../../actions/workflows/docs.yml/badge.svg)](../../actions/workflows/docs.yml) [![Release](../../actions/workflows/release.yml/badge.svg)](../../actions/workflows/release.yml)

<p align="left">
  <img src="docs/assets/brand/resume-scan-social.png" alt="resume-scan — local-first AI resume scanning and trusted job application workflows" width="720" />
</p>

**Open-source, local-first AI resume workspace — for job seekers and recruiters.** Everything runs on your machine: parsing, ATS scoring, matching, and the optional local LLM. No cloud, no API keys, no career data leaving your disk.

**[resume-scan.com](https://resume-scan.com) — product tour, live demos and the 75-second video walkthrough · [Try the hosted app](https://app.resume-scan.com/signup) — free, no setup**

**Guides:** [ATS resume checker](https://resume-scan.com/ats-resume-checker) · [50 free templates](https://resume-scan.com/resume-templates) · [AI resume tailoring](https://resume-scan.com/ai-resume-tailoring) · [How ATS parsing works](https://resume-scan.com/how-ats-parsing-works) · [For recruiters: candidate matching](https://resume-scan.com/candidate-matching-software) · [India edition](https://resume-scan.com/ats-resume-checker-india)

## What you can do with it

**As a job seeker**
- Upload your resume (PDF/DOCX/TXT, even scans and two-column layouts) — see your ATS readiness score and exactly what to fix. Extraction runs as an async job with real progress states, so large files never hit a timeout wall
- **Deterministic extraction spine**: resume structure is anchored on date lines deterministically, so even small local models can't merge two employers into one role — the model enriches structure, never invents it. Resumes containing embedded prompt-injection text are stripped before inference
- Edit with 120 declarative AI capabilities through a chat-like editor — every change evidence-bound, nothing invented
- Render professional templates, tailor against real job descriptions, track applications
- Scan job boards with honest fit ranking — five public sources (Remotive, Arbeitnow, Jobicy, RemoteOK, optional Adzuna), relevance floor, and hard exclusion of restricted-market listings ("US Only" jobs never rank for users outside the US)
- **Deep check** — one click verdicts every job requirement met / partly-met / missing against your resume; each verdict must cite a real resume line or it counts as missing (enforced in code, not by the model). Free and unlimited — the thing pay-per-check scanners charge ₹11+/check for
- **Include/exclude tailoring** — checkbox any role, bullet or section in or out of the rendered resume per application without rewriting; exclusions propagate everywhere (preview, PDF/DOCX export, copy-text, ATS score)
- Your market, your units: per-profile country, currency, and language — Indian salaries parse as lakhs/LPA and render as ₹12L, and fit scoring converts currencies before comparing
- One-click apply flow: apply URLs open directly, jobs track as in-progress automatically, per-job resume customization, mark-as-submitted when done
- **Anti-rejection layer**: low-fit applies surface the honest read before opening (score + scan-time gaps + the stronger move), and every exported PDF is round-trip verified — the text layer is extracted back out of the real bytes and roles/contact/skills must survive verbatim, because an unparseable resume is a silent rejection
- **Recruiter-inbound copilot**: paste a recruiter's screening message — location/hybrid, salary, notice-period and domain-experience questions are detected and answered strictly from your verified profile facts; gaps are flagged honestly, never fabricated yeses
- **Anti-ghosting**: recruiter threads you log decay visibly (24h DECAYING, 72h COLD), applications silent 7+ days surface follow-up nudges, and outcomes (rejected/ghosted) record as data that feeds pattern learning
- Multi-tab safe: concurrent edits across browser tabs conflict-detect (HTTP 409) instead of silently clobbering; notification center + browser pings when long scans and apply runs finish
- Installable as a PWA and responsive on phones — signup-to-value works at 360px

**The browser extension — your applications, filled honestly**

The extension turns applications from 40-minute ordeals into 3-minute reviews:
- **Live match analysis on any job posting** — LinkedIn, Naukri, Greenhouse, Lever, Workday, Wellfound — the side panel scores the posting against your verified profile as you browse
- **Guided form fill that handles the real web**: cross-frame embedded forms (the Elastic/Databricks class where forms live in iframes), intl-tel-input phone widgets (correct dial-code picker, clean E.164 output), react-select comboboxes (per-character synthetic typing that hardened widgets actually accept), typeahead location pickers with gazetteer-shaped matching
- **Correctness over coverage, enforced**: demographic self-ID questions are never touched, unanswerable fields stay empty rather than filled wrong — an empty field is a 10-second task, a wrong field is a corrupted application
- **Answer memory that compounds**: screening answers you give are captured silently and replayed across companies by archetype — "require sponsorship for visa status" at company A pre-fills the same question at company B, however differently worded. Every application you finish makes the next one shorter
- **Tailored PDF auto-attach**: the resume attached to each application is the one tailored and evidence-bound to that exact posting — generated and attached through the form's own upload widget
- **You always click submit** — the extension pauses at the final review, never submits for you, and tells you honestly what it couldn't fill

**As a recruiter**
- Create or paste a JD — get matching resumes **instantly, in real time**, ranked with quoted evidence
- Upload a resume — it's immediately scored against every open JD
- See **why** each score: the local AI explains in plain language, verified fact-by-fact before it's shown
- Pin a JD for its **KPI cockpit**: score distribution, requirement-coverage heatmap, funnel, vendor quality
- Manage clients, projects, teams, vendors, duplicates review, anonymized shortlist exports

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

| Capability execution live | Product demo (75s video) |
|---|---|
| ![AI capability executing: subagent routing, draft isolation, live re-render](docs/assets/screenshots/ai-capability-execution.png) | <video src="docs/assets/screenshots/product-demo.mp4" controls muted width="420"></video> — template gallery → job discovery → live AI edit |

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

**Your data is yours.** GDPR data-portability export built in — one click downloads everything the service holds about you as machine-readable JSON (`/api/account/export`, or Account menu → Download my data).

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

Choosing a model or provider? `npm run eval:judge` runs the judge-quality evaluation — known-truth fixtures where the correct verdicts are unambiguous — against whatever inference you have configured, in seconds. A model that fails it will misjudge your real deep-checks; one that passes (groq's free tier does, 5/5 in ~1s) is safe to trust.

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
| `docs/capability-system.md` | Declarative capability implementation contract |
| `docs/security-and-privacy.md` | Local trust boundary and privacy implementation |
| `docs/ats-and-templates.md` | ATS scoring and template renderer details |
| `docs/ui-states-and-animations.md` | Loading states, progress indicators, animations — and the honesty rules they obey |
| `CONTRIBUTING.md` | Contributor setup, quality gates, DCO sign-off, coding standards |
| `SECURITY.md` | Vulnerability reporting and security policy |

## Honesty boundaries

resume-scan is not a "guaranteed interview" product. It does not claim employer-side ATS scores, fabricate market demand, bypass application controls, auto-submit without review, or pass deterministic fallback output off as AI-generated. Those boundaries are product features, not missing polish.

## License

[EPL-2.0](LICENSE) — contributions welcome, see [CONTRIBUTING.md](CONTRIBUTING.md).
