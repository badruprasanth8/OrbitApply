# resume-scan

[![CI](../../actions/workflows/ci.yml/badge.svg)](../../actions/workflows/ci.yml) [![Documentation](../../actions/workflows/docs.yml/badge.svg)](../../actions/workflows/docs.yml) [![Release](../../actions/workflows/release.yml/badge.svg)](../../actions/workflows/release.yml)

<p align="left">
  <img src="docs/assets/brand/resume-scan-social.png" alt="resume-scan — local-first AI resume scanning and trusted job application workflows" width="720" />
</p>

**resume-scan** is an open-source, local-first AI resume and job-application workspace. It parses resumes locally, measures ATS readiness, renders professional templates, tailors applications against real job descriptions, and assists with portal workflows without silently submitting anything or inventing career facts.

The repository was formerly developed under a different name; **resume-scan** is the product and public brand.

## Quick start

```bash
git clone https://github.com/badruprasanth8/resume-scan.git
cd resume-scan
docker compose --profile core up -d   # → http://localhost:5173
```

No Docker? `npm ci && npm run build && node server/index.mjs` serves the app on `http://127.0.0.1:4177`. Full setup types (desktop, offline, extension) are below.

## Screenshots

| Profile editor + ATS readiness | 50-template live gallery |
|---|---|
| ![Profile editor with live ATS scoring and resume preview](docs/assets/screenshots/profile-editor-ats.png) | ![Measured template gallery rendering your real content](docs/assets/screenshots/template-gallery.png) |

| AI Editor — 120 declarative capabilities | Job discovery with market verification |
|---|---|
| ![AI Editor routing natural-language edits through Trust-Shielded capabilities](docs/assets/screenshots/ai-editor.png) | ![Search-first location picker with direct job-board verification links](docs/assets/screenshots/job-discovery.png) |

## Why it is different

- **120 declarative AI capabilities** — capability behavior lives in YAML manifests across 12 lanes, not hard-coded AI editing branches. Manifests are hot-reloadable and user overlays can extend them.
- **Trust Shield before AI** — prompt-injection and career-fabrication checks run before inference; schema, evidence, output-grounding, rule-engine, approval, and audit validation surround execution.
- **Evidence-bound output** — capabilities must not invent employers, skills, dates, metrics, citations, salaries, market data, or application outcomes. Missing evidence produces an honest degraded result.
- **Human approval for external effects** — CAPTCHA, OTP, low-confidence fields, final submission, scheduling, and automation state changes pause or require explicit approval.
- **Measured template system** — reusable JSON design artifacts drive the resume renderer, including FlowCV-inspired measured replicas, multipage sidebar continuation, ATS-friendly text output, and PDF parity validation.
- **Local-first privacy** — deterministic scoring/editing works offline; Ollama-compatible local inference avoids paid API tokens and keeps career data on the machine.
- **Hiring workspace** — a separate local workflow for clients, projects, teams, JDs, resume intake, duplicate review, evidence-backed matching, vendor ownership, shortlist exports, and a pinned-JD KPI cockpit with trust-shielded AI pool narratives.

## AI capability lanes

| Lane | Examples |
|---|---|
| Resume design/layout | templates, palettes, font pairings, columns, density, pagination, photo mode |
| Resume content/editorial | bullet polish, filler removal, tense, persona summaries, revision comparison |
| Profile evidence graph | import provenance, explicit profile mutations, employer verification, evidence citations |
| ATS extraction/scoring | ATS score, parse order, keyword coverage, OCR confidence, PDF text layer |
| Job discovery/market | scan evidence, dedupe, fit ranking, company directory, location mapping, honest salary limits |
| Tailoring/application packet | parse JD, tailor resume, gap analysis, cover notes, outreach, referral drafts |
| Portal/form automation | portal detection, field mapping, autofill preview, Q&A recall, CAPTCHA/OTP pauses |
| Interview/offer communication | interview prep, STAR stories, offer analysis, negotiation, follow-up, rejection replies |
| Workflow lifecycle/tracking | durable checkpoints, recovery, scheduling, concurrency, approval gates, audit trail |
| Analytics/KPI learning | funnel, template outcomes, portal rates, weekly reports, quality metrics |
| Privacy/security/data control | injection/fabrication shields, redaction, PII boundary, export, purge, egress review |
| AI platform/admin | capability loader/conformance, subagents, role packs, provider health, undo/redo, replay |

Capabilities that need live scan/portal/workflow context return truthful `evidence required`, `degraded`, or `approval required` outcomes when that context is absent.

## Hiring workspace

The Hiring workspace organizes clients, projects, teams, JDs, candidates, and vendor submissions in a separate local SQLite database.
Matching is deterministic: scores count explicitly found JD requirements, and each match can show the exact resume line used as evidence.
Missing requirements are shown as not found; gate failures affect sorting and labels, never automatic rejection.
Original resume files are not retained, and audit details avoid candidate names, email addresses, and phone numbers.

![Hiring matches with quoted resume evidence](docs/assets/hiring-matches.png)

## Evidence-checked match explanations

Recruiters can ask **why** a candidate scored the way they did. The local AI model writes a plain-language explanation — but it is only shown after the trust shield verifies every factual anchor: quoted evidence must appear verbatim in the resume, every number must come from the match inputs, no skill may be discussed that the matcher did not evaluate, and claimed gaps must be requirements the matcher actually reported missing. Anything unverifiable — or the model being offline — degrades honestly to an exact rule-based explanation. Hide-names mode redacts names, emails, and phone numbers inside explanations while preserving employment and certification dates.

## KPI cockpit for pinned JDs

Pin any job description in the Hiring workspace header and it stays one click away as you work. Each pinned JD has a **KPI cockpit**: score-distribution bars, a requirement-coverage heatmap (which must-haves the pool actually evidences — so you can tell a weak pool from an unrealistic JD), the submission funnel, vendor quality comparison, and a weekly-submissions trend. Every number is an exact aggregate of matcher and pipeline records — the charts are dependency-free SVG, fully offline.

An **AI pool narrative** explains in plain language why the pool looks the way it does — verified by the trust shield against the exact chart numbers before it is shown. Anything unverifiable degrades honestly to the rule-based facts, labeled as such.

![KPI cockpit for a pinned JD at 2000-candidate scale](docs/assets/screenshots/hiring-cockpit.png)

| Pin-to-cockpit flow | Evidence-checked pool narrative |
|---|---|
| ![Pinning a JD and opening its cockpit](docs/assets/screenshots/hiring-cockpit-demo.gif) | ![AI pool narrative with honest rule-based fallback](docs/assets/screenshots/hiring-cockpit-narrative.png) |

Scale-validated: 2,000 candidates × 20,000 match rows across 10 requisitions in 4 departments — keyset paging and FTS search stay sub-millisecond, cockpit aggregation completes in ~11 ms.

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

The API binds loopback by default. Credentials and sensitive local state are protected by the platform security model; see `SECURITY.md` and `docs/security-and-privacy.md`.

## Setup types

### Desktop app

Use the packaged Electron app when releases are available. The desktop shell starts local services, exposes the tray control center, and keeps the browser extension paired while the window is hidden.

### Docker Compose

Every service is profile-gated so low-spec machines can run a minimal footprint:

```bash
docker compose --profile core up -d   # frontend + backend → http://localhost:5173
```

Full topology with the local model service and job runner:

```bash
docker compose --profile full up -d
docker exec orbit-apply-model-server-1 ollama pull qwen2.5:1.5b
```

### From source

```bash
npm ci
npm run build
node server/index.mjs   # backend → http://127.0.0.1:4177
npm run dev             # frontend dev server → http://localhost:5173
```

### Browser extension

1. Open Settings and download the extension package.
2. Load it unpacked in Chromium/Chrome developer mode.
3. Pair it with the local backend.
4. Review every fill and submit manually.

The extension must not bypass CAPTCHA/OTP, invent answers, silently submit, or mark an application submitted without positive evidence.

### Offline / air-gapped

Pull a local Ollama-compatible model while online, then disconnect. Deterministic parsing, editing, templates, ATS checks, local state, and local inference continue. External discovery is degraded honestly.

## Compatibility

See the Hugo documentation matrix at `docs-site/content/compatibility.md` for supported runtimes, operating systems, browsers, input formats, deployment modes, and AI providers. Summary: Node 20 LTS, Docker Compose v2, Chromium MV3 extension, Linux/macOS/Windows web app, degraded Android/Termux behavior, PDF/DOCX/TXT plus supported scanned images.

## Validation

```bash
npx tsc --noEmit
npx vitest run
npm run validate:templates
npm run validate:docs   # requires Hugo in PATH
npm run build
```

CI runs typecheck, the full test suite, template validation, production build, and strict Trivy filesystem scanning. The documentation workflow builds the Hugo site with a pinned, hash-verified Hugo binary.

## Documentation

| Document | Contents |
|---|---|
| `docs-site/` | Hugo-powered product documentation, setup types, compatibility, security, templates, capabilities |
| `docs/hiring-workspace.md` | Hiring workspace user guide, scoring rules, data controls, and API |
| `docs/capability-system.md` | Declarative capability implementation contract |
| `docs/architecture.md` | Repository/module map |
| `docs/security-and-privacy.md` | Local trust boundary and privacy implementation |
| `docs/ats-and-templates.md` | ATS scoring and template renderer details |
| `CONTRIBUTING.md` | Contributor setup, quality gates, DCO sign-off |
| `SECURITY.md` | Vulnerability reporting and security policy |

## Honesty boundaries

resume-scan is not a “guaranteed interview” product. It does not claim employer-side ATS scores, fabricate market demand, bypass application controls, auto-submit without review, or treat deterministic fallback output as model-generated AI. Those boundaries are product features, not missing polish.

## License

resume-scan is open source under the [EPL-2.0](LICENSE) (Eclipse Public License 2.0). Contributions are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md) for the DCO sign-off workflow, and [SECURITY.md](SECURITY.md) for vulnerability reporting.
