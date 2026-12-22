# QA_ISSUES ‚Äî Self-Healing Loop Tracker

## Iteration 1

### QA-01 (P1, functional) ‚Äî Missing "Needs Human Input" amber card in UI
- **Evidence:** `agent-browser` eval on Autopilot view ‚Üí `humanInputCard: false`
- **Root cause:** Track B built `GET /api/workflows/awaiting-input` + `POST /api/workflows/:id/human-input` + statuses `awaiting_human_input`/`awaiting_recovery`/`deferred_daily_cap`, but no UI consumes them.
- **Mission requirement:** Track B item 2 ‚Äî "pause DBOS and surface an amber 'Needs Human Input' card in the UI; save the user's answer back to the Knowledge Graph"
- **Fix owner:** orchestrator (direct fix ‚Äî small focused wiring in Autopilot view)
- **Status:** IN PROGRESS

### QA-02 (P3, visual) ‚Äî A4 desk backdrop still warm linen `#EAE6DF`
- **Evidence:** qa2-resume.png ‚Äî right pane uses warm beige while the app is now cool-slate
- **Severity:** minor aesthetic divergence from cool utility palette; document-desk area
- **Fix:** shift desk to cool gray (`#E9EDF1` family)
- **Status:** QUEUED

## Iteration 1 test matrix

| Test | Result |
|---|---|
| Static gate (tsc 0 errors, 80/80 vitest) | ‚úÖ PASS |
| T1 Status home vs avira-1 | ‚úÖ PASS (medallions, badges, CTA, rail) |
| T2 Resume Studio (actions menu, A4, breadcrumb) | ‚úÖ PASS |
| T3 Autopilot grid vs avira-2/3 | ‚ö†Ô∏è grid PASS / human-input card FAIL (QA-01) |
| T4 AI Lab drawer | ‚úÖ PASS (E2E suite run: pending below) |
| T5 Back ‚Üí Status navigation | ‚úÖ PASS |

## Iteration 2

### QA-03 (P0, crash) ‚Äî human-input resume killed the API server
- **Evidence:** live server log ‚Äî `TypeError: Cannot read properties of undefined (reading 'fullName')` at `stagehandRunner.mjs` deterministic planning during `POST /api/workflows/:id/human-input`; uncaught rejection exited Node.
- **Root cause:** legacy/corrupted durable workflow rows could be missing `profileSnapshot`/`accountSnapshot`; resume passed `undefined` into Stagehand planning, and workflow routes had no defensive error boundary.
- **Fix owner:** Subagent-DBOS
- **Fix shipped:**
  - `server/workflows/dbosEngine.mjs` trims/persists profile, account, `emailOtpGuard`, and form-analysis snapshots before the first checkpoint; malformed rows are normalized on resume with a durable `workflow_context_repaired` checkpoint.
  - `server/automation/stagehandRunner.mjs` + `server/workflows/recovery.mjs` now use null-safe profile/account/job/workflow fallbacks.
  - All `/api/workflows*` routes in `server/index.mjs` are wrapped in structured JSON error handling.
  - Windows workflow-journal atomic writes retry rename with backoff, use copy+unlink fallback, and clean stale `dbos-workflows.json.*.tmp` debris on boot.
- **Regression coverage:** `server/workflows-hardening.test.ts` now includes snapshot journal round-trip, legacy missing-snapshot API resume, and atomic-write temp-debris tests.
- **Verification:** `npm test -- --run` 83/83 PASS; `npx tsc --noEmit` 0 errors; live repro on port 4177 with `wf-qa03-live-repro` missing snapshots returned HTTP 200 `{ok:true}`, completed with `workflow_context_repaired`, and `/api/health` remained 200. Temp debris count: 0.
- **Status:** FIXED ‚úÖ

## QA-05 (P1 visual, FIXED) ó Chrome divergence: white top bar broke the unified gray shell
**Evidence:** cmp-status.png vs .design-ref/avira-1.png ó reference top bar is the same cool gray as the left rail, forming one continuous chrome shell around the white content canvas. Ours rendered a white bordered top bar, making the app feel web-like rather than utility-grade.
**Fix:** `src/App.tsx` header switched to `bg-[#E5E8EC]`, border removed. Verified in cmp-status2.png ó chrome now continuous exactly as in all three references.

## QA-06 (P1 visual, FIXED) ó Feature tiles 2-column and dense vs reference 3-column airy grid
**Evidence:** cmp-autopilot.png vs .design-ref/avira-2.png ó reference uses a 3-column grid of tall flat tiles with generous vertical padding; ours was 2 columns with tighter padding, feeling dense.
**Fix:** `WorkflowCommandHub.tsx` grid now `lg:grid-cols-3` with `py-9` tiles and `gap-6`. Verified in cmp-auto2.png ó matches reference proportions.

## Feature Add-on: Empty-Profile Gate & Guided Onboarding Wizard ó Test 6 PASS
**Test 6 [Zero-Profile Onboarding & Goal Flow] ó verified end-to-end via agent-browser:**
1. Seeded blank-profile state via PUT /api/state ? reload ? `"Add a profile to continue"` gate rendered on Status; rail `Market` + `Autopilot` locked (dimmed, `data-locked`, click guard + toast, keys 3/4 suppressed). PASS
2. `Let's Build Your Profile` ? wizard opened with dotted SVG progress ring at `0%`, dropzone, "Or start from scratch" link. PASS
3. Uploaded fixture `.txt` resume ? extraction populated form + knowledge-graph-backed slots; ring jumped `0% ? 80%`, right column rendered live 794◊1123 A4 preview with emerald `Extracted fields 8/10 matched` badge. PASS
4. Amber-highlighted missing field (Location) edited manually ? ring incremented `80% ? 90%` live; preview DOM contained `Ada Lovelace` + `New York, NY`. PASS
5. `Next ?` (enabled only when required fields complete) ? profile saved ? 3 goal cards rendered (`build-resume`, `tailor-jd`, `apply-jobs`) in Avira 3-column flat-tile style. PASS
6. Clicked `apply-jobs` card ? routed to Market view identical to rail item #3 destination; rail active state matched; locks released after valid profile. PASS
7. Fresh-load console audit: **0 errors** (an earlier `<App>` error trace was confirmed as a stale HMR hot-update artifact from mid-edit reloads, absent on clean browser session). PASS
8. Original user state restored from backup after QA (HTTP 200).

**Unit coverage added:** `src/lib/onboarding.test.ts` ó 6 tests (gate logic, slot completion 0?100%, 3-skill minimum, required-missing rules). Suite now 89/89 passing.

## QA-09 ó vault assertion false negative (fixed)
The sandbox vault round-trip assertion rejected generated passwords containing '@', but generateAtsPassword's ATS-compliant symbol set legitimately includes '@'. Passwords are random ó the failure was flaky by design. Fixed assertion to verify password !== username instead. Caught by vitest run-suite in loop iteration 1.


## QA-11 ó .hbs-imported jobs invisible without scan (fixed)
The entire market workspace was gated behind scan insights, so valid .hbs imports produced zero visible feedback. Extracted deriveInsights() shared by scan and import paths; imports now unlock the workspace with real computed stats.

## QA-12 ó .hbs engine hidden until first scan (fixed)
The engine toggle only rendered inside the jobs.length > 0 cluster header. Promoted to always-visible in the Market view per spec (Market > Custom .hbs Engine).

## QA-13 ó two-word rail labels clipped (fixed)
'Resume Gallery'/'Market & .hbs' overflowed the 88px rail. Constrained to max-w-[84px] text-[10px]; measured all label right edges at 86px, inside the rail.

