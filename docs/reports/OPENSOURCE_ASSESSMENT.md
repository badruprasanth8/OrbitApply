# resume-scan — Open-Sourcing Assessment

Assessment date: 2026-01 · scope: license fit (EPL-2.0), code security, modularity, size, and readiness gaps.

## 1. Size & Shape

| Area | Files | Lines |
|---|---|---|
| `src/` (React frontend) | 75 | 18,858 |
| `server/` (Node backend, incl. tests) | 36 | 9,479 |
| rust/wasm (tailoring engine) | 6 | 979 |
| `model-server/` (local LLM, FastAPI) | 4 | 191 |
| `employers/` (community registry) | 6 | 82 |
| docs / config / other | ~30 | ~11,880 |
| **Total tracked** | **163** | **~41,470** |

A real product, not a toy — but small enough for outside contributors to navigate. The test suite (236 tests across 28 files) lives mostly inside `server/` and `src/`, which is why no separate large test tree shows.

## 2. License Assessment — EPL-2.0 fit

**Current state: no license at all** (`package.json` has no `license` field, no `LICENSE` file). Technically that means all rights reserved — nobody can legally use, fork, or contribute. Choosing a license is the unblockable first step.

**EPL-2.0 evaluation for this codebase:**

- **Weak copyleft, file-level** — modifications to existing files must stay EPL, but new files in the same project can be any license. For a desktop automation tool that companies will want to embed into internal recruiting pipelines, this is a *good* fit: more protective than MIT for the core, more permissive than GPL for adopters.
- **EPL-2.0 is GPL-compatible by default** (unless the secondary-license notice is removed), so it does not isolate the project from the GPL ecosystem.
- **Dependency compatibility check** — every runtime dependency is permissive (MIT/Apache-2.0/BSD class): react, express, better-sqlite3, graphology, three, framer-motion, playwright-core (Apache-2.0), @dbos-inc/dbos-sdk (MIT), @browserbasehq/stagehand (MIT), @huggingface/transformers (Apache-2.0), pdfjs-dist (Apache-2.0), remotion (the one flag — **Remotion uses a custom company license** for entities above a size threshold; individuals/OSS use is free but the license terms should be disclosed in NOTICE). No GPL dependencies that would conflict with EPL-2.0.
- **Verdict: EPL-2.0 is a defensible choice.** The more common picks for this class of tool are MIT (maximum adoption, zero protection) or AGPL (maximum protection, scares enterprises). EPL-2.0 sits deliberately in between. If the goal is community contributions to the `employers/` registry and portal adapters, MIT would maximize drive-by PRs; if the goal is preventing a closed-source hosted clone, AGPL is stronger. EPL-2.0 is fine — but it is the *unusual* choice in the JS ecosystem, which adds a small friction cost to contributions.

**Required regardless of choice:**
1. Add `LICENSE` file + `license` field in package.json
2. Add license headers or a NOTICE file (Remotion attribution)
3. `licenses` field audit in CI (`license-checker` or similar)

## 3. Security Posture

**Automated surface scan results (clean):**
- Hardcoded secrets (OpenAI/Anthropic/GitHub key patterns): **0 hits**
- `eval()` usage: **0 hits**
- `innerHTML` injection sinks: **0 hits**
- Shell `exec` of user input: **0 hits**

**Genuine strengths:**
- Secrets architecture is correct by design: `resume-scan.config.toml` uses `${ENV_VAR}` interpolation and write round-trips provably preserve placeholders — secrets never touch disk in plaintext config
- ATS credentials stored encrypted in SQLite (`passwordEnc` + `iv` + `authTag` — AES-GCM shape with a machine-local `.vault-key`)
- Local-first: resume/PII never leaves the machine except to the portal being applied to
- CAPTCHA boundary is deliberate: detected, paused, surfaced to human — never bypassed (verified live against Lever)

**Honest gaps that must close before public release:**
1. **`.vault-key` sits next to the database** in `data/` — encryption-at-rest is only as strong as key storage. Acceptable for local-first, but document the threat model; consider OS keychain (Windows DPAPI / macOS Keychain via `keytar`-style binding).
2. **No auth on the localhost API** (`:4177`). Any local process can drive applications. Standard for local-first dev tools, but a malicious local webpage can't reach it thanks to CORS — verify CORS is locked to the dev origin, and document.
3. **Playwright automation of third-party portals** — the project's core function — needs a clear `LEGAL.md`/`TERMS.md` note: users automate *their own* applications; CAPTCHA/OTP walls pause for humans; respect robots/ToS is the user's responsibility. This framing already exists in the product behavior; it needs to exist in writing.
4. **`employers/` registry is a contribution surface** — JSON blobs loaded into the company directory. Validate schema strictly (it currently parses BOM-tolerant JSON, good) and never `eval`/template-interpolate registry content.
5. **Dependency pinning**: 18 runtime deps, some floating ranges — pin exact versions and enable Dependabot/Renovate before opening.

## 4. Modularity

**Well-separated:**
- `server/automation/localExecutor.mjs` — the real browser engine, self-contained, zero cloud dependency, evidence-writing by design
- `server/workflows/dbosEngine.mjs` — durable workflow state machine (checkpoint/resume/OTP)
- `server/workflows/recovery.mjs` — crash rehydration + PDF artifacts
- `src/` feature components (ScannerWorkspace, AutoApplyPanel, SettingsPage…) behind a clean rail/tab shell
- `employers/` — the community registry, intentionally PR-friendly JSON-per-company
- `model-server/` — optional Python service, degrades gracefully when absent

**Friction points for contributors:**
- `server/index.mjs` is a large express wiring file — scanning, ranking, workflow API, config API all in one. Splitting route modules (`routes/jobs.mjs`, `routes/workflows.mjs`, `routes/config.mjs`) is the single highest-value refactor for open-source readability.
- Frontend `ScannerWorkspace.tsx` carries a lot of orchestration state — the apply engine, OTP state machine, and lanes all live in one component. Works, but a `useApplyEngine` hook extraction would help.
- Scratch-file hygiene: the repo root accumulated `_*.cjs` build-script artifacts during development — these must not ship.

## 5. Readiness Verdict

| Gate | Status |
|---|---|
| Tests | ✅ 236/236 across 28 files |
| Types | ✅ `tsc --noEmit` clean |
| License | ❌ none — must choose (EPL-2.0 defensible) |
| Secrets scan | ✅ clean |
| Security docs | ❌ no SECURITY.md / threat model |
| Contribution path | ⚠️ `employers/` ready; no CONTRIBUTING.md |
| Legal framing of automation | ⚠️ correct in behavior, undocumented in writing |
| Repo hygiene | ❌ scratch files, committed `data/` runtime artifacts must be gitignored |

**Bottom line:** the engineering is open-source-grade; the *packaging* is not yet. Estimated blocking work is small: license + NOTICE, SECURITY.md, CONTRIBUTING.md, gitignore scrub of `data/`, dependency pinning, and the `server/index.mjs` route split. Everything else — including the hard part, honest real-browser automation with human-in-the-loop boundaries — is already there.
