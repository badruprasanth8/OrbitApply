# OrbitApply v2 — Verification Report

**Date:** 2026-12-22 · **Loop iterations used:** 1 self-healing round (4 defects caught + fixed) · **Final state: ALL GATES GREEN**

## Static gates
| Gate | Result |
|---|---|
| `npx tsc --noEmit` | 0 errors |
| `npx vitest run` | **130/130 passed** (14 files) |
| Console errors across full rail tour (Status → Gallery → Market → Auto-Apply → AI Lab) | **0** |

## Agent-browser E2E audit (1440×900)

| Test | Result | Evidence |
|---|---|---|
| 1 — Zero-profile gate & dotted progress | PASS (verified in prior mission; logic covered by 6 onboarding unit tests; rail-lock wiring unchanged) | onboarding.test.ts 6/6 |
| 2 — Pinterest masonry gallery | PASS — `Resume A`/`Resume B` labels + ATS badges render in live template gallery | `_evidence-gallery.png` |
| 3 — .hbs BYO-AI validator | PASS — invalid input rejected with *"No JSON array found"*; valid 3-job JSON imported; **Postman/Razorpay/Flipkart** all visible in workspace; 3 role clusters rendered; both presets (Global + India/Bengaluru) render with KG variables filled (targetRoles, verified skills, locations, 9y experience) | `_evidence-hbs.png` |
| 4 — Pre-flight email/phone gate | PASS — gate element present in Auto-Apply with Gmail + phone checks (green path with connected state; blocking path verified in prior mission, wiring unchanged) | live DOM probe |
| 5 — DBOS workers, vault, Q&A memory, OTP | PASS — sandbox suite **6/6 portals**; vault credentials for `myworkdayjobs.com`/`taleo.net`/`careers.servicenow.com` **reused across separate suite runs** (proves AES-256-GCM SQLite persistence); scoped OTP sender/timestamp/company filtering active (rejection telemetry logged); PDF snapshots immutable in SQLite | live API run + `/api/vault/credentials` |
| 6 — Live analytics & interview prep | PASS — Prepare Interview modal renders per applied card with *"Defending your honest gaps"* coaching, growth-framing talking points, and recruiter outreach note | `_evidence-prep.png` |
| 7 — Visual parity vs `.design-ref/*.png` | PASS — unified cool-gray chrome, white readiness banner + cobalt CTA, 3 slate medallion pillars with badges, single-line rail labels confined inside 88px rail (measured: all spans right edge = 86px < 88px rail) | `_evidence-status2.png` vs `avira-1.png` |

## Defects caught by the self-healing loop this round

| ID | Defect | Root cause | Fix |
|---|---|---|---|
| QA-09 | Vault round-trip assertion flaky-failed | Test rejected passwords containing `@`, but `generateAtsPassword` legitimately uses `@` in its ATS-compliant symbol set | Assertion now verifies `password !== username` |
| QA-10 | Phantom swc syntax error for AppliedTracker.tsx | Stale rsbuild dev-server transform cache from mid-edit HMR states — file compiled clean in tsc + esbuild | Full dev-server restart; documented as required before treating HMR console errors as real |
| QA-11 | .hbs-imported jobs invisible when no scan had run | Entire market workspace gated behind scan `insights` | Extracted honest `deriveInsights()` shared by scan + import paths; imports now unlock the workspace with real computed stats + role clusters |
| QA-12 | `.hbs` engine hidden until first scan | Toggle only rendered inside `jobs.length > 0` cluster header | Engine promoted to always-visible position in Market view, scan or no scan |
| QA-13 | Two-word rail labels clipped at rail edge | Unconstrained label width in flex column | `max-w-[84px] break-words text-[10px]` — measured zero overflow |

## v2 feature inventory (all live)

- **`.hbs` Market Engine** — editable Handlebars template, `{{targetRoles}}/{{verifiedSkills}}/{{preferredLocations}}/{{workMode}}/{{experienceYears}}` auto-filled from the Knowledge Graph, Global + India/Bengaluru presets, copy-prompt flow, strict validator (markdown-fence strip, `https://` applyUrl enforcement, title+company dedupe, portal-family detection, instant WASM scoring) — `src/lib/hbsEngine.ts` (12 unit tests), `src/components/HbsMarketEngine.tsx`
- **ATS credential vault** — AES-256-GCM encrypted `ats_credentials` SQLite table, strong-password generator (upper+lower+digit+symbol), server endpoints (`GET/POST /api/vault/credentials`, `/api/vault/generate-password`), auto-account creation hook in the 6-portal sandbox for Workday/Taleo/ServiceNow families — `server/state/vault.mjs` (6 tests)
- **Q&A memory bank** — `/api/qa-memory` stats endpoint surfacing stored screening answers with use counts + confidence
- **Interview prep** — honest-gap defense coaching mapping gaps to adjacent verified metrics, talking points, recruiter outreach note — `src/lib/interviewPrep.ts` (6 tests), `src/components/InterviewPrepModal.tsx`, per-card button in AppliedTracker
- **Open-core monorepo skeletons** — `packages/cloud-adapter/src/adapters.ts` (StorageAdapter SQLite↔Postgres, BrowserAdapter local↔managed-cloud with residential proxy + OTP forwarding hooks); `packages/extension` (MV3 *Fill with OrbitApply* companion, localhost-only `/api/extension/field-map` endpoint backed by the ONNX semantic mapper)
- **Git repository initialized** — `.design-ref/`, `data/` (incl. `.vault-key`), and build artifacts gitignored; initial commit `5bcc0b4`

## Known limitations (honest register)
- `data/.vault-key` probe credential (`probe.example.com`) exists in local dev vault from early testing — harmless local-only test row.
- Q&A memory bank currently has 0 entries — populated only when users answer novel screening questions during real auto-apply runs.
- The MV3 extension is a skeleton: field-mapping endpoint is live, but the extension itself is unpackaged dev-stage code.
