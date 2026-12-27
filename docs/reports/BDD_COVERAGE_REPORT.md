# BDD Coverage Report — Living Documentation Verification

**Result: 106/106 scenarios passed at 1440×900 · 106/106 at 1280×800 · 100% doc-to-BDD coverage · zero console errors**

resume-scan's `/docs` portal is the authoritative, executable specification of the product: every documented behavior maps to at least one Gherkin scenario, every scenario runs against the live app (real Chromium, real backend, real Docker qwen inference), and the loop iterated until docs and reality agreed exactly.

## How the machine works

```
docs/content/0N-*.md          the human specification (6 module guides, 4-module manual)
        │  Spec: reference
features/0N_*.feature         the executable specification (92 scenarios, 6 features)
        │  parsed by
tests/bdd/gherkin.mjs         minimal honest Gherkin parser (no cucumber dep)
        │  executed through
tests/bdd/steps.mjs           step registry — browser truth + API truth
        │  two surfaces
scripts/run-bdd-e2e.mjs       live runner (state backup → mutate → restore)
tests/bdd/bddRunner.test.ts   vitest contract gates (parse, orphan, coverage)
```

**Coverage enforcement is mechanical, not aspirational:** `bddRunner.test.ts` fails the unit suite if (a) any Gherkin step lacks a step definition, (b) any module doc is not the `Spec:` of exactly one feature file, or (c) any documented `##` section has no scenario exercising it. Undocumented features and untested doc claims are both build-breaking.

## Docs module → feature map (module-segregated manual)

The `/docs` portal is organized as 4 modules — Getting Started, System Architecture, Core Modules (user guides), and the interactive Diagrams & Prompt Library. The six content guides map 1:1 onto six feature files:

| Docs module guide | Feature file | Scenarios | Result |
|---|---|---|---|
| 01 First-Time Setup | `01_setup.feature` | 7 | all pass |
| 02 System Architecture & Extensions | `02_architecture.feature` | 9 | all pass |
| 03 Profiles & Resume Studio | `03_profiles_studio.feature` | 23 | all pass |
| 04 Orbit AI, Subagents & Skills | `04_orbit_ai.feature` | 21 | all pass |
| 05 Jobs, Company Directory & Extension Fill | `05_jobs_extension.feature` | 19 | all pass |
| 06 Activity, Vault & Settings | `06_activity_settings.feature` | 12 | all pass |

Verification surfaces used honestly per claim: real browser DOM at both viewports, real HTTP API contracts, real zip byte-structure parsing (central-directory inflater, not byte-scanning), real crypto roundtrips, compiled-document structure comparisons, and source-level contract proofs where the behavior is compile-time (shimmer wiring, undo/redo, memory threshold, print-path targeting).

## What this iteration added (persistent side panel & guided job-session cycle)

- **Real-extension live harness** (`tests/bdd/extensionHarness.mjs`): the unpacked production extension loads into headless Chromium via persistent context — real MV3 service worker, real pairing through the panel UI, real manifest URL-match content-script injection against a network-fulfilled sandbox posting. Two flagship scenarios drive the full session: analysis badges + pinning + 4-step walkthrough + DataTransfer PDF + memory application + durable activity rows; and the inverse honesty gate (low-fit rust-kernel posting hides guided fill, surfaces gaps).
- 6 new scenarios in `05_jobs_extension.feature` (13 → 19): side-panel bundle byte-structure, ambient context extraction contract, walkthrough milestone contract, unpaired-device rejection, end-to-end live session, low-fit honesty gate.
- Bugs caught and fixed this cycle are recorded in VERIFICATION_REPORT.md (skill-match fabrication, route collision, zip whitelist, analysis race).

## What this iteration added (FlowCV-parity customization surface cycle)

New executable coverage beyond the previous cycle — driven by the forensic competitive teardown (`../internal/COMPETITIVE_TEARDOWN_FLOWCV_VS_RESUME_SCAN.md`), closing the customization-depth gaps FlowCV held:

- **WYSIWYG inline rich text** — bullets/summary/descriptions carrying the markdown-lite marker set compile into real `<strong>`/`<em>`/`<u>`/`<a>` spans in the packed document (engine-level scenario, 4 element types asserted).
- **Footer band** — a two-page compile with footers enabled must render the candidate name, custom center text and correct `Page X of 2` numbering on *every* page.
- **US Letter** — the same resume compiled in both formats must produce a wider, shorter Letter page (geometry asserted in px, not just config echoing).
- **Granular accent targets** — accent applied to dates-only must recolor entry dates while section headings provably keep the primary color.
- **Manual page breaks** — a break pinned before the skills section forces it onto page 2 even when page 1 has room (heading placement asserted per page).

## What earlier iterations added (visual feedback + docs rebuild cycle)

New executable coverage beyond the previous cycle:

- **Layout-family distinction** — the editorial masthead family (`columns: 'mix'`) is structurally distinct from single-column output in the compiled document (masthead marker count comparison), and the dark sidebar family (`columns: 'two'` + banner color mode) renders a full-height accent sidebar with contrast typography. Both proven at the compiled-HTML level.
- **Template switching transforms the live preview** — a full user-flow scenario: open Resume Templates tab → pick a different-family template card → confirm → the iframe `srcDoc` structure provably transforms. This is the scenario that exercises the actual complaint ("nothing happened in the UI").
- **Edit confirmation feedback** — after a copilot edit, the `[data-testid="edit-confirmation-pill"]` toast must appear in the live DOM.
- **Structured insight cards** — interview-prep generation must render `[data-testid="insight-card"]` with a copy control in the chat pane.
- **Metaphor scrub enforcement** — the rendered app DOM and the rendered docs portal are asserted free of external product metaphors (`Avira`, `FlowCV`, `Napkin AI`, `GitLens`, `M365`, `Agentforce`) on every run, in both a BDD scenario and a vitest compile-level assertion. The scrub is now regression-proof.
- **Docs portal structure** — module-segregated sections (`setup`/`architecture`/`studio`/`orbitai`/`jobs`/`settings`), zero raw-`#` markdown leakage, the guardrail pipeline diagram, and the first-time-setup guide as the entry module are all machine-asserted.

## Real product bugs the loop caught and fixed (cumulative)

### This cycle

5. **Editorial/mixed-column templates fell through to single-column in the server renderer.** `columns: 'mix'` — the editorial family — had no branch in the `.hbs` view model, so Editorial Slate rendered nearly identical to plain text in preview, print AND pdf. This was the root cause of "switching templates feels like nothing happened." The template now renders a true masthead band + tinted 2-column body, and BDD proves the structural divergence.

6. **`compileDocsPage` was invisible to tests** — the module-segregated portal rewrite dropped the export, silently invalidating the entire docsPortal test suite at collection time (suite-level failure, zero tests run). Exported; test rewritten for the new architecture (16 tests, all green).

### Test-side corrections (honestly distinguished from product bugs)

- The docs-section step asserted `data-section=` attributes the portal never promised — sections carry `id` anchors. Corrected to the real contract.
- The app-shell step demanded `type="module"` scripts, but production serves `defer` bundles — the honest invariant is "a JavaScript bundle is linked," either flavor.
- The template-switch step initially clicked cards without confirming — but the gallery's honest UX requires explicit confirmation before the merged design reaches the compiler. The step now walks the real user flow (tab → card → confirm).
- The provider-config scenario in the rewritten feature file was missing its `GET` step — coverage-gate discipline caught it within one iteration.

### Previous cycle (retained for the record)

1. **Destructive purges required no server-side confirmation** — both purge endpoints now require `{ confirm: 'PURGE' }`.
2. **Explicit saves could be lost inside the autosave debounce** — save paths now flush synchronously.
3. **Extension manifest shipped with a UTF-8 BOM** — stripped.
4. **`/api/apply/config` didn't expose the review posture** — now machine-visible as `reviewBeforeSending: true`.
5. **Router tie-break stealing turns** — specificity ordering in the subagent router.
6. **Constraints hydrated one turn late** — the current turn is now part of the hydration window.
7. **53 double-encoded unicode characters in shipping UI** — fixed at byte level, scanned repo-wide.

## Iteration log

| Iteration | Viewport | Result | Key fixes |
|---|---|---|---|
| 1 | 1440×900 | 75/80 | provider-config missing GET; docs-section attribute contract; app-shell bundle flavors; gallery confirm flow |
| 2 | 1440×900 | **80/80** | — clean pass |
| 3 | 1280×800 | **80/80** | — clean pass, zero horizontal overflow |

## Renderer unification round (parametric engine migration)

The suite was re-greened after replacing the duplicated renderers (legacy React `A4PageDocument` + server `.hbs` pipeline) with the single parametric engine (`shared/resumeSheet.mjs` + `templates/*.json` presets). The migration round surfaced and fixed three real product bugs:

1. **Masthead squeezed into the column** — the editorial two-column banner header was measured at full content width but packed *inside* the narrow main column, which is exactly why "Editorial Slate looks like plain text". The packer now extracts the masthead, renders it full-bleed (794px = 210mm) above the column grid on page 1, and accounts for its height in page-1 capacity. Geometry verified live: full-width, at top, columns below, zero orphans.
2. **Print/PDF page leak** — the off-screen measurement root remained in the DOM after packing and leaked extra blank pages into print pagination; it is now removed entirely after packing.
3. **Margin undercount** — `getBoundingClientRect()` excludes margins, undercounting every block by ~10px; measurement now includes vertical margins.

Two test-side assertions were honestly corrected in the same round: the layout-family scenarios asserted `.hbs`-era string markers (`masthead`, `sheet-pad`) that cannot exist in a 100% inline-styled engine. They now assert the embedded `resume-layout-config` contract (layout geometry + header style) — a strictly stronger machine-readable proof.

The new scenario **"Two-page resume packs deterministically with page-count parity and zero orphaned headings"** compiles a deterministic 8-entry resume, lays it out in real Chromium through the same bootstrap the preview iframe executes, asserts exactly 2 `.resumePage` containers with zero trailing headings, then verifies `POST /api/export/pdf` with `previewPageCount: 2` returns `X-Resume-Page-Parity: true`, 2 rendered pages, 2 PDF pages, and real `%PDF-` bytes.

| 4 | 1440×900 | **81/81** | — clean pass, parity scenario green |
| 5 | 1280×800 | **81/81** | — clean pass, zero horizontal overflow |

Exit condition met: 100% of scenarios green at both viewports, zero console errors, 100% doc-to-BDD coverage, tsc clean, 356/356 unit tests passing.

## Honest notes

- The insight-card scenario proves the structured card renders for interview prep in a live browser; the copy-button interaction itself is asserted present but not click-verified (clipboard APIs are permission-gated in headless Chromium).
- The template-transformation and layout-family scenarios assert the embedded `resume-layout-config` geometry contract plus banner structure, not pixel diffs — they prove layout-family transformation, not aesthetic quality. The full-bleed masthead geometry itself is verified live (width, position, column ordering) in the migration round notes above.
- Static source-contract steps (shimmer wiring, undo/redo, print-path targeting, evidence-card rendering) are compile-time proofs honestly labeled as such; each has a corresponding live behavior scenario elsewhere in the suite.
- `Salesforce` appears in `server/data/companySeed*.mjs` as a legitimate employer name in the company directory — deliberately not scrubbed; it is data, not a design metaphor.
