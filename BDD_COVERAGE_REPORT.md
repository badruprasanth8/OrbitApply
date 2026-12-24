# BDD Coverage Report — Living Documentation Verification

**Result: 50/50 scenarios passed at 1440×900 · 50/50 at 1280×800 · 100% doc-to-BDD coverage · zero console errors**

OrbitApply's `/docs` portal is now the authoritative, executable specification of the product: every documented behavior maps to at least one Gherkin scenario, every scenario runs against the live app (real Chromium, real backend, real Docker qwen inference), and the loop iterated until docs and reality agreed exactly.

## How the machine works

```
docs/content/NN-*.md          the human specification (8 product pillars)
        │  Spec: reference
features/NN_*.feature         the executable specification (50 scenarios)
        │  parsed by
tests/bdd/gherkin.mjs         minimal honest Gherkin parser (no cucumber dep)
        │  executed through
tests/bdd/steps.mjs           step registry — browser truth + API truth
        │  two surfaces
scripts/run-bdd-e2e.mjs       live runner (state backup → mutate → restore)
tests/bdd/bddRunner.test.ts   vitest contract gates (parse, orphan, coverage)
```

**Coverage enforcement is mechanical, not aspirational:** `bddRunner.test.ts` fails the unit suite if (a) any Gherkin step lacks a step definition, (b) any pillar doc is not the `Spec:` of exactly one feature file, or (c) any documented `##` section has no scenario exercising it. Undocumented features and untested doc claims are both build-breaking.

## Pillar → scenario map

| Docs pillar | Feature file | Scenarios | Result |
|---|---|---|---|
| 01 Onboarding & Profiles | `01_onboarding.feature` | 6 | all pass |
| 02 Resume Studio & Exports | `02_resume_studio.feature` | 6 | all pass |
| 03 Orbit AI & Skills | `03_orbit_ai.feature` | 9 | all pass |
| 04 Jobs Globe & Directory | `04_jobs_globe.feature` | 6 | all pass |
| 05 Chrome Extension Broker | `05_extension.feature` | 7 | all pass |
| 06 Workflows, OTP & Vault | `06_workflows_otp_vault.feature` | 6 | all pass |
| 07 Activity, Interview & Offer | `07_interview_offer.feature` | 5 | all pass |
| 08 Overview & Settings | `08_settings.feature` | 5 | all pass |

Verification surfaces used honestly per claim: real browser DOM at both viewports, real HTTP API contracts, real zip byte-structure parsing (central-directory inflater, not byte-scanning), real crypto roundtrips, and source-level contract proofs where the behavior is compile-time (shimmer wiring, undo/redo, memory threshold).

## Real product bugs the loop caught and fixed

Documentation-driven BDD justified itself within the first iterations — four genuine defects, not test noise:

1. **Destructive purges required no server-side confirmation.** `POST /api/system/purge-applications` and `purge-sandbox` executed fully on a bare `{}` body — the `window.confirm` was client-side only and trivially bypassed. Both endpoints now require `{ confirm: 'PURGE' }` (409 otherwise), and the UI sends the token after its confirm dialog. *The BDD probe actually purged the application ledger in iteration 1 — caught precisely because the runner backups exist.*

2. **Explicit saves could be lost inside the autosave debounce.** `Save to Active Profile` committed through the 1.2s debounced autosave chain — a reload or tab close inside that window silently discarded a *confirmed* save. `setActiveProfileData` now supports `{ flush: true }` and both save paths (`Save to Active Profile`, `Save as Tailored Copy`) persist synchronously past the debounce. Reproduced deterministically by the suite sequence before fixing.

3. **Extension manifest shipped with a UTF-8 BOM.** `extension/manifest.json` began `EF BB BF`, breaking strict JSON tooling. Stripped.

4. **`/api/apply/config` didn't expose the review posture.** The engine structurally never books an application without submit evidence (`awaiting_human_review`) — now machine-visible as `reviewBeforeSending: true`.

## Documentation corrections (docs were overclaiming)

The loop equally corrected the *specification* where it described aspirations rather than the machine:

- **Pillar 04**: "Quick Region List" → the real affordance (clickable city chips rotating the globe). "Ghost-job & <75% warnings" → what actually exists (semantic affinity scoring with honest fit badges). "420px executive dossier with culture notes" → the real row content (industry, size, ATS portal family, careers links, affinity).
- **Pillar 01**: "commits the draft into the master profile" → correct active-profile semantics — Save commits to the *active* profile tab, which is the only honest description when tailored copies exist.
- **Pace presets**: documented as config; actually a UI surface (`Gentle · 1 / Balanced · 2 / Fast · 4` concurrency in the apply workspace) — tested where it lives.

## Test-engineering truths worth knowing

- **Per-scenario accent normalization**: feature 01 legitimately *saves* crimson; without re-normalizing, feature 03's crimson prompt degrades into a genuine no-op (correct product behavior, false-negative test). The runner resets the active accent before every scenario.
- **A4 measurement must use logical dimensions**: zoom scaling is visual-only, so the assertion targets the inline-`794px` page element's layout dimensions — immune to fit-scaling at narrow viewports.
- **Zip content assertions require real inflation**: compressed entries are invisible to byte-scanning; `tests/bdd/steps.mjs` implements a central-directory parser with zlib inflation.
- **State backup/restore wraps the whole suite**: scenarios mutate freely (purge probes, saves) and the master state returns byte-identical afterwards.

## Reproduce

```powershell
# unit contract gates (no services needed)
npx vitest run tests/bdd/bddRunner.test.ts

# full live suite — needs backend :4177 + frontend :5173 (+ Docker qwen :8000)
node scripts/run-bdd-e2e.mjs                    # 1440x900
node scripts/run-bdd-e2e.mjs --viewport=1280x800
```
