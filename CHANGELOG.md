# v1.1.69 — the radar you can actually see

- fix(scan): scanning card sticky — production-probed root cause of the 'invisible radar': it mounted correctly ~1169px above the viewport inside a nested scroller; the whole animation played off-screen while the user watched the results below

# v1.1.68 — stale-bundle killer + apply-path honesty batch

- fix(pwa): version-skew detection — server reports its version, the bundle knows its own, a banner offers reload when they diverge. root-causes the dead-click incident: long-lived tabs silently running obsolete builds
- fix(apply): window.confirm eliminated from the duplicate-application guard — auto-dismisses silently under automation and consumes the gesture token; the duplicate warning now rides the inline gate modal
- fix(apply): fit-gate computation containment — a throwing evidence walk can never kill a click silently again
- fix(deepcheck): one-shot retry on transient 502/503/504 — rolling deploys stop murdering in-flight verdicts
- fix(scan): radar minimum visible time — cache-fast rescans flashed the animation by in under a second, indistinguishable from zero feedback
- feat(scan): inventory cache warmer — background roleless probes keep the cache hot so users never scan cold
- fix(queue): held-below-threshold honesty — the queue header now surfaces matches the threshold is holding back, with the unblock path
- fix(overview): 'covered' requires strong fits — zero high-fit matches no longer reads as covered (#364)

# v1.1.66 — owner-dogfooding batch: identity, currency, search, apply honesty

- fix(scan): profession-derived roles when targetRoles empty + adzuna city precision — the mass-market bootstrap (#363): extraction never populated targetRoles, so non-tech users scanned into tech-dominated inventory
- fix(copilot): workspace-scoped session keys — cross-account transcript leak on the shared hosted origin (#362)
- fix(extract): import is replace semantics — importing a new resume no longer fuses the previous person's identity onto it (#378); name/headline candidates reject date-range fragments (#379)
- fix(scan): estimated salaries convert from usd — india rows no longer display 'est. $1k – $2k' (#380)
- fix(scan-ui): search haystack includes location — 'india' now finds india rows (#381)
- fix(apply): fit gate is inline ui, not window.confirm — telemetry records only choices the user actually made (#372)
- fix(apply): smart apply chain threads values through — no more 'Target Co — Target Role' placeholder workflows; review banner mounted in the queue view (#373)

# v1.1.67 — loop hardening: deep-check completeness, radar, scan honesty

- feat(scan-ui): radar sweep visualization on the scanning page — contacts light up as sources answer (#386, user-directed)
- fix(deepcheck): corpus cap 3500 → 8000 chars + batch retry — must-have verdicts no longer lost to truncation and fifo turbulence (#387)
- fix(extract): fused name+headline header lines split correctly — job titles no longer ship in identity fields
- fix(scan): gcc rides along in domain inference — cross-industry segment; the owner's scan had excluded every gcc row including five live adobe bangalore postings
- fix(scan): loud warning when scanning as a tailored variant — scores measure injected-keyword overlap, not base evidence (#395)
- fix(tailor): refusal copy says which truth happened — already-covered vs evidence-absent (#388)
- fix(scan-ui): rescan button reflects the scan's real duration — the 1.5s fake spinner is gone (#382)

# Unreleased

# v1.1.65 — inventory cache, freshness, hosted honesty, discovery flywheel

- feat(scan): inventory cache — probed employers contribute rows for 12h at zero edge pressure; repeat scans 7x faster, verified end-to-end (#351)
- feat(scan): freshness at the source — adzuna max_days_old=45 + date sort; users asked for last-30-days openings
- feat(scan-ui): hosted depth honesty banner — server-side limits surfaced plainly, desktop download prompted in results
- feat(scan): automated ats tenant discovery with identity verification — existence is not identity (wrong-company slug collisions rejected); watchlist 186 → 225 employers across mass-market consumer/travel/health/india segments

# v1.1.64 — workday inventory pressure

- fix(scan): workday pressure reduction — one search per employer using the roles' shared head noun, client-side filtering for the full role list, details capped at 2 (#350). production-verified: workday companies contributing per scan rise 10 → 14 with zero added wall time. structural remainder filed as #351 (inventory caching)

# v1.1.63 — scan reliability under the proxy ceiling

- fix(scan): bounded fanout + hard per-employer cap — scans finish inside cloudflare's 100s ceiling (#348). production-verified: full 186-employer scan completes in 18.3s inside the tenant network (previously never completed — user-visible 504s)
- ci(release): native per-arch image builds — release train wall-clock cut from ~90 to ~25 minutes (#347, closes #346)

# v1.1.62 — scan precision + automotive oem

- fix(scan): head-noun title precision — 'cloud architect' no longer matches 'Account Executive - Cloud'; the technology-word noise path is closed, and genuine rows stop being crowded out of per-company slice caps (#343)
- feat(scan): lucid motors — 618 live automotive oem postings (#342); traditional oems probed and documented structurally unavailable

# v1.1.61 — tiered watchlist architecture

- **The scan inventory transformation**: 12 → 186 live-verified employers across tiers 1–5 and thirteen domains — defence (thales/rtx/bae/spacex/anduril…), automobile (bosch/continental/valeo/lucid/waymo…), gccs (target/lowe's/mastercard/adobe/samsung/hitachi…), unicorns (sarvam/cred/meesho/swiggy…), services, product, fintech, banking, pharma, consumer, industrial, telecom. every entry probed live before seeding.
- **Domain and tier targeting in the scan ui** — persistent segment chips with icons plus t1–t5 tier chips; selections survive across scans and combine correctly (defence+t1 yields only tier-1 defence employers).
- **Resume-driven domain inference** — a defence/aerospace background preselects the defence chip, automotive preselects automobile; explicit user choice always wins. fixed a dead-on-arrival effect that fired before profile hydration.
- **Company favicons** in scan results via duckduckgo's icon service (privacy-aligned).
- feat(scan): adzuna adapter activated — india inventory with inr salaries; fixed a silent throw that meant it had never returned a row (#325)
- test(scan): scan-boundary tests narrowed with domain filters — honest ci budgets at 150+ employer scale (#340, #338)

# v1.1.59 — inference migration + deploy integrity

- tenant inference on groq across the fleet — interactive-speed deep-checks for hosted users
- fix(deploy): image-id comparison — tenants created with ':latest' were stranded forever while appearing current (cloud #18)

# v1.1.58 — red hat watchlist

- feat(scan): red hat company-careers entry — wd5 workday tenant, 75 architect postings verified live (#322)

# v1.1.57 — linkedin messaging companion

- feat(extension): recruiter-shaped inbound detection on linkedin messaging — one-click log thread (in-app confirm) + draft reply in the copilot (#318, closes #226)

# v1.1.56 — scan inventory + tailoring integrity batch

- feat(scan): SmartRecruiters adapter — Tieto-class employer inventory, role-word scoring + per-city dedupe (#315)
- feat(scan): structured countryCode ranking — iso hits beat token guessing (#316)
- fix(copilot): entity gate on rewrites — skills/technologies absent from the source profile are structurally rejected, closing the keyword-stuffing fabrication path the digit gate could not see (#317)

# v1.1.52 — scan quality, honesty + analytics batch

- **HTML-noisy job descriptions no longer drown deep-checks** — ingestion decodes entities before tag-stripping (`&amp;#42;` bullets, `&amp;lt;` text), with the whitelist lookahead so legitimate `C++ <template>` / `<time.h>` text survives. The display layer decodes too, so inventory rows already stored with entity junk render clean. Deep-check prompts get the same clean text.
- **Honest deep-check failures** — "check failed (200)" said nothing; now the actual reason surfaces: extraction HTTP errors, empty-requirement extraction, provider outages.
- **PWA manifest 401 fixed** — the manifest fetch carries credentials on hosted workspaces (crossorigin="use-credentials").
- **The ghost dimension** — analytics now measures which channels answer at all: applications 3+ weeks old split into answered (a rejection counts — silence is the enemy) vs ghosted, per source, with the same honest-cohort rules as response rates. Practice runs excluded from both — and practice detection now keys on unambiguous URLs only, so real jobs at employers literally named "Sandbox" survive.


# v1.1.51 — AI editor continuity batch

- **Navigation no longer loses the AI editor conversation** — the transcript rides inside the per-profile session blob (last 30 messages), restores on mount, and swaps correctly across save-as-copy profile switches. Returning mid-edit shows the pending state honestly, waits for completion, applies exactly the edits it missed, and says so: "applied/answered while you were away".
- **Ask-only answers survive navigation too** — the execution journal records the reply message and stamps terminal runs with a server-clock watermark; questions asked before navigating away rehydrate with their answers.
- **Cross-profile in-flight guard** — a request completing after a profile switch can no longer apply the wrong profile's patches or watermark the wrong session; each profile's own rehydration recovers the outcome instead.
- **Honest labels** — "applied" vs "answered" key off whether a patch actually merged; no-op completions read "No edit needed" rather than claiming a resume update.


## Date-aware resume library with expiring resumes

- **Expirable resumes** — uploads can expire in 7/30/90 days or on a custom date. Expired resumes drop out of matching, FTS search, the people list and both CSV exports, but are never hard-deleted: extend +30 days or mark never-expire from the candidate drawer and they re-enter the pool. Reverting the clock back works too — expiry is a filter, not a deletion.
- **Date-aware people library** — sort by newest/oldest upload, filter by upload date range, include-expired toggle, per-row last-upload date, expired badges.
- **My-JDs table upgrades** — created date column, sort controls (drafts-first, newest, title, status), zero-submissions indicator on open roles, one-click reopen of closed/filled JDs.
- **Profile-save hardening** — pending edits flush when the tab hides or the window closes, so the 1.2 s autosave debounce can never drop the last keystroke; deleting a profile tab offers a 6-second undo.
- **Backup & move machines** — export/import every profile, application and setting as one JSON file (Settings → Privacy & Data Guarantee).
- **Shareable hiring pages** — the hiring page is reflected in the URL (`?persona=employer&page=matches`), so reloads and copied links land on the same page.

## Schema

Hiring database migrates to schema v3 (`documents.expiresAt`). Existing v2 databases migrate in place; the sweep is lazy — no cron, no data loss.

# resume-scan v1.1.6 — Release Notes

## Windows hotfix — instance cascade (P0)

Repeated app launches (double-clicks, the installer's post-install auto-launch plus a manual start, a pinned shortcut hit twice) each booted a full extra copy of the app — no single-instance lock existed. Each copy carries its own renderer, GPU process and backend child, and a handful of them exhaust RAM. A second launch now focuses the running window instead.

## Crash-loop guard

A backend core that dies within seconds three times in a row is no longer relaunched — the tray reports the crash loop honestly and a manual restart (or Restart All) clears it. Streak tracking is survival-based: provably healthy launches reset it, killed or superseded processes never count as crashes.

## Brand icons

The app icon was never wired into packaging, so installers, the taskbar and alt-tab showed the default Electron icon. The resume-scan mark now ships in the window, the Windows installer, the mac dmg, and the Linux AppImage.

# resume-scan v1.1.5 — Release Notes

## Realtime matching

Creating or editing a JD now scores the entire candidate pool immediately, and uploading a resume scores it against every open JD — no manual "run matching" step. Matches, cockpit, and exports are current the moment you look at them.

## Candidate improvements

- **Guided onboarding** — the empty-profile gate is now a four-step visual checklist: upload, ATS readiness, tailor, track.
- **Question-first gap enrichment** — honest gaps in the AI Editor's skill-gap cards offer targeted questions; answers save to the QA memory bank and are reused in future application forms. Nothing is ever claimed that you didn't type yourself.

## Recruiter improvements

- Expanding a match row auto-loads the plain-language explanation **when inference is local** — with a cloud provider configured it stays a deliberate click, with a clear warning that candidate evidence would leave the machine.
- Passing gates collapse into a count chip so attention lands on gates needing review.
- Explanations are keyed to the score and evidence they were written from — rescoring regenerates rather than showing stale narratives.
- Documentation recommends `qwen2.5:1.5b` as the minimum model for recruiter pool narratives at scale.

## Fixes hardened through review

- Email extraction redesigned to token-based repair: PDF whitespace artifacts are recovered without inventing addresses from headlines, referee emails can no longer replace candidate emails, and fabricated addresses can no longer merge distinct people.
- QA memory bank keeps punctuation-bearing skills distinct (C++, C#, F#) and unifies version spellings without mixing versions.
- Removing the last requirement from a JD clears its now-meaningless match rows.

# resume-scan v1.1.4 — Release Notes

Date: 2026-12-27

## Pinned-JD KPI cockpit

- **Pin any job description** in the Hiring workspace header (up to 4, persisted across restarts) and open its KPI cockpit: score-distribution bars, requirement-coverage heatmap, submission funnel, vendor comparison donut, and weekly-submissions trend — all dependency-free SVG, no chart library, fully offline.
- **AI pool narrative**: the local model explains in plain language why the pool looks the way it does, validated by the trust shield against the exact chart numbers before anything is shown — digit-token gate, skill-scope scan, pool-count/average attachment checks, and sentence-set ordering validation. Anything unverifiable degrades honestly to exact rule-based facts.
- Drill-down from charts into the matching candidates; stale-score warning when a JD edit outdates the underlying matches.

---

# v1.1.3 — previous release notes


## Evidence-bound match explanations for recruiters

- Hiring matches now carry a **"Why this score"** explanation in plain language, written by the local LLM and verified by the trust shield before it is shown: quoted evidence must appear verbatim in the resume, every number must come from the matcher inputs, no skill may be discussed that the matcher did not evaluate, and claimed gaps must be requirements the matcher actually reported missing. Any violation — or the model being offline — degrades honestly to an exact rule-based explanation.
- Hide-names mode redacts names, emails, and phone numbers inside explanations, with date-aware redaction that preserves employment and certification dates.
- Per-job explanation caching: explanations are keyed by requisition, candidate, and privacy mode.

## Branding cleanup

- Completed the rename to **resume-scan**: environment variables are now `RESUMESCAN_*` (legacy `ORBITAPPLY_*` variables still work — they are copied at startup), Docker volumes are `resume-scan-data` / `resume-scan-models`, and all docs, comments, and service metadata use the product name.
- Note for existing Docker deployments: named volumes were renamed. Migrate with `docker volume create resume-scan-data` and copy, or re-seed — see docs/release-and-security.md.

## Release engineering (v1.1.1–v1.1.3)

- Windows installer builds for the first time (electron-builder 26 / node-gyp 12 toolchain on Node 22 lanes).
- macOS ships per-architecture dmgs (Apple Silicon + Intel) instead of a universal binary that silently mismatched native modules.
- Desktop SQLite storage is correct on every platform: the native binding is rebuilt against Electron headers, and the Linux lane builds on ubuntu-22.04 for glibc portability.
- Container images pass the strict Trivy gate: npm CLI removed from final images, tar upgraded to 8.2.2.

# resume-scan v1.1.0 — Release Notes

Date: 2026-12-27 · Test gate: **768/768 passing (73 files)**

## Hiring workspace

- Added a dedicated local-first Hiring workspace for clients, projects, teams, JDs, vendors, candidates, submissions, and audit events, backed by an isolated `ORBIT_DATA_DIR/hiring.db`.
- Added resume intake with text extraction and source-byte SHA-256, conservative identity attachment, and a review queue for possible duplicates.
- Added deterministic requirement scoring with exact resume-line evidence, separate gate labels and ordering, and matching in both JD-to-candidate and candidate-to-JD directions.
- Added first-vendor submission ownership with reasoned ownership changes, editable submission stages, candidate and JD management, and shortlist/audit CSV exports.
- Added Hiring chooser, page navigation, settings and purge controls, evidence review, responsive pages, and keyboard-accessible candidate drawer.
- Added an idempotent API-based demo seed, Hiring user/API documentation, architecture notes, and seeded match evidence in the README.

# resume-scan v1.0 — Release Notes

Date: 2026-12-23 · Test gate: **317/317 passing (41 files)** · tsc: clean

## Headline features

### Real local AI — free, offline, honest
- **Docker model server** (`ollama/ollama`, qwen2.5:1.5b, ~1 GB persistent volume) serving OpenAI-compatible inference on `:8000`. No GPU, no API keys, no data leaving your machine.
- **Orbit AI copilot** runs genuine model inference for `@quantify-impact` / `@tailor-to-jd` bullet rewrites — with a server-side anti-fabrication digit-token gate that structurally rejects invented metrics, plus per-experience chunking and greedy decoding for small-model JSON reliability.
- **AI-assisted resume extraction** through the onboarding dropzone and Profiles import — hybrid pipeline: deterministic parsing always, local-model structuring when connected, merge preferring whichever recovered more real content.
- Honest provider gate: when no model is connected, AI features hard-disable with a truthful banner — never a deterministic fake presented as intelligence.

### Draft-vs-save isolation (architectural honesty fix)
- Copilot chat edits live in an **isolated in-memory draft**. The master profile is provably untouched until you choose:
  - **Save to Active Profile** — commits the draft
  - **Save as Tailored Copy** — clones into a new named profile variant
  - **Discard Draft** — reverts cleanly
- Amber status bar shows exactly how many uncommitted changes exist.
- Fixed the underlying leak: every edit used to hit SQLite within 1.2s via the autosave chain.
- Fixed the root data-integrity bug it exposed: extracted experiences now always carry real UUIDs (null ids caused cross-job patch contamination).

### Resume studio
- 24-template gallery with live A4 preview, working zoom controls (`− / % / + / Fit`), in-place printing (no more broken popup tabs), and direct **Download PDF** (selectable text, proven byte-level) + **Word (.docx)** exports (native editable OOXML).
- Toolbar undo/redo + before/after mirror compare slider.

### Jobs, directory, applications
- 1,020-company real registry (Bengaluru + Global) with search/filters/pagination, ghost-job and low-fit badges, executive dossier drawer.
- Domain-aware role prediction — HR profiles cluster into HR roles, not "General Software Engineer".
- Guided browser fill via the thin Chrome extension broker — never submits without your explicit confirmation; CAPTCHA/OTP pauses honestly.
- AES-256-GCM credential vault, Q&A memory bank, durable workflow engine with GitLens-style activity timeline.

### Desktop packaging
- `npm run dist:win|mac|linux` — electron-builder installers (nsis/dmg/AppImage).
- Embedded backend serves the built frontend over `http://127.0.0.1:4177` — no broken file:// API calls.
- User data in `userData/orbit-data`; heavy assets (Playwright Chromium, ONNX weights) download on first run — installer stays lightweight.

## Verification highlights (all live, browser-probed)

| Claim | Evidence |
|---|---|
| Draft never leaks to master | edit → reload → master accent unchanged; save → persisted across reload; discard → clean |
| Real inference | "Rewrote 11 bullets with the connected model — verified zero new metrics" in ~30s; zero cross-contamination (`kpmgInTeva: false`) |
| Extraction end-to-end | UI file upload → "AI-assisted extraction" toast; correct name/companies/bullet counts; real UUIDs |
| Layout integrity | every A4 toolbar button inside viewport at both 1440×900 and 1280×800 |
| Zero jargon leaks | no MCP/WASM/Stagehand/ONNX/DBOS copy in user-facing surfaces |

## Known honest limitations

- qwen2.5:1.5b rewrites are conservative — faithful but not dramatic. Larger models are a config change away if you have the RAM.
- Print rendering uses real `@media print` CSS (in-place, LTR-forced) but final printed output can't be screenshot-verified in headless CI.
- Chrome extension end-to-end fill on live external portals requires the packaged extension installed in real Chrome — sandbox-verified only.
- Session drafts are intentionally ephemeral: reloading the page discards unsaved drafts. That's the honest semantic — save explicitly.

## Upgrade notes

- `RESUMESCAN_LLM_PROVIDER` env var now overrides the configured provider (dev/CI).
- `ORBIT_DATA_DIR` env var relocates the data directory (used by the desktop shell).
- Backend now serves `dist/` statically when present — set `ORBIT_SERVE_STATIC=0` to disable (tests do this automatically).
