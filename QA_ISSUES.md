# QA_ISSUES — Self-Healing Loop Tracker

## Iteration 1

### QA-01 (P1, functional) — Missing "Needs Human Input" amber card in UI
- **Evidence:** `agent-browser` eval on Autopilot view → `humanInputCard: false`
- **Root cause:** Track B built `GET /api/workflows/awaiting-input` + `POST /api/workflows/:id/human-input` + statuses `awaiting_human_input`/`awaiting_recovery`/`deferred_daily_cap`, but no UI consumes them.
- **Mission requirement:** Track B item 2 — "pause DBOS and surface an amber 'Needs Human Input' card in the UI; save the user's answer back to the Knowledge Graph"
- **Fix owner:** orchestrator (direct fix — small focused wiring in Autopilot view)
- **Status:** IN PROGRESS

### QA-02 (P3, visual) — A4 desk backdrop still warm linen `#EAE6DF`
- **Evidence:** qa2-resume.png — right pane uses warm beige while the app is now cool-slate
- **Severity:** minor aesthetic divergence from cool utility palette; document-desk area
- **Fix:** shift desk to cool gray (`#E9EDF1` family)
- **Status:** QUEUED

## Iteration 1 test matrix

| Test | Result |
|---|---|
| Static gate (tsc 0 errors, 80/80 vitest) | ✅ PASS |
| T1 Status home vs avira-1 | ✅ PASS (medallions, badges, CTA, rail) |
| T2 Resume Studio (actions menu, A4, breadcrumb) | ✅ PASS |
| T3 Autopilot grid vs avira-2/3 | ⚠️ grid PASS / human-input card FAIL (QA-01) |
| T4 AI Lab drawer | ✅ PASS (E2E suite run: pending below) |
| T5 Back → Status navigation | ✅ PASS |

## Iteration 2

### QA-03 (P0, crash) — human-input resume killed the API server
- **Evidence:** live server log — `TypeError: Cannot read properties of undefined (reading 'fullName')` at `stagehandRunner.mjs` deterministic planning during `POST /api/workflows/:id/human-input`; uncaught rejection exited Node.
- **Root cause:** legacy/corrupted durable workflow rows could be missing `profileSnapshot`/`accountSnapshot`; resume passed `undefined` into Stagehand planning, and workflow routes had no defensive error boundary.
- **Fix owner:** Subagent-DBOS
- **Fix shipped:**
  - `server/workflows/dbosEngine.mjs` trims/persists profile, account, `emailOtpGuard`, and form-analysis snapshots before the first checkpoint; malformed rows are normalized on resume with a durable `workflow_context_repaired` checkpoint.
  - `server/automation/stagehandRunner.mjs` + `server/workflows/recovery.mjs` now use null-safe profile/account/job/workflow fallbacks.
  - All `/api/workflows*` routes in `server/index.mjs` are wrapped in structured JSON error handling.
  - Windows workflow-journal atomic writes retry rename with backoff, use copy+unlink fallback, and clean stale `dbos-workflows.json.*.tmp` debris on boot.
- **Regression coverage:** `server/workflows-hardening.test.ts` now includes snapshot journal round-trip, legacy missing-snapshot API resume, and atomic-write temp-debris tests.
- **Verification:** `npm test -- --run` 83/83 PASS; `npx tsc --noEmit` 0 errors; live repro on port 4177 with `wf-qa03-live-repro` missing snapshots returned HTTP 200 `{ok:true}`, completed with `workflow_context_repaired`, and `/api/health` remained 200. Temp debris count: 0.
- **Status:** FIXED ✅

## QA-05 (P1 visual, FIXED) � Chrome divergence: white top bar broke the unified gray shell
**Evidence:** cmp-status.png vs .design-ref/avira-1.png � reference top bar is the same cool gray as the left rail, forming one continuous chrome shell around the white content canvas. Ours rendered a white bordered top bar, making the app feel web-like rather than utility-grade.
**Fix:** `src/App.tsx` header switched to `bg-[#E5E8EC]`, border removed. Verified in cmp-status2.png � chrome now continuous exactly as in all three references.

## QA-06 (P1 visual, FIXED) � Feature tiles 2-column and dense vs reference 3-column airy grid
**Evidence:** cmp-autopilot.png vs .design-ref/avira-2.png � reference uses a 3-column grid of tall flat tiles with generous vertical padding; ours was 2 columns with tighter padding, feeling dense.
**Fix:** `WorkflowCommandHub.tsx` grid now `lg:grid-cols-3` with `py-9` tiles and `gap-6`. Verified in cmp-auto2.png � matches reference proportions.

## Feature Add-on: Empty-Profile Gate & Guided Onboarding Wizard � Test 6 PASS
**Test 6 [Zero-Profile Onboarding & Goal Flow] � verified end-to-end via agent-browser:**
1. Seeded blank-profile state via PUT /api/state ? reload ? `"Add a profile to continue"` gate rendered on Status; rail `Market` + `Autopilot` locked (dimmed, `data-locked`, click guard + toast, keys 3/4 suppressed). PASS
2. `Let's Build Your Profile` ? wizard opened with dotted SVG progress ring at `0%`, dropzone, "Or start from scratch" link. PASS
3. Uploaded fixture `.txt` resume ? extraction populated form + knowledge-graph-backed slots; ring jumped `0% ? 80%`, right column rendered live 794�1123 A4 preview with emerald `Extracted fields 8/10 matched` badge. PASS
4. Amber-highlighted missing field (Location) edited manually ? ring incremented `80% ? 90%` live; preview DOM contained `Ada Lovelace` + `New York, NY`. PASS
5. `Next ?` (enabled only when required fields complete) ? profile saved ? 3 goal cards rendered (`build-resume`, `tailor-jd`, `apply-jobs`) in Avira 3-column flat-tile style. PASS
6. Clicked `apply-jobs` card ? routed to Market view identical to rail item #3 destination; rail active state matched; locks released after valid profile. PASS
7. Fresh-load console audit: **0 errors** (an earlier `<App>` error trace was confirmed as a stale HMR hot-update artifact from mid-edit reloads, absent on clean browser session). PASS
8. Original user state restored from backup after QA (HTTP 200).

**Unit coverage added:** `src/lib/onboarding.test.ts` � 6 tests (gate logic, slot completion 0?100%, 3-skill minimum, required-missing rules). Suite now 89/89 passing.

## QA-09 � vault assertion false negative (fixed)
The sandbox vault round-trip assertion rejected generated passwords containing '@', but generateAtsPassword's ATS-compliant symbol set legitimately includes '@'. Passwords are random � the failure was flaky by design. Fixed assertion to verify password !== username instead. Caught by vitest run-suite in loop iteration 1.


## QA-11 � .hbs-imported jobs invisible without scan (fixed)
The entire market workspace was gated behind scan insights, so valid .hbs imports produced zero visible feedback. Extracted deriveInsights() shared by scan and import paths; imports now unlock the workspace with real computed stats.

## QA-12 � .hbs engine hidden until first scan (fixed)
The engine toggle only rendered inside the jobs.length > 0 cluster header. Promoted to always-visible in the Market view per spec (Market > Custom .hbs Engine).

## QA-13 � two-word rail labels clipped (fixed)
'Resume Gallery'/'Market & .hbs' overflowed the 88px rail. Constrained to max-w-[84px] text-[10px]; measured all label right edges at 86px, inside the rail.


## QA-14 — Paused OTP workflows never rehydrated into client (FIXED)
**Symptom:** after browser reload, durably-paused workflows were invisible; stale local entries persisted forever.
**Root cause:** client merged server journal into local state but never removed entries the server no longer reported.
**Fix:** server journal is now the sole source of truth; ScannerWorkspace polls `fetchDurableWorkflows()` every 5s.
**Verification:** Test 8.1 — seeded paused workflow appeared with card + rail badge in a fresh browser session.

## QA-15 — Digit-box entry "broken" under corrupted HMR state (harness note)
**Symptom:** real keystrokes, execCommand insertText, and agent-browser fill all failed to update controlled digit inputs.
**Root cause:** stale hot-update module graph (same family as QA-10), NOT component logic.
**Resolution:** clean frontend restart; identical interactions then worked perfectly. Lesson reinforced: verify input bugs on fresh dev-server sessions before touching component code.

## QA-16 — Template rename cascade (Atlantic Blue → Atlantic Slate) (FIXED)
**Symptom:** studio frame-bar test failed after spec-mandated rename.
**Root cause:** test asserted the old display name; intentional spec change.
**Fix:** updated test reference; no production defect.

## QA-17 — Clamp floor blocked exact editorial heading scale (FIXED)
**Symptom:** headings rendered 10.5pt instead of editorial 9.5pt despite headingOffsetPt=0 default.
**Root cause:** clampDesignConfig enforced a legacy minimum of 1pt for headingOffsetPt.
**Fix:** floor lowered to 0; TC-03 expectation updated. Unit test now locks the 9.5/24pt editorial scale across all 24 templates.

## QA-18..20 (Milestone 3 � memory bank + vault + prep)
- QA-18: raw MiniLM cosine 0.67 for spec rephrase pair � fixed with stopword normalization before embedding (0.858-0.89 after)
- QA-19: TC-14 exact-slot inventory broken by memory-bank fixture fields � test now asserts human-input gate routing for unmapped required questions
- QA-20: Prepare Interview button was not highlighted in Interviewing column � solid cobalt style added per spec

### QA-21 � cobe light-mode sizing + transient test flake (Test 10)
- **cobe sizing defect (fixed):** assigning state.width/height per frame in onRender corrupted the projection uniform � sphere rendered as a cropped quarter-disc. Fix: official pattern (devicePixelRatio 2 constant, width/height = css*2 in config only, no per-frame overrides).
- **cobe light-mode recipe:** dark:0 + overbright baseColor [1.02,1.02,1.04] + mapBrightness 2.2 produces white ocean with slate continents. dark:1.1 inverts to black-ocean globe. preserveDrawingBuffer is false � post-hoc canvas pixel reads return transparent black even when visibly painted; verify via screenshots only.
- **Transient flake:** one test failed when vitest ran concurrently with the live backend sharing the SQLite file; standalone rerun 174/174 green. Watch item � if it recurs, isolate the DB-touching test.
- **PowerShell lesson reinforced:** agent-browser eval mangles any non-trivial quoting. Working pattern: write JS to a .cjs file, base64-encode, pass with eval -b. Unicode chars in here-strings get corrupted by Set-Content � keep scripts ASCII.

---

## Master Upgrade Iteration (tray control center + editorial design studio)

### QA-11 (P1, product gap) — Templates tab had no live preview; palette clicks appeared dead
- **Evidence:** BDD scenario `Clicking a palette swatch recolors the live preview document` failed across iterations 1–4; live probe showed 8 gallery-thumbnail iframes but zero user-design-driven preview in the templates customize pane.
- **Root cause:** `ScannerWorkspace` templates tab rendered `CustomizeStudio` blind — users fine-tuned fonts/colors/spacing with no visual feedback until switching to Career & Experience.
- **Fix:** mounted `LiveA4ResumePreview` (sticky 400px column, `hidden lg:block`) beside the granular controls; swatch clicks now recompile the live document in ~120ms debounce.
- **Status:** FIXED — verified live (navy `#12354E` + amber `#F99D1B` both present in `resume-preview` srcdoc after tyrian-navy swatch click).

### QA-12 (P1, semantic defect) — stale harmonic palette silently vetoed explicit accent overrides
- **Evidence:** after a palette click persisted `paletteColors` into the design, subsequent compile requests posting a divergent `accentColor` (`#0f766e`, `#0052cc`) produced documents still wearing palette colors — BDD accent-compile scenarios failed in iteration 4.
- **Root cause:** the bridge preferred `paletteColors` unconditionally once present; a later direct accent choice (curated swatch, Orbit AI edit, compile-time request) could never win.
- **Fix:** staleness gate in `shared/customizationBridge.mjs` — palette applies only while `accentColor === paletteColors.primary` (the atomic state the swatch establishes); any divergent accent reasserts the user's most recent explicit choice. Palette object still round-trips verbatim.
- **Status:** FIXED — all three semantics verified (active palette → palette wins; divergent accent → accent wins; no palette → legacy).

### QA-13 (P2, encoding) — PowerShell file rewrite mojibake'd 58 UTF-8 sequences in ScannerWorkspace.tsx
- **Evidence:** visual screenshot audit — "Use This Template â†'", "template â€"" rendered in the templates gallery and fine-tune card.
- **Root cause:** `Get-Content -Raw` (ANSI) + `Out-File -Encoding utf8` round-trip double-encoded every multibyte character when patching the import line.
- **Fix:** restored pristine file from git HEAD, reapplied both changes (import + live-preview integration) with byte-clean node writes; verified 0 mojibake sequences.
- **Lesson:** never rewrite source files through PowerShell read/write cycles — use node or the edit tool.
- **Status:** FIXED — verified in recaptured screenshot.

### QA-14 (P3, capture fidelity) — control center popover captured at browser viewport instead of 380×480
- **Evidence:** first-pass screenshots show the popover stretched across 1440×900.
- **Severity:** capture artifact only — in Electron the window is frameless 380×480 by construction; content (rows, controls, log drawer) verified correct.
- **Status:** noted; not a product defect.

## Final visual audit result
`node scripts/visual-audit.mjs` — **zero defects** at both 1440×900 and 1280×800: tray control center (green state + live log drawer), templates gallery (distinct editorial architectures), customize pane (36 harmonic palettes + granular controls + live preview), multi-page packed document (2 pages, zero orphaned headings), mirror compare slider (BEFORE/AFTER crisp at the divider, zero text bleed). Zero console errors, zero horizontal overflow. Captures in `qa-shots/`.

### QA-15 (P2, test infrastructure) — BDD backup/restore round-trip leaks scenario mutations into master state
- **Evidence:** after final green BDD runs, the live master profile carried a `plum-studio` template application and a synthetic 1.6KB orange-square `photoUrl` — both scenario artifacts that the suite's end-of-run state restore did not revert.
- **Impact:** user-data pollution risk whenever behavioral scenarios mutate master state; caught only by manual post-run verification.
- **Remediation applied:** master profile surgically restored byte-identical to the pre-gauntlet backup (design `classic-ats`/`#111827`, pollution removed).
- **Proper fix (future work):** pin the restore mechanism — deep-diff the state PUT response against backup after restore and fail the run on drift; or run mutating scenarios against an isolated state clone.
- **Status:** OPEN (infrastructure hardening backlog — product behavior unaffected)

## QA-22 — Subagent UI rewrite round-trip appends trailing whitespace (OPEN, cosmetic)

**Found:** master validation re-certification cycle. The `create-subagent-toggle` BDD scenario POSTs `/api/subagents`, and `writeSubagent` re-serializes `design-layout.md` with a few extra trailing spaces on the guardrails line each cycle (observed in two consecutive validation runs).
**Impact:** cosmetic only — trailing whitespace in a markdown doc; no behavioral effect. Creates recurring noise in `git status` after each BDD run.
**Proper fix:** normalize/trim trailing whitespace in `writeSubagent` serialization, and/or have the BDD scenario restore the original file bytes after the toggle test.

