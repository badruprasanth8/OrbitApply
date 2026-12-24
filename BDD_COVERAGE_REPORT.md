# BDD Coverage Report — Living Documentation Verification

**Result: 70/70 scenarios passed at 1440×900 · 70/70 at 1280×800 · 100% doc-to-BDD coverage · zero console errors**

OrbitApply's `/docs` portal is now the authoritative, executable specification of the product: every documented behavior maps to at least one Gherkin scenario, every scenario runs against the live app (real Chromium, real backend, real Docker qwen inference), and the loop iterated until docs and reality agreed exactly.

## How the machine works

```
docs/content/NN-*.md          the human specification (9 product pillars)
        │  Spec: reference
features/NN_*.feature         the executable specification (70 scenarios)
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
| 02 Resume Studio & Exports | `02_resume_studio.feature` | 9 | all pass |
| 03 Orbit AI & Skills | `03_orbit_ai.feature` | 10 | all pass |
| 04 Jobs Globe & Directory | `04_jobs_globe.feature` | 6 | all pass |
| 05 Chrome Extension Broker | `05_extension.feature` | 7 | all pass |
| 06 Workflows, OTP & Vault | `06_workflows_otp_vault.feature` | 6 | all pass |
| 07 Activity, Interview & Offer | `07_interview_offer.feature` | 5 | all pass |
| 08 Overview & Settings | `08_settings.feature` | 5 | all pass |
| 09 Agentforce Subagents & Guardrails | `09_agentforce.feature` | 16 | all pass |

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

---

## Addendum — FlowCV Renderer + Agentforce upgrade (70 scenarios, 9 pillars)

**Loop outcome: 70/70 at 1440×900, 70/70 at 1280×800, 350/350 unit tests, tsc clean — converged in 2 iterations.**

### What the loop caught this round

1. **Double-encoded mojibake in shipping UI (real product bug).** The component rewrite transport corrupted 37 unicode characters in `LiveA4ResumePreview.tsx` and 16 in `AutoApplyPanel.tsx` — users saw `794Ã—1123` in the zoom toolbar instead of `794×1123`, plus broken em-dashes, arrows, bullets and minus signs across both surfaces. Caught by the `794×1123` telemetry assertion; fixed at the byte level and scanned repo-wide.
2. **Router tie-break gap (real routing bug).** "Tailor my summary for an HRBP role" scored equal hits for `resume-content` (summary) and `job-tailoring` (tailor) — and the generic lane won by insertion order. Fixed with a documented specificity ordering: domain lanes beat the generic content lane on ties.
3. **Constraint hydration scope (real pipeline bug).** Multi-turn constraints ("keep under 1 page") were extracted only from conversation *history* — a constraint stated in the current turn applied one turn late. The hydrator now treats the current message as part of the conversation, because it is.
4. **Print-path test over-literalism (test bug).** The assertion demanded `contentWindow.print()` syntactically; the shipping code assigns the window to an alias first (`const win = iframe.contentWindow; win.print()`). Semantics identical, syntax different — assertion widened honestly.

### New verified surface area

- **FlowCV parity**: preview iframe `srcDoc` carries the compiled .hbs A4 document; `POST /api/export/preview-html` compiles the exact requested accent (`#0F766E` verified present in output); zero hardcoded navy drift; print targets the iframe content window.
- **Agentforce pipeline end-to-end**: registry serves 5 subagents + 5 role packs; HR profile matches `hr-operations`; Auto-Route pivots design→job-tailoring mid-conversation with `autoRouted: true` honesty; multi-turn constraints hydrate; fabrication/injection blocked pre-model; off-topic redirected; 300-char outreach cap enforced.
- **Hot reload, both directions**: custom subagent created through the studio UI appears in the live registry without restart; deleting the file unloads it. Same for role packs.
- **Studio UI**: modal lists all five subagents, guardrails editor accepts input, Auto-Route pill renders, crisp `Subagent:` badge verified in the live chat trace.

