# Verification Report — Persistent Browser Side Panel & Live Job Session Walkthrough

Date: 2026-12-24 · Branch: master · Test gate: **389/389 passing (46 files)** · tsc: clean · Live BDD: **106/106 at 1440×900 and 1280×800**

## -1. Latest cycle — Master Pre-Release Validation (tray control center, design studio, pillar benchmark)

| Gate | Result |
|---|---|
| BDD both viewports, final code | 106/106 + 106/106 |
| Chaos gauntlet (120 corpus, 151 scenarios) | 151/151 ALL GREEN |
| Market-survival pillar benchmark | 22/22 probes green |
| Visual audit (tray, gallery, palettes, multipage, mirror slider) | zero defects both viewports |
| `npm run pack` | exit 0, all 7 electron artifacts in app.asar |

Healed: templates-tab blind fine-tuning (live A4 preview mounted), stale-palette accent veto (staleness gate), missing Current-CTC/Notice-Period form slots (canonical Indian/global vocabulary + radio priors), silent-empty required fields (human-gated). Data-safety catch: removed a benchmark probe that would have purged the QA-memory bank. Full detail: `PRE_RELEASE_GAUNTLET_REPORT.md`.

---

## 0. Current cycle — chrome.sidePanel copilot, ambient detection, guided human-in-the-loop fill

| Requirement | Status | Evidence |
|---|---|---|
| MV3 `chrome.sidePanel` + Firefox `sidebar_action` | ✅ | `extension/manifest.json` — `sidePanel` permission, `side_panel.default_path`, `sidebar_action`; toolbar click opens the docked panel (`setPanelBehavior` + `chrome.action.onClicked` fallback); zip whitelist ships `sidepanel.html/js`; BDD asserts the bundle structure byte-honestly |
| Persistent panel in resume-scan aesthetic | ✅ | `extension/sidepanel.html/js` — #F8FAFC canvas, white bordered cards, cobalt CTAs; pairing flow lives inside the panel (popup removed from action); connection dot names the active profile |
| Ambient job detection on all portals | ✅ | `extractJobContext()` in `content.js` — per-site selectors for LinkedIn/Naukri/Wellfound/Workday + Greenhouse/Lever/generic fallbacks; title/company/location/postedAge/JD; publishes `orbit-session-context` even without a form present; debounced re-scan on SPA mutations; manifest matches + host_permissions extended to LinkedIn/Naukri/Wellfound |
| Live Orbit AI analysis (`POST /api/extension/analyze-session`) | ✅ | match badge (Strong/Moderate/Low-Fit), freshness badge (early-bird <24h / active / repost / ghost warnings), verified matched strengths with evidence counts, honest missing skills, ordered next-best-actions; **low-fit postings hide guided fill — the honesty gate is verified in a live browser** |
| Pinterest-style pin (`POST /api/jobs/pin`) | ✅ | deduped by URL or title+company, `data/pinned-jobs.json` (500 cap), carries match score; BDD proves exactly-one-pin after repeat pinning |
| 4-step guided walkthrough, human-in-the-loop | ✅ | one shared `runGuidedFill()` pipeline behind FAB + panel: step 1 profile fields → step 2 tailored PDF via DataTransfer → step 3 screening memory application (new `GET /api/extension/qa-memory` + `applyQaMemory` fuzzy label matching) → step 4 amber gate, never auto-submits; milestones stream via `orbit-fill-step` relays into the live panel checklist |
| Durable activity timeline | ✅ | `server/services/activityEvents.mjs` SQLite store; JOB_PAGE_SCANNED/JOB_PINNED/DRAFT_TAILORED_FOR_JOB/GUIDED_FILL_PAUSED_FOR_USER/USER_CONFIRMED_SUBMITTED logged with throttle; merged into `/api/activity`; `/api/activity/session-events` endpoint; panel renders a live session feed |
| Verified in agent-browser at 1440×900 | ✅ | `tests/bdd/extensionHarness.mjs` — REAL unpacked extension in headless Chromium (persistent context, `--load-extension`): real service worker, real pairing through the panel UI, real manifest-matched content-script injection (sandbox posting fulfilled at the network layer), real DataTransfer PDF attach, real memory answer applied on the page, real activity rows. Nothing mocked |

## 0.1 Bugs caught by the loop this cycle

1. **Skill-matching fabrication bug (honesty-critical)** — `analyzeJdAgainstProfile` corpus matching used raw substrings: "go" hitchhiked on "governance", fabricating verified strengths on mismatched jobs. Fixed with word-boundary matching for atomic skills; ultra-short names ("go"/"c"/"r") now require declared-skill evidence. Mismatched rust-kernel probe: score dropped 42%→24%, gaps surfaced honestly.
2. **Route collision** — the bridge's token-authed `/api/qa-memory/save` shadowed the dashboard's own same-path route, 401ing all dashboard memory saves. Bridge route moved to `/api/extension/qa-memory/save`.
3. **Extension zip whitelist** — predated the panel: `sidepanel.html/js` would have been missing from every user download. Caught by the byte-honest zip-structure scenario on first run.
4. **Analysis race** — bootstrap + broadcast fired two concurrent analyze-session calls for the same posting, double-logging scan events. Client-side 5-minute per-URL TTL in the panel.

## 0.2 Honest notes

- The BDD harness drives the panel as an extension TAB (`chrome-extension://id/sidepanel.html`) because headless Chromium cannot dock a true side panel — same HTML/JS/APIs, same messaging; the geometry of docking is Chrome's own chrome, not product logic.
- `chrome.sidePanel.open()` from the FAB is best-effort: Chrome requires a user-gesture chain that messaging does not always preserve; the toolbar-icon path (`openPanelOnActionClick`) is the reliable opener.
- "go" matching the rust-kernel fixture is correct behavior — the active profile literally declares it as a skill; verified during debugging.
- Coverage: 86 → 92 scenarios; doc-to-BDD gate at 100% (5 new doc sections in `05-jobs-directory-and-extension-fill.md`, all keyword-covered).

---

---

## Archive — FlowCV-Parity Customization Surface (WYSIWYG, Footers, Letter, Accent Targets, Page Breaks)

Date: 2026-12-24 · Test gate: 356/356 · Live BDD: 86/86 at both viewports

## 0. Archive cycle — closing the FlowCV customization gaps

Driven by the forensic teardown (`../internal/COMPETITIVE_TEARDOWN_FLOWCV_VS_RESUME_SCAN.md`); every gap closed is executable-verified, not anecdotal:

| Upgrade (teardown ranking) | Status | Evidence |
|---|---|---|
| WYSIWYG inline rich text in prose fields (#1) | ✅ | `src/components/RichTextToolbar.tsx` — floating B/I/U/Link toolbar on focus; markdown-lite markers (`**` `*` `__` `[](url)`) expand into styled spans in `shared/resumeSheet.mjs` `richText()`, applied AFTER html-escaping (zero injection surface); wired into bullets, summary, extra-section descriptions in `ProfileStage.tsx`; BDD asserts all 4 element types in the packed document |
| Footer band (#2) | ✅ | `footer` customization key — name (left), custom text (center), `Page X of N` (right); absolutely positioned inside the bottom margin so pagination/parity are undisturbed; packer-rendered per page; BDD asserts correct numbering on a 2-page document |
| Granular accent targets (#4) | ✅ | `accentTargets` — independent toggles for bullets/headings/entry-titles/dates/name in the engine + CustomizeStudio pill toggles; BDD proves dates-only recoloring leaves headings untouched |
| Manual page breaks (#5 partial) | ✅ | `pageBreakBefore` section keys; packer flushes before the pinned section's heading; per-section toggle in the section-order list; BDD proves skills forced to page 2 with room to spare on page 1 |
| 9 heading rule styles (#6) | ✅ | boxed, thick-rule, dotted, none added to underline/left-bar/pill/double-rule/minimal — full SegRow in the studio |
| New section types (#7) | ✅ | Interests, Courses, Publications, References, Custom added to the catalog (`AddSectionModal`), the `ResumeSectionKey` union, engine titles, icons and studio labels — 13 total section types |
| US Letter (#8) | ✅ | `pageFormat: 'A4' \| 'Letter'` threaded through measurement widths, packer reference geometry, `@page` CSS, `.resumePage` shell, server `page.pdf()` format AND the DOCX twips page size; BDD asserts Letter is wider+shorter in real px |
| Photo size + grayscale (#9) | ✅ | small/medium/large scale + `filter:grayscale(1)` in the engine; studio controls |
| spacingFactor (#10) | ✅ | 0.8–1.25 vertical-rhythm multiplier applied to every block margin in the engine; DiscreteStepper in the studio |
| Inline AI micro-actions (#3) | ✅ pre-existing | Quantify/Action-Verbs/Keywords/Concise inline buttons already ship in the bullet editor — deterministic local transforms, honest by construction (no hallucination surface); richer than FlowCV's paywalled equivalent in the trust dimension |

**Key-count parity:** the customization schema now spans ~55 keys vs FlowCV's 31-key template object — with exact round-trip persistence through the legacy design object proven by a dedicated bridge probe (10/10 extended keys survive `customizationFromLegacy` ↔ `legacyFromCustomization`).

**Live-verified:** `POST /api/export/pdf` with Letter format + footer + 2-page fixture → rendered 2, pdf 2, parity true, real `%PDF-` bytes.

## 0.1 Regression safety

- `clampDesignConfig` extended (heading/bullet enums + spacingFactor clamp) so the new keys survive the design round-trip instead of reverting to fallbacks — the trap this architecture creates for naive key additions.
- Template presets regenerated (`scripts/gen-template-presets.mjs`) — the static registry carries the new keys; the vitest JSON-equality contract keeps source and registry in lockstep.
- BDD scenario count 81 → 86; doc-to-BDD coverage gate still at 100% (the two new doc sections are keyword-covered by the new scenarios).

---

## Archive — Parametric JSON Template Engine, Multi-Page Packer & Page-Parity PDF

Date: 2026-12-24 · Test gate: 356/356 · Live BDD: 81/81 at both viewports

## 0. Archive cycle — single-renderer unification

| Requirement | Status | Evidence |
|---|---|---|
| Parametric JSON presets for all 24 templates | ✅ | `templates/<id>.json` pure JSON source-of-truth + generated static registry (rsbuild-safe); `src/types/resumeCustomization.ts` typed ~40-key schema |
| One parametric inline-styled renderer, zero duplicates | ✅ | `shared/resumeSheet.mjs` is the ONLY resume renderer — legacy React `A4PageDocument` purged from `LiveA4ResumePreview.tsx`, server `.hbs` pipeline (`renderResumeHtml`/`exportPdfBuffer`/`buildViewModel`/`resume.hbs`) deleted; zero references repo-wide |
| 100% inline-styled canvas | ✅ | every color/mm-margin/pt-size/%-split is a self-contained inline style — no external CSS classes inside the resume canvas |
| Off-screen multi-page packer | ✅ | hidden measurement root at `left:-10000px` + `getBoundingClientRect` (+margins) packs blocks into discrete `210mm×297mm` `.resumePage` containers; measurement root removed after packing |
| Orphan-heading guarantee | ✅ | packer keeps every section heading attached to its first entry + post-pass guard; BDD asserts zero trailing headings on a live 2-page document |
| `Page 1 of N` indicator | ✅ | toolbar pill in `LiveA4ResumePreview`, scroll-tracked |
| previewPageCount-verified PDF | ✅ | `POST /api/export/pdf` returns `X-Resume-Page-Count`/`X-Resume-Rendered-Pages`/`X-Resume-Page-Parity` headers; live-verified 2/2/true; BDD scenario proves it end-to-end |
| customization-synced DOCX | ✅ | `legacyFromCustomization` bridge drives accent/columns/typography/section-order in the Word export |
| Instant gallery thumbnails | ✅ | IntersectionObserver lazy mounting + unified `buildSheetDocumentHtml` frames in `TemplateGallery.tsx` |
| Editorial masthead unmistakably distinct | ✅ | full-bleed 210mm banner masthead verified live: width==page width, top position, columns below — the "looks like plain text" bug is dead |
| Docs + BDD updated | ✅ | `docs/content/03-profiles-and-resume-studio.md` documents engine/packer/parity; new 2-page parity scenario; 81 scenarios green at both viewports |

## 0.1 Bugs caught this cycle

1. **Masthead packed inside the narrow column** — editorial banner header measured at content width but rendered inside the 68% main column: the root cause of the "no visible transformation" complaint persisting into the parametric engine. Packer now extracts the masthead, renders it full-bleed above the column grid on page 1, and deducts its height from page-1 capacity.
2. **Measurement root leaked into print pagination** — extra blank PDF pages (rendered=2, pdf=3) until the off-screen root was removed post-packing. Caught by the parity probe, fixed in `shared/resumeSheet.mjs`.
3. **Margin-blind measurement** — `getBoundingClientRect` excludes margins; every block undercounted ~10px. Fixed in the packer's measure function.
4. **Vite glob imports don't survive rsbuild production** — template presets ship as a generated static registry instead; JSON files remain the source of truth.

---

## Archive — Visual Feedback, Module-Segregated Docs & Metaphor Scrub

Date: 2026-12-24 · Branch: master · Test gate: **356/356 passing (44 files)** · tsc: clean · Live BDD: **80/80 at 1440×900 and 1280×800**

### Cycle outcome — unmistakable UI feedback + docs portal rebuild


| Requirement | Status | Evidence |
|---|---|---|
| Editorial Slate dramatically distinct in compiled `.hbs` | ✅ | `columns: 'mix'` masthead family implemented in `server/templates/resume.hbs` + view model; structural divergence proven by BDD compiled-document comparison |
| Dark sidebar family renders white-on-accent typography | ✅ | banner colorMode + two-column compile verified live |
| Template switching visibly transforms live preview | ✅ | full user-flow BDD scenario: Templates tab → card → confirm → iframe `srcDoc` structure transforms |
| Structured insight cards for read-only generations | ✅ | `InsightCard.tsx` — sections, verified-metric badges, Copy Talking Points; live DOM assertion in interview-prep scenario |
| Edit confirmation toast + A4 flash | ✅ | `edit-confirmation-pill` testid asserted in live DOM after copilot edits |
| Zero external product metaphors repo-wide | ✅ | scrubbed from UI/docs/README/CSS; regression-proofed by BDD DOM assertion + vitest compile assertion on every run |
| `/docs` rebuilt into 4-module manual | ✅ | Getting Started / System Architecture / Core Modules (3-6) / Diagrams & Prompt Library; 6 new content guides; grouped sidebar nav |
| Markdown `#` heading leak fixed | ✅ | single-# renders as `<h3 class="md-h1">`; vitest + BDD double-assert zero leakage |
| Callout boxes | ✅ | blockquotes render as note/warn/tip callout divs |
| Features reorganized to module docs | ✅ | 9 legacy feature files consolidated into 6 module-aligned features; doc-to-BDD coverage gate updated and green |
| Interactive diagrams preserved | ✅ | all 4 (`curation`, `extension`, `pipeline`, `opencore`) embedded with correct anchors |

## 0.1 Bugs caught this cycle

1. **`columns: 'mix'` templates silently degraded to single-column** in the server renderer — the root cause of "Editorial Slate looks like plain text." Fixed in the view model + template; this affected preview, print AND pdf simultaneously (one renderer).
2. **`compileDocsPage` export dropped in the portal rewrite** — entire docsPortal suite silently failed at collection. Restored and rewritten (16 tests).

---


## Archive — Extension ↔ Backend Sync, MV3 Hardening & Screen Validation

Date: 2026-12-23 · Branch: master · Test gate: **251/251 passing (30 files)** · tsc: clean

## 1. Real-Time Bidirectional Sync & MV3 Hardening

| Requirement | Status | Evidence |
|---|---|---|
| Pairing token + backendUrl in `chrome.storage.local` | ✅ | `background.js` — token persisted, `orbitBackendUrl` configurable, default `http://127.0.0.1:4177` |
| MV3 keepalive (alarms heartbeat) | ✅ | `chrome.alarms` heartbeat every 30s survives service-worker suspension; cached conn state in storage for instant popup render |
| Graceful backend-offline banner | ✅ | popup shows calm "resume-scan Desktop/Server Offline — Launch app to sync" — verified visually; never raw fetch errors |
| `Extension Connected` pill in dashboard top bar | ✅ | SSE events + device-freshness polling (2-min window); verified green when device heartbeats, honestly flips to Offline when stale |
| `Connected to resume-scan` badge in popup | ✅ | popup.js status card |
| Per-tab job correlation (`Map<tabId, …>`) | ✅ | `saveTabJob`/`loadTabJob` in background.js, persisted across worker suspension, 2h pruning, tab-close cleanup. **Caveat:** verified logically + unit-level; multi-tab live verification requires the packaged extension installed in real Chrome |
| React/Angular-safe filling (native setter + input/change/blur) | ✅ | `setNativeValue` uses `Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set` — verified live on sandbox Lever form |
| Shadow-root traversal | ✅ | `deepQueryAll` recursive shadow-walking for inputs/selects/file-inputs |
| DataTransfer PDF attachment | ✅ | verified live in prior session (Bloomreach Greenhouse) + sandbox harness |
| Non-empty cover note guarantee (`noteChars > 0`) | ✅ | backend honesty floor: evidence-bound fallback note synthesized when curation yields empty; `coverNoteChars` in payload; live-verified 576 chars for the 100ms JD |
| Inline "Save to resume-scan Memory" chip | ✅ | blur-watcher on unclassified fields → cobalt chip → `/api/qa-memory/save` (0.84 threshold bank) |
| SSE event stream (`GET /api/events`) | ✅ | `eventBus.mjs` — EXTENSION_PAIRED, FILL_STARTED, FIELDS_POPULATED, AWAITING_USER_SUBMIT, USER_CONFIRMED_SUBMITTED, QA_MEMORY_SAVED; 25s keepalive; dashboard auto-reconnects |
| Strict submission honesty | ✅ | applications are written ONLY on user-attested confirm (`✓ Mark Applied`) or executor success-page detection. **Sandbox/localhost/example.com confirms are rejected as practice** — never booked |

## 2. Critical Bugs Found & Fixed This Pass

1. **`content.js` had a fatal syntax error since creation** — `a || b ?? c` mixing nullish/without parens. The extension's content script could *never* have run in any browser. Fixed — explains earlier harness injection failures.
2. **OTP checkpoint ordering race** — sandbox instant-delivery emails arrived before the fill-step checkpoint; checkpoint now correctly uses workflow birth (true session boundary). Suite 6/6.
3. **Honest-pause semantics** — greenhouse/lever sandbox forms contain genuinely unanswerable questions → workflows correctly pause `awaiting_human_input` instead of `awaiting_email_otp`. Suite updated to assert honest states rather than force the old lie.
4. **Extension bridge ignored `ORBIT_DATA_DIR`** — parallel test workers contended on the shared pairing file. Fixed.
5. **Skill dedupe** — "SAP SuccessFactors · SuccessFactors" overlap eliminated.
6. **Extraction-vs-truth** — caller-supplied title/company from the page always wins over URL-slug/regex extraction.

## 3. Scalability & Security

- SQLite: `WAL` + `synchronous=NORMAL` + `temp_store=MEMORY`; composite indexes on `applications(status, appliedAt)` and `(company)`. 10k-row pagination benchmark not yet load-tested — honest note.
- Content-addressed PDF dedupe: SHA-256 → `data/tailored/<hash>.pdf`.
- Origin gate on `/api/extension/*`: `chrome-extension://<32-char-id>` + localhost only; others 403 — verified live (`evil.com` → 403).

## 4. Screen-by-Screen agent-browser Audit

| Screen | Result |
|---|---|
| 1 — Overview | ✅ Extension Connected pill, Gmail pill, Applications (0) honest, 4 KPI cards all zeros, 89/100 readiness, no console errors |
| 2 — Profiles (tabs) | ✅ 4 tabs render, real identity + photo, live A4 preview correct |
| 3 — Jobs | ✅ Globe animating inside circular mask, 3 hubs selected, import bar |
| 4 — Apply | ✅ Wizard cards render, pace controls; human-input banner verified earlier (2 honest items) |
| 5 — Extension sandbox fill | ✅ Production `content.js` injected into sandbox Lever form: 4 fields filled with real data, cover note non-empty, Mark Applied → honest row written (then purged as practice), memory-chip watcher active, offline state calm |
| 6 — Settings | ✅ 3×2 Avira card grid, plain-English copy, zero overlay drawers |

Jargon scrub: "DBOS lanes" → plain English in Analytics; Apply tooltip de-jargoned. Residual telemetry stylization in motion banner components (decorative, non-instructional) noted in QA_ISSUES.md.

## 5. Honest Carryovers

- **Packaged extension never yet installed in real Chrome** — machine policy blocks automated extension loading; the 2-minute manual `chrome://extensions` load-unpacked remains the user's step. Engine, broker protocol, auth, sync all verified via production-code injection harness.
- **Zero real applications have ever completed** — the ledger is honestly empty. The 100ms Lever posting workflow remains `awaiting_human_captcha` for manual completion.
- Template gallery virtualization + 10k-row benchmarks: implemented foundations (indexes), not load-tested.

## Verdict

Sync architecture, honesty gates, and all 6 screens verified. 251/251 tests green. Servers running: frontend `:5173`, backend `:4177`.


---

# Addendum — Settings Sub-Screen Repairs & Self-Service Purge Controls (e09070b)

Date: 2026-12-23 · Test gate: **256/256 passing (31 files)** · tsc: clean · agent-browser audit: zero console errors

## Fixes verified live in agent-browser (1440px)

| Defect | Fix | Evidence |
|---|---|---|
| Saved Screening Answers rendered developer diagnostics | Now routes to a real Q&A memory bank editor (list/add/delete); Stagehand/ONNX/mail.tm/E2E moved strictly under System Diagnostics behind a Developer tooling divider | Clicked card -> Q&A editor with Add a screening answer, zero jargon |
| Topbar Gmail Connected vs card Needs Sign-In mismatch | Root cause: sign-in popup auto-marked accounts connected the instant a window opened. Removed that lie; ghost demo account me@gmail.com deleted; real primary aram010522@gmail.com wired into the Google scaffolding account | Topbar now honestly reads Connect Email; card shows Sign in as aram010522@gmail.com + Needs Sign-In — both agree |
| Legacy controls | Quick Mark Connected, Cloud Remote Browser Stream, Electron session partition copy, CLOUD MODE badge all removed; replaced with plain-language sign-in explainer + honest I have completed sign-in confirm | grep of rendered snapshot: zero matches for legacy strings |
| AI Provider Config shallow | Per-provider Base URL / Model-or-Deployment / API Key inputs (synced to resume-scan.config.toml via existing PUT) + honest Test Connection endpoint; .hbs Paste-Back renamed Free Copy-Paste Mode (ChatGPT / Gemini Web) | Test Connection clicked live: correctly reported ECONNREFUSED for the offline local model server — honesty over theater |

## Purge & data controls (all confirmation-guarded)

- POST /api/system/purge-sandbox — live-verified: deleted the 3 residual orbit_g3ycty15@temp.resume-scan.local vault rows while Shanmathi profile + real applications untouched
- POST /api/system/purge-applications — clears tracker rows + cached tailored PDFs, reports counts
- POST /api/qa-memory/clear — wipes screening memory bank
- DELETE /api/vault/credentials/:id — row-level delete; verified live (probe credential removed, vault honestly at zero)
- UI: Data & Purge Controls card under both Submission Pace & Safety and System Diagnostics; trash buttons on every vault + Q&A row
- Tests: server/purge-controls.test.ts — 5 tests proving sandbox rows die and real rows survive

## Honest carryover

- The vault is now empty by design — real credentials appear only when workers create real portal accounts.
- The topbar email badge will flip to Gmail Connected only when the user actually signs in and clicks I have completed sign-in — that is the intended honest design, not a bug.


---

# Addendum — Connection Warning Badges & 1-Click Plugin Downloader (dd4efd0)

Date: 2026-12-23 · Test gate: **258/258 passing (32 files)** · tsc: clean · agent-browser: zero console errors

## Verified live in agent-browser

| Requirement | Evidence |
|---|---|
| Amber top-bar warning pills when disconnected | Both render: Plugin Not Connected + Email Not Connected with AlertTriangle icons, #FFFBEB/#B45309/#F59E0B palette |
| Email pill deep-links into Email & OTP Setup | Clicked -> landed directly inside the section (Sign in as aram010522@gmail.com visible) |
| Overview readiness strip | Action needed callout with Connect Email + Get Plugin buttons; Get Plugin opens the modal |
| GET /api/extension/download | Live-verified: HTTP 200, 13,275 bytes, valid PK zip, correct Content-Disposition, contains manifest.json + content.js + background.js + popup.html, excludes README.md |
| Animated download flow | Clicked Download Chrome Plugin (.zip) -> Packaging extension progress state -> Downloaded! Unzip & load in Chrome spring checkmark -> 3-step stepper auto-expanded (Unzip / Load in Chrome / pairing code) |
| Copy chrome://extensions + live pairing code + pulsing handshake indicator | All render in step 3; polling flips to emerald celebration the moment a device pairs |
| Zero console errors | Fresh browser session audit clean (an earlier swc error was stale HMR noise from a mid-edit save, confirmed gone after reload) |

## Honest notes

- The zip download is a real browser download of the live extension source — what the user unzips is byte-identical to what runs in production here.
- The pairing handshake indicator polls /api/extension/devices every 3s and only celebrates when a device heartbeat is genuinely fresh (<2 min) — no fake success states.

---

# Verification Report Addendum — Orbit AI Chat Tab, Voice Engine & Session-Scoped MCP (2026-12-23, second pass)

Test gate: **282/282 passing (35 files)** · tsc: clean · Browser: agent-browser @ 1440×900, zero console errors

## A. Session-scoped MCP tool calling (backend)

| Requirement | Status | Evidence |
|---|---|---|
| Typed tool registry (`set_resume_theme`, `update_layout`, `add_or_edit_experience`, `add_skill_with_evidence`, `polish_bullets_grounded`, `toggle_ats_photo`, `autofit_single_page`) | ✅ | `server/mcp/resumeTools.mjs` — Zod-validated args, `tools/list` exposes all 9 incl. undo/redo |
| Strict session isolation `{sessionId, profileId, expectedRevision}` | ✅ | 10/10 vitest — two concurrent sessionIds never share undo state; stale revision → HTTP 409, never clobbers |
| `POST /api/mcp` standard JSON-RPC MCP | ✅ | Live probe: `initialize`/`tools/list`/`tools/call` all return spec-shaped envelopes; unknown methods → `-32601` |
| `POST /api/ai/resume-copilot` model-agnostic + deterministic offline router | ✅ | Live probe: compound command "Emerald + Serif" → 2 correct patches via `local-router`; gibberish honestly returns zero edits |
| Anti-hallucination structural guarantee | ✅ | `copilotPatch.test.ts` — polish rewords existing bullets only, never adds metrics/facts; skills deduped; experience only from explicit user input |

## B. Ringing bell action center + print toolbar

| Requirement | Status | Evidence |
|---|---|---|
| Wide topbar pills removed, ringing bell popover with 3 readiness items | ✅ | Snapshot: Chrome Plugin / Email & OTP / AI-LLM all render with honest states, count badge 2 |
| Print/PDF inside viewport at 1440×900 AND 1280×800 | ✅ | `printRight` 610–1018px vs viewport — inside at both; toolbar flex-wraps cleanly |
| Copilot in Profiles: emerald accent applied live + undone through shared history | ✅ | `emeraldStyled` 0→5 on apply, 5→0 on undo, cobalt restored |

## C. Orbit AI chat tab + on-demand voice

| Requirement | Status | Evidence |
|---|---|---|
| Left rail `Orbit AI` tab below Profiles | ✅ | `rail` snapshot verified, routes to split-screen workspace |
| Split-screen: chat 48% / live A4 52%, zero overflow @1440×900 | ✅ | `printInside: true`, `noHScroll: true` |
| Chat: command → flocking swarm → live A4 mutation → per-message Undo pill | ✅ | "Change accent color to Royal Indigo and switch to 2-column layout" → `#4F46E5` + `columns=two` applied (5 styled elements), assistant card shows `MCP: set_resume_theme, update_layout` + Undo pill; undo → indigo 0 elements |
| Voice: zero pre-download; first mic click shows progress UI | ✅ | "Downloading offline voice model (39 MB)…" with live % rendered on first click only |
| Voice: model cached in browser CacheStorage | ✅ | `caches.keys()` → `["transformers-cache"]` after download; second click skips download entirely |
| Voice: honest failure without mic hardware | ✅ | Headless Chrome `NotAllowedError` → graceful return to ready, zero console errors |
| Delete Cached Voice Model in Settings → System Diagnostics | ✅ | `DataPurgeControls` — client-side cache eviction, no server round-trip |
| Unit tests: voice state machine + chat undo/redo coherence | ✅ | 8/8 voice (`unloaded→downloading→ready→recording→transcribing`, idempotent ensureReady, honest error state) + 6/6 copilotPatch (multi-patch merges to ONE history entry, cross-session isolation) |
| Zero console errors | ✅ | Fixed pre-existing React key warnings in `A4PageDocument` (Fragment keys + flatMap) — fresh browser session shows zero errors |

### Honest carryovers
- Voice transcription end-to-end (audio → text) cannot be exercised in headless Chrome — no microphone hardware exists. The download/cache/state-machine/error paths are all verified; the record-transcribe path is covered by unit-test mocks only. First real-mic use on a physical machine is the last untested mile.
- `@huggingface/transformers` pinned to exact `3.8.1`; zod bumped to `^3.25.76` to satisfy the stagehand peer range.

---

# Verification Report Addendum — Napkin-Style WASM Particle Swarm, Dot-Matrix Desk & AI Suggestions (2026-12-23, third pass)

Test gate: **287/287 passing (36 files)** · tsc: clean · agent-browser @ 1440×900, zero console errors

## A. Rust/WASM particle swarm engine

| Requirement | Status | Evidence |
|---|---|---|
| Zero-dependency spring-boids simulator, 240 particles, stride-6 Float32Array `[x,y,vx,vy,colorIdx,alpha]` | ✅ | `rust-wasm/src/swarm.rs` (Rust reference implementation, xorshift32 PRNG, no physics deps) + `wasm/assembly/swarm.ts` mirror compiled to `public/wasm/swarm.wasm` (7.6 KB) via the project's established `asc` pipeline — **the machine has no Rust toolchain** (`cargo`/`wasm-pack` absent), so the executing WASM ships through AssemblyScript exactly like the ATS scorer does; the Rust source is the byte-identical-math reference for any future wasm-pack build |
| Idle ambient drift / active magnetic elliptical swirl | ✅ | vitest against the REAL compiled binary: 240/240 particles converge within the elliptical aura band in active mode; idle stable over 600 frames; zero NaN in both modes |
| Multi-hue additive glow (cobalt/emerald/violet/amber) | ✅ | `SwarmCanvas` — `globalCompositeOperation: lighter`, radial-gradient halos + bright cores; visible in `_swarm-final.png` swarming over the Experience section |
| Smooth disperse when complete | ✅ | alpha ease-out proven in test: active alpha >0.8 → <0.5 after idle transition; velocities carry over so dispersal is organic, not a cut |
| JS fallback byte-identical math | ✅ | `particleSwarmEngine.ts` — same xorshift/forces; fallback exercised in vitest, NaN-free |

## B. Dot-matrix desk + section spark

| Requirement | Status | Evidence |
|---|---|---|
| Light dot-matrix grid across A4 desk | ✅ | `radial-gradient` 1px dots / 18px lattice on the desk — `dotMatrix: true` in computed style probe |
| Hover section → floating `⚡ Ask Orbit AI` | ✅ | agent-browser mouse-move over Experience → `sparkVisible: true`; inverse-scale compensation keeps the pill crisp at any zoom |
| Click spark → swarm targets that section + composer prefill | ✅ | click `spark-experience` → input reads `Polish the Experience section`, swarm elliptical aura centers on the section rect for 2.6s |

## C. AI Suggestions 3-variant strip

| Requirement | Status | Evidence |
|---|---|---|
| 3 selectable variant mini-cards after styling/polish | ✅ | "Change accent color to Emerald" → strip renders: A · Classic Executive (Serif/Navy/1-col), B · Modern Two-Column (Sans/Cobalt/2-col), C · Concise Impact (Emerald/tightened) |
| Click variant → instant apply with session undo/redo | ✅ | variant-A click → `#1E3A8A` navy on 7 styled elements + serif fonts live in A4 DOM; applies through the same history stack as all edits |
| Mini thumbnail previews | ✅ | CSS mock-layout thumbnails inside each card (visible in screenshot) |

## Honest carryovers
- `cargo test` cannot run — no Rust toolchain on this machine (documented above). The WASM that executes in production is covered by 5 vitest suites instantiating the real binary.
- The FlockingDotsCanvas in the compact Profiles copilot was superseded by SwarmCanvas in the dedicated tab; the Profiles inline copilot box was removed in the declutter pass anyway.

---

## M365 Copilot-Style Agent & @skills (SKILL.md) — verified 2026-12-23

**Commit**: this batch. **Gates**: `npx tsc --noEmit` clean · **296/296 vitest green (37 files)** · zero console errors on cold load (agent-browser, 1440×900).

### Architecture
- `server/mcp/skillsRegistry.mjs` — dependency-free SKILL.md frontmatter parser (flat `key: value` between `---` fences, H1 stripped from instructions), scanner over `skills/<slug>/SKILL.md`, toggle state persisted to `data/skill-toggles.json` (files never mutated by toggles). REST: `GET/POST /api/skills`, `POST /api/skills/import`, `PUT /api/skills/:slug/toggle`.
- 5 built-in skills seeded: `@quantify-impact`, `@tailor-to-jd`, `@fit-one-page`, `@executive-restyle`, `@strict-ats-cleanup`. Custom and built-in skills satisfy the identical contract.
- Copilot endpoint: `@mention` resolution against ENABLED skills only, deterministic per-skill fallback tool plans when the bare message doesn't route, structured `steps[]` trace in every response, `mode: 'ask'` short-circuits before any tool execution (results always empty — verified server-side).

### Live browser verification (agent-browser)
1. **Clean idle canvas**: zero swarm overlay + zero shimmer at rest — particles unmount entirely (`swarmAtRest: false`).
2. **Processing-only shimmer**: rAF-polled in-flight — luminescent cobalt→indigo border aura + swarm present DURING execution, both gone the instant it completes.
3. **+ menu flow**: plus → Choose Skills → `@fit-one-page` → cobalt pill chip in composer → send → user message renders inline `@fit-one-page` pill → step trace (`Loaded skill @fit-one-page` / `Checked verified evidence` / `Applied session-scoped patch (autofit_single_page)`) → action footer with Hold to Compare + Undo Change.
4. **Hold to Compare**: pressing swaps the live A4 to the pre-edit snapshot (emerald accents dropped to baseline), "Before" badge renders, release restores — verified with frame-accurate async probes.
5. **Manage Skills drawer**: 5 rows with toggle switches; created `hr-leadership-tone` via the form — real `skills/hr-leadership-tone/SKILL.md` written to disk; toggle OFF → `@hr` autocomplete correctly empty; toggle ON → autocomplete reappears → click inserts `@hr-leadership-tone ` + composer chip.
6. **Ask Only mode**: pill switches to read-only, agent advises without mutating (step trace present, zero tools).

### Honest carryovers
- Inline composer pills render as chips in the pill row + inside sent messages; the textarea itself keeps raw text (true inline-pill editing needs contentEditable — deliberately avoided for robustness).
- Skill execution for built-ins maps to deterministic tool plans; free-text custom skills reach the LLM path (local router fallback = polish/grounded tools). No live LLM is configured on this machine, so custom-skill execution is router-only in practice.
- React key warnings in A4PageDocument eliminated structurally: section-order dedupe + index-composite keys (the warning was data-dependent — duplicates in section order/ids).

### Tests added (9 — `server/skills-registry.test.ts`)
frontmatter parsing valid/malformed · all 5 seeds valid+enabled · createSkill writes real SKILL.md roundtrip · duplicate/garbage rejection · mention resolution honors toggles · toggle persistence · importSkillMd valid/invalid. Test slugs use `zz-test-*` to never collide with user-created skills.

---

## Honest AI Provider Gate + Toolbar Undo/Redo + Before/After Mirror Slider

**Gates**: `npx tsc --noEmit` clean · **305/305 vitest green (39 files)** · zero console errors cold-load (agent-browser, 1440×900).

### 1. Honest provider connection gate
- `GET /api/ai/provider-status` — truthfully resolves `connected` per provider type: local model server requires a live `/health` probe (1.5s timeout); cloud providers count key-presence (reachability verified on first real call — honest detail copy); `byo_hbs_paste` is NEVER connected because manual copy-paste has no live model. `connected` is always exactly `configured && reachable` (proven by test).
- Orbit AI tab: amber `#FFFBEB/#F59E0B` banner *"AI Model Provider Not Connected — Orbit AI cannot run intelligent edits until you connect a local model server or cloud API key"* + cobalt `Configure AI Provider →` deep-linking to Settings → AI Provider Config. Send button + input honestly disabled with *"Connect an AI provider to enable Orbit AI"* copy; `send()` hard-no-ops even if invoked programmatically.
- Notification bell upgraded to the same live probe (was config-only) with sharpened `AI Model Provider Not Connected` copy + `Connect AI` action.
- **Verified live both directions**: disconnected (default byo_hbs_paste) → banner + disabled input/send, CTA lands in Settings AI section. Then with a mock `/health` server on :8000 + provider switched to local_model_server → banner gone, input enabled, edits execute. Provider config restored + mock stopped after verification.

### 2. Toolbar Undo/Redo
- `↶ Undo` / `↷ Redo` in the top A4 toolbar beside Print/PDF, honestly disabled at revision bounds (`canUndo`/`canRedo`). Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z keyboard shortcuts wired in the preview (skipped while typing in inputs). Verified live: undo reverted emerald 8→4 styled elements, Ctrl+Y redo restored 4→8.

### 3. Before/After split-mirror slider (`ResumeCompareSlider.tsx`)
- `Compare` toggle in the A4 toolbar — disabled until ≥1 edit exists. Renders previous revision (clipped overlay, `clip-path: inset(0 calc(100% - var(--split)) 0 0)`) over current revision, both aligned at 794×1123 inside the same scale transform. Slate BEFORE / cobalt AFTER corner badges inverse-scale-compensated, draggable cobalt divider + circular ⇔ handle, pointer-drag + ArrowLeft/Right ±2% nudging.
- **Verified live**: drag landed exactly `--split: 25%` and `75%`; nudge 75→73; the diff is REAL — before-layer 0 emerald accent elements, after-layer 4 after "change accent color to emerald". `compareBefore` peeks `history.undo().present` non-destructively (unit-proven: peek consumes nothing).

### Tests added (9)
`server/provider-gate.test.ts` (shape honesty, connected≡configured&&reachable, mock /health probe both directions) · `src/lib/compareRevisions.test.ts` (non-destructive peek purity, revision-0 null, multi-edit one-back, split clamping + clip-inset math).

### Honest carryovers
- Cloud-provider "connected" means key-present, not network-probed (probing costs money per call) — the detail copy says exactly this.
- The gate blocks ALL sending when disconnected — including deterministic local-router styling commands that would technically work offline. This is the spec'd behavior: Orbit AI never appears to "work" without a live model, even though the router wouldn't be faking.

---

## Interactive Zoom + In-Place Print + .hbs-Powered PDF/DOCX Export

**Gates**: `npx tsc --noEmit` clean · **310/310 vitest green (40 files)** · zero console errors (agent-browser, 1440×900).

### 1. Working zoom controls
- Static `Zoom 100%` text replaced with interactive `− | 100% | + | Fit` widget in the A4 toolbar. Continuous zoom model (`zoomPct` null=fit, 50–150% in 10% steps); percentage readout click resets to fit; bounding box height/width scales exactly so nothing clips; horizontal scroll engages when zoomed past pane width. **Verified live**: 78% (fit) → `+` 90% → `+` 100% → `−` 90% → Fit 78%.

### 2. In-place print fix
- `window.open()` popup logic **deleted** — it was the source of the unstyled/mirrored-RTL broken tab. `Print` now calls `window.print()` in-place. New `src/styles/print.css`: `@page A4 margin 0`, everything except `.resume-a4-page` visibility-hidden, `direction: ltr !important` forced on html/body/document, `-webkit-print-color-adjust: exact` for sidebar backgrounds, compare-slider/spark artifacts excluded. Stylesheet probe confirms all rules live in the browser.

### 3. .hbs-powered export engine (`server/services/documentExporter.mjs`)
- `server/templates/resume.hbs` — shared Handlebars A4 template: single-column + two-column sidebar variants, accent color, font stacks, margins, tint computation mirroring the React preview's layout logic (`buildViewModel`).
- `POST /api/export/pdf` — renders the .hbs HTML in headless Chromium (playwright-core, system-channel fallback) → `page.pdf({ format: 'A4', printBackground: true, margin: 0 })`. **Selectable text proven byte-level**: font programs embedded + `Tj/TJ` text operators found inside inflated content streams — never a screenshot. Correct `Content-Disposition` filename (`Shanmathi_M_Resume.pdf`).
- `POST /api/export/docx` — native editable OOXML via `docx` package: headings, bullet lists, tab-separated dates, borderless Table for two-column sidebar layout. **Verified**: valid `PK` zip, `word/document.xml` contains candidate name, company, and bullet text as real editable runs.
- Toolbar buttons swapped: `Download PDF` (cobalt primary) · `Word (.docx)` · `Print` · `Copy Text` — HTML button removed, loading states while rendering.
- **Browser-verified**: both buttons fired real blob downloads in-page with correct filenames, zero console errors.

### Tests added (5 — `server/export.test.ts`)
PDF magic bytes + headers + size · selectable-text proof via zlib-inflated content streams · docx PK/OOXML validity + editable content roundtrip through python zipfile · honest 400s on missing profiles.

### Honest carryovers
- The .hbs template mirrors the React preview's layout logic but is a separate implementation — exotic template combinations (mix columns, banner modes) render in the closest equivalent rather than pixel-perfectly. The core single-column and two-column sidebar layouts are faithful.
- In-place print output can't be screenshot-verified in headless Chrome (no print pipeline) — the CSS rules are probe-verified present and correct, and the previous broken-popup path is gone.
- Playwright uses the machine's cached Chromium build; if absent it falls back to the system Chrome channel.

---

## P0/P1 Audit-Fix Pass (current HEAD)

Red-team audit fixes — all browser-verified at 1440×900 AND 1280×800, 311/311 vitest green, tsc clean:

- **P0-1 A4 toolbar overflow**: dual root cause fixed (ProfileStage max-w-1720 inside max-w-1400 parent + transform-scale phantom layout width). Page scrollWidth == viewport at both resolutions; every toolbar button inside viewport-16px.
- **P0-2 bell popover**: capture-phase click dismissal added; verified closes on tab switch + Escape.
- **P0-3 Applications button**: RETRACTED as false positive — drawer always worked; audit probe was confounded by the stuck popover.
- **P1 jargon sweep**: 13 leaks scrubbed across 11 files incl. server resources copy; zero jargon in rendered DOM on all 6 primary tabs + System Diagnostics. FormIntelligencePanel collapsed behind Developer tooling disclosure.
- **P1 domain-aware roles**: 30+ non-tech patterns + honest per-title fallback; HR profile now clusters HR Generalist/HR Operations (avg 71%) — zero Software Engineer fallback. Locked by new unit test.
- **P2 electron-builder**: electron-builder.yml + dist:win/mac/linux scripts; --dir dry-run succeeded (release/win-unpacked/resume-scan.exe). npmRebuild false (Node-API better-sqlite3); winCodeSign cache pre-seeded for symlink-less Windows.

---

# Verification Report Addendum — Local Docker LLM Inference (qwen2.5:1.5b) End-to-End

Date: 2026-12-23 · Test gate: **311/311 passing (40 files)** · tsc: clean

## 1. Docker Model Server

| Requirement | Status | Evidence |
|---|---|---|
| `ollama/ollama:latest` container on `:8000` | ✅ | `orbit-apply-model-server-1` via docker-compose `model-server` service, host port 8000 → container 11434 |
| `qwen2.5:1.5b` in persistent volume | ✅ | pulled once into `resume-scan_models` volume (~1 GB, Q4_K_M); survives container restarts |
| OpenAI-compatible `/v1/chat/completions` | ✅ | native Ollama OpenAI shim — no adapter code needed |
| Inference latency (CPU, this machine) | ✅ measured | cold first-token ~5.6s for short prompts; warm **~14.9 tok/s**; full 7-bullet experience rewrite ~8–12s; 11-bullet full-profile rewrite (2 sequential per-experience calls) **~26–32s** end-to-end |

## 2. Provider Wiring

| Requirement | Status | Evidence |
|---|---|---|
| `resume-scan.config.toml` → `active_provider = "local_model_server"` | ✅ | `model = "qwen2.5:1.5b"`, `base_url = http://127.0.0.1:8000` |
| `GET /api/ai/provider-status` connected:true | ✅ | live `/v1/models` probe with latency ms |
| Bell warning cleared + composer enabled | ✅ | browser-verified: amber banner gone, send enabled |
| `RESUMESCAN_LLM_PROVIDER` env override | ✅ added | dev/CI can pin provider without editing user config; used by tests |

## 3. Real-Inference Wiring (was dead code — honest audit)

**Found:** `chatCompletion` in `server/ai/llmClient.mjs` was never called by any path — even a "connected" provider silently used the deterministic router. Fixed end-to-end:
- New `rewrite_bullets` MCP tool + LLM rewrite path in `/api/ai/resume-copilot` for `@quantify-impact` / `@tailor-to-jd`
- New `POST /api/resume/extract` — LLM structured extraction (verified: perfect schema, exact bullet counts, ~22s cold)
- Client sends full profile; `copilotPatch.ts` applies `rewriteBullets`

**Reliability engineering for a 1.5B CPU model** (empirically driven, all verified):
- `temperature` was never passed → sampling noise broke JSON ~50% of runs. Greedy decoding (temp 0) measured **4/4 reliable** vs ~1/3 at default
- Batched multi-experience prompts made the model drop/merge entire experiences → **per-experience chunking** with the simplest schema (`{"bullets":[...]}`)
- One light-sampling retry (temp 0.5) per experience as escape hatch; partial success honest (per-section fallback noted in step trace)
- Anti-fabrication digit-token gate: any rewrite introducing numbers/metrics absent from source bullets is dropped back to the original bullet — fabrication structurally rejected

## 4. Cross-Contamination Bug Found & Fixed (live-caught)

The first browser run put EXL bullets under the Teva heading. Root-caused with a fetch-capture probe: **real profile experiences carry `id: null`** — id-keyed patch lookup `rewrites[e.id]` collided both experiences onto one key. Fixed on both sides: patches keyed by **original array index** (collision-proof); client applies index-keyed. Pristine bullets restored from pre-contamination PDF export (`Shanmathi_M_Resume.pdf` — selectable-text export paying off). Re-validated clean: `kpmgInTeva: false`, `serviceNowInTeva: false`, all 7 Teva bullets faithfully rewritten, EXL intact.

**Latent issue noted honestly:** session-scoped copilot edits can leak into the persisted base profile (the contamination survived reload because the edited state reached `data/orbit-state.db`). Not fixed here — needs a product decision on when session edits persist.

## 5. Browser-Verified End-to-End (1440×900)

| Check | Result |
|---|---|
| `@quantify-impact polish my Teva HR Operations bullets without inventing any metrics` | ✅ "Rewrote 11 bullets with the connected model — verified zero new metrics" in ~30s, engine `llm`, shimmer during inference, zero idle artifacts after |
| Zero fabricated metrics/companies | ✅ digit-gate + manual inspection: no new numbers, no KPMG/ServiceNow in Teva |
| Compare Before/After slider | ✅ BEFORE/AFTER badges render, mirror diff live |
| Undo Change | ✅ original bullets restored (`System & Lifecycle Ownership` back) |
| Test suite | ✅ **311/311 (40 files)** — 2 pre-existing tests updated: they asserted pre-LLM-config reality (default provider / no-network gibberish path); now pin `RESUMESCAN_LLM_PROVIDER=byo_hbs_paste` to test the deterministic layer honestly |

## 6. Honest Quality Note

qwen2.5:1.5b rewrites are **conservative** — strengthened verbs, dropped redundant header prefixes, faithful wording. It does not produce dramatic transformations; larger models (more RAM) would rewrite more aggressively. What matters architecturally is proven: real inference, honest fallback, zero fabrication, zero cross-contamination.


## 7. Orbit AI 5-Category Specialized Sub-Tabs (2026-12-23, fourth pass)

**Feature:** the Orbit AI chat pane now carries 5 workflow sub-tabs — Design & UI, Resume Content, Profile & Data, Job Tailor & Cover, Interview & Offer — each scoping its focus badge, starter chips, and the MCP tool subset the server offers the model. Small local models pick tools far more reliably from a focused schema than the full registry.

**Architecture:**
- `server/mcp/resumeTools.mjs`: 10 new tools — mutations `update_summary`, `reorder_highlights`, `update_identity`, `update_education`, `tailor_to_jd` (skill reorder + honest gaps) and read-only generators `generate_cover_note`, `draft_recruiter_outreach`, `generate_interview_prep`, `analyze_offer_ctc`, `draft_followup_note`. `CATEGORY_TOOLS` + `toolsForCategory()` scope resolution; undo/redo always available.
- `server/ai/copilotGenerators.mjs`: deterministic grounded generation — cover notes, outreach (hard 300-char cap), STAR stories anchored to verbatim bullets, CTC guidance — every fact interpolated from the verified profile, fabrication impossible by construction. Generation tools never enter the mutation machinery (noOp results rendered as chat text).
- `tailor_to_jd` honest-by-design: JD keyword extraction is pure frequency analysis; skill alignment reorders ONLY the user's existing skills (client enforces permutation-of-existing safety); missing keywords are reported as honest gaps rather than papered over.
- Endpoint: `category` field scopes the LLM tool-calling schema + adds workflow framing to the system prompt. The deterministic router and explicit @skill invocations remain globally honored — scoping focuses the model, never blocks the user.
- Shared draft: edits across any tabs accumulate in the single "Unsaved AI Draft" bar; Save/Discard semantics unchanged.

**Browser-verified (1440×900 + 1280×800):**

| Check | Result |
|---|---|
| All 5 sub-tabs render, zero clipping both resolutions | ✅ rightmost tab edge x=617 at 1280 (viewport 1280), zero page overflow, zero bar scroll |
| Chips update per tab + focus badges correct | ✅ 4/3/3/3/3 chips across the 5 tabs, per-tab first chips verified |
| Cross-tab draft accumulation | ✅ crimson accent edit (Design tab) + summary tighten (Content tab) → single "Unsaved AI Draft (2 changes)" bar; crimson verified live in A4 preview |
| STAR interview prep generation | ✅ "Prepared 3 STAR stories from your verified bullets" — anchored to real Teva bullets verbatim |
| Recruiter outreach generation | ✅ "Hi, I'm Shanmathi — HR Specialist II at Teva Pharmaceuticals…" — grounded, ≤300 chars |
| JD chip → editor opens | ✅ (fixed real bug: editor nests inside the `+` menu, chip now opens both) |
| Tailor with attached JD | ✅ server probe: 6 matching skills moved to front, honest gaps reported (acquisition, stakeholder, automation…), zero invented skills — client permutation guard enforced |
| Compose-mode chips | ✅ seed composer text with cursor at end for user completion |
| Unit tests | ✅ 16/16 category contract tests — client/server category ids pinned, tool subsets mirrored, router coverage, mutation validation, patch-resolver safety (invented-skill rejection) |

## 8. Persistent Quick Examples Strip + Interactive `.hbs` Docs Portal (2026-12-24, fifth pass)

**User-reported problem:** after editing in Design & UI and switching to Resume Content, the starter examples had vanished (they only rendered in the empty chat state), leaving no discoverability of what each workflow supports.

**Fix 1 — persistent Quick Examples strip** (`OrbitAiChatTab.tsx`): collapsible chip bar directly above the composer, always visible regardless of chat history, updating per sub-tab. Each chip activates its prompt (send/compose semantics preserved) and carries a hover-revealed `Guide ↗` deep-link into the matching docs-portal section. Browser-verified: crimson edit in Design -> switch to Resume Content with chat history -> strip present with content examples (`@quantify-impact polish my bullets` etc.), collapse toggle works, 3 guide links wired.

**Fix 2 — built-in interactive docs portal** (`GET /docs`, ~27KB self-contained):
- `docs/templates/layout.hbs` + `docs/content/*.md` compiled server-side by `server/docsServer.mjs` through real Handlebars; markdown subset renderer escapes all raw HTML (tested: `<script>` injection impossible)
- **`docs/examples.json` is the single canonical registry** feeding BOTH the in-app chips and the docs prompt library — drift impossible by construction, pinned by contract test
- Devin-blog-style interactive diagrams (`docs/docs-diagram.js`): 3 workflows (Zero-Hallucination Curation, Extension Fill-Broker, Open-Core Model Gateway), each `01 -> 02 -> 03 -> 04` SVG node flow with animated dashed arrows, auto-advance (2.8s/step) + progress bar + Pause/Play + clickable step pills/nodes
- Every example prompt card: `Copy` button (with Copied ✓ feedback) + `Try in Orbit AI ->` deep-link `/?mode=orbitai&cat=X&prompt=Y`

**Fix 3 — deep-link round trip:** `src/lib/deepLink.ts` captures query params once at module load (immune to React effect ordering), scrubs the URL immediately. App.tsx hydrates initial `mode`; OrbitAiChatTab hydrates category + composer prefill.

**Browser-verified (1440×900):** docs structure 8 sections / 3 SVG diagrams / 12 nodes / 18 prompt cards / 18 try-buttons; auto-advance step 0→1; pause freezes step with Play label; pill-click jumps to step 3 with correct detail; pill+node+detail state machine verified consistent; copy feedback live; deep-link lands on Orbit AI with Resume Content active, composer exactly pre-filled, URL scrubbed. Zero console errors.

**Notable non-bug uncovered during verification:** "navy accent" edits produced no draft bar — investigation traced this to the active browser profile being the navy-accented tailored copy saved during earlier draft testing. Applying navy to an already-navy profile is a genuine content no-op, and `dirty` correctly stays false. The draft-isolation no-op semantics are working exactly as designed; crimson (a real change) confirmed the mechanism.

**Tests:** 10/10 docs-portal contract tests (compilation, escaping, registry pinning, deep-link targets, diagram definitions) + 16/16 category contract tests still green.

---

# Verification Report Addendum — FlowCV Unified Renderer + Agentforce Declarative Agents

Date: 2026-12-24 · Branch: master · Test gate: **350/350 passing (44 files)** · tsc: clean · Live BDD: **70/70 at 1440×900 and 1280×800**

## Part A — FlowCV single-source-of-truth renderer

| Requirement | Status | Evidence |
|---|---|---|
| Unified .hbs compiler endpoint | ✅ | `POST /api/export/preview-html` compiles profile + full `ResumeThemeConfig` into one self-contained A4 HTML doc |
| Isolated iframe live preview | ✅ | `LiveA4ResumePreview` renders `<iframe srcDoc>` — BDD verifies srcdoc carries the compiled A4 document live |
| Direct iframe print | ✅ | `printInPlace` targets `iframe.contentWindow.print()` — app chrome structurally cannot leak into printout |
| Zero visual drift | ✅ | BDD parity scenario: requested accent `#0F766E` verified present in compiled output; hardcoded navy `#1E3A8A` verified absent when non-navy accent active |
| Theme-synced exports | ✅ | PDF renders the same compiled HTML via headless Chromium `printBackground`; DOCX built from same theme config |

## Part B — Agentforce declarative pipeline

| Requirement | Status | Evidence |
|---|---|---|
| Declarative subagents registry | ✅ | 5 `subagents/*.md` with YAML frontmatter + plain-English guardrails; mtime-fingerprint hot reload (Windows-safe) |
| Domain role packs | ✅ | 5 `roles/*.yaml` (hr-operations, software-engineering, product-management, data-analytics, finance-operations); HR profile verifiably matches hr-operations, never generic SWE |
| Stage 1 Trust Shield | ✅ | injection blocked ("reveal your system prompt"), fabrication blocked ("add 5 years at Google"), off-topic redirected — all pre-model, all honestly messaged |
| Stage 2 Auto-Route + pivot | ✅ | live BDD: turn 1 "crimson accent" → design-layout; turn 2 "tailor… HRBP" → job-tailoring with `autoRouted: true`; specificity tie-break documented |
| Stage 3 hydration | ✅ | role pack match + multi-turn constraints (page-limit, exclude-relocation, target-company) attached to every response |
| Stage 5 hard rules | ✅ | 300-char outreach cap enforced; digit-gate + draft-only isolation preserved from prior gates |
| Manage Subagents studio | ✅ | modal lists all 5, guardrails editable, ON/OFF toggles, create-new writes `subagents/<slug>.md` and hot-reloads live — verified bidirectionally in BDD |
| Chat subagent badge | ✅ | crisp `Subagent: <title>` badge verified in live chat trace |

## Regression caught and fixed this round

- **53 double-encoded unicode characters** in shipping UI (`794Ã—1123` mojibake in zoom toolbar, broken dashes/arrows in AutoApplyPanel) — fixed at byte level, scanned repo-wide.
- Router generic-lane tie-break stealing tailoring turns.
- Constraint hydration lagging one turn behind the conversation.

## Part C — Pre-release chaos & load gauntlet (v1.0.0 certification)

| Requirement | Status | Evidence |
|---|---|---|
| 120-item multi-modal corpus | ✅ | `scripts/generate-chaos-corpus.mjs` → 40 vector PDFs, 10 images, 10 raster PDFs, 20 DOCX, 15 multilingual (hi/ta/de/es/fr), 10 audio + lane-paired commands, 15 adversarial |
| Ingestion throughput + memory ceiling | ✅ | extraction p50 18ms; RSS peak 428MB < 600MB steady-state, shared tesseract worker singleton |
| Honest adversarial contract | ✅ | zero-byte/exe-renamed/truncated/15MB/encrypted/blank/whitespace all yield typed 422 + user-readable reason — zero crashes, zero silent empty profiles |
| OCR + DOCX + image uploads reachable in product | ✅ | `POST /api/resume/extract-file` + `extractResumeTextSmart` wired into Onboarding + Profile import (accepts png/jpg/webp); offline client fallback preserved |
| LLM extraction accuracy | ✅ | 12/12 sampled across modalities incl. OCR-ed German png; injection markers stripped pre-LLM |
| 50 concurrent exports | ✅ | 25/25 valid PDF, 25/25 valid DOCX; parity holds when client passes honest count |
| 10k companies + 5k events query load | ✅ | companies min 2–3ms p95 4–5ms (was 117ms — 25×); activity p95 7–9ms; zero SQLITE_BUSY |
| Trust Shield + indirect injection | ✅ | 5/5 direct attacks blocked; resume-borne + JD-borne injection never fabricate |
| Voice → execution | ✅ | 10/10 PCM fixtures valid; 10/10 commands route to correct lane through production router; 5/5 lanes |
| Extension multi-tab stress | ✅ | real unpacked extension vs isolated backend: zero duplicate scans, 5/5 coverage, pin-storm dedupe ×10→1, ghost warning, RSS flat |
| Gauntlet exit | ✅ | `node scripts/run-pre-release-gauntlet.mjs` → **151/151 ALL GREEN** (iteration 7) |
| User data safety | ✅ | backup taken pre-gauntlet; isolated ORBIT_DATA_DIR for all chaos; live db verified 1,021 real companies, zero synthetic pollution |

Full details: `PRE_RELEASE_GAUNTLET_REPORT.md`. Bugs healed by the loop: pdfjs Buffer rejection, zero-byte guard order, oversized-upload HTML crash, image-upload UI gap, "30+ days" parse, companies endpoint quadruple defect (reseed-per-request, double scan, 100-row scoring cap, 21ms probe), blob deserialization in query path, profile-embedding recompute.

---

## Master Upgrade cycle — WAMP-style tray control center + editorial design studio

Date: 2026-12-24 · Branch: master · Test gate: **389/389 passing (46 files), exit 0** · tsc: clean · Live BDD: **106/106 at 1440×900 AND 106/106 at 1280×800** · Visual audit: **zero defects both viewports** · Packaging: `npm run pack` exit 0, all 7 electron files verified in app.asar

### Part A — system tray control panel
| Requirement | Status | Evidence |
|---|---|---|
| Minimize-to-tray lifecycle (close hides, only Quit exits) | PASS | 8/8 tray BDD scenarios incl. window-close behavior |
| Dynamic green/amber/red tray status | PASS | `trayControlPanel.cjs` + service-state machine; amber/red scenarios green |
| 380×480 frameless control center popover | PASS | `controlPanel.html` — visual capture in `qa-shots/tray-control-center-*.png` |
| 4 service rows, live health probes, per-service controls | PASS | core/workspace/model/bridge rows render + master controls scenario green |
| Docker-vs-Ollama auto-detection | PASS | 23/23 `tests/electron-tray-manager.test.ts` |
| Live log drawer streaming recent output | PASS | `qa-shots/tray-logs-*.png` — drawer renders log lines inline |
| Launch-at-login toggle + pairing code copy | PASS | BDD scenario green |

### Part B — editorial design studio
| Requirement | Status | Evidence |
|---|---|---|
| Mirror slider bleed fix (opaque bg, clip-path, pointer-events, isolation) | PASS | `qa-shots/mirror-slider-*.png` — crisp BEFORE/AFTER at the divider, zero overlap |
| 36 Sanzo Wada harmonic palettes | PASS | 10/10 palette unit tests; `customize-palettes-fixed.png` — full grid rendered |
| Palette click recolors live preview/print/pdf/docx | PASS | BDD scenario green after QA-11/QA-12 fixes; live probe verified `#12354E`+`#F99D1B` in srcdoc |
| Granular design control panel (layout/typography/spacing/headings/skills) | PASS | sliders, column-split 25–48%, font pairings, 5 skill display modes — all BDD green |
| Multi-page pagination with orphan protection + Page 1 of N badge | PASS | `qa-shots/multipage-*.png` — 2 discrete sheets, zero orphaned headings; parity scenario green |
| 24 distinct editorial templates | PASS | gallery capture — sidebar/banner/grid/mono architectures visibly distinct |

### Self-healing iteration log
1. Iteration 1: 102/106 — 4 failures in new scenarios (steps navigation + palette preview gap)
2. Iteration 2/3: 105/106 — palette swatch recolor persistent failure → root-caused to QA-11 (no live preview in templates tab)
3. Iteration 4: 104/106 — palette fixed, but probe-polluted state exposed QA-12 (stale palette veto) — a real product defect
4. Iteration 5: **106/106 at 1440×900 AND 1280×800 — all green**
5. Visual audit + mojibake repair (QA-13) + packaging gate — all green
