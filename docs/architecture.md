# Architecture

resume-scan is four cooperating modules; data never leaves the machine unless you configure a cloud AI provider. For the narrative deep-dive see `docs/content/02-system-architecture.md` — this page is the file-level map.

## Module map

| Module | Where | Job |
|--------|-------|-----|
| Web workspace | `src/` (vite :5173) | React UI: profiles, 24-template studio, AI Editor, jobs, settings |
| Local engine | `server/index.mjs` (:4177) | State store (SQLite → JSON fallback), DBOS durable workflows, exports, scans |
| Hiring workspace | `src/hiring/`, `server/hiring/` | Local-first client, requisition, candidate, match, submission, and audit workflow in `ORBIT_DATA_DIR/hiring.db` |
| Sheet engine | `shared/resumeSheet.mjs` | ONE parametric A4 renderer — identical HTML for preview, print, PDF |
| Customization bridge | `shared/customizationBridge.mjs` | legacy `design` ⇄ typed `ResumeCustomization` (client+server identical) |
| Fill broker | `extension/` MV3 + `server/extension/bridge.mjs` | token-paired extension that fills fields — never submits |
| Automation | `server/automation/` | Playwright guided fill; pauses on CAPTCHA/OTP/human gates |
| AI orchestration | `server/mcp/`, `subagents/`, `roles/`, `skills/` | Trust Shield → Router → KG Hydrator → Gateway → Hard Rule Engine |

## Data flow (resume → PDF)

`profile.design` → `resolveCustomization` (`src/lib/templatePresets.ts`, merges the generated preset with the live design) → `buildSheetDocumentHtml` → a self-laying-out document whose embedded packer measures blocks off-screen and packs them into fixed-size `.resumePage` divs. The preview iframe (`LiveA4ResumePreview.tsx`), direct print, and the headless PDF exporter (`server/services/parametricExporter.mjs`) run the **same** document bytes — pagination parity is structural.

Template presets are generated: `templates/*.json` ← `scripts/gen-template-presets.mjs` ← `RESUME_TEMPLATES` in `src/lib/resumeDesign.ts` → `src/lib/generated/templatePresets.generated.ts`. A contract test asserts the JSON and registry cannot drift.

## Workflows & the honesty gate

Auto-apply runs are durable (`server/workflows/dbosEngine.mjs`) and pause at real statuses — `awaiting_human_input`, `awaiting_email_otp`, `awaiting_human_captcha`, `awaiting_human_review` — resumed via `POST /api/workflows/:id/human-input` / `:id/otp`. No application row is written without positive submit evidence.

Hiring uses its own lazy-opened SQLite database, separate from the candidate workspace store. Rule-based matches are cached against the JD revision and current resume document, while the append-only audit log records identifiers and changed field names rather than candidate personal data.

```text
┌───────────────────────────────┐
│ Hiring workspace              │
│ src/hiring/ → /api/hiring      │
└───────────────┬───────────────┘
                │
                ▼
┌───────────────────────────────┐
│ ORBIT_DATA_DIR/hiring.db      │
│ isolated local SQLite store   │
└───────────────────────────────┘
```

## Extraction pipeline (upload → profile)

Extraction is layered, and each layer degrades honestly:

1. **Text extraction** (`server/services/resumeFileExtractor.mjs`) — PDF/DOCX/TXT bytes → text, with column-aware reconstruction for two-column layouts (gutter detection, sidebar identification, wider-column-first emission). Scanned image PDFs route through OCR (tesseract) with a measured confidence score. Injection markers are stripped before anything downstream sees the text.
2. **Text-only endpoint** — `POST /api/resume/extract-text` does just this layer. In the hosted service it is unmetered because no inference is involved.
3. **LLM structuring** — `POST /api/resume/extract-file` runs the local/cloud model with a deliberately **minimal** prompt (schema + "no commentary" only). This is load-bearing, not style: verified against qwen2.5:0.5b that any additional instruction sentence — even the injection-defense line — pushes small models into repetition loops that burn the entire token budget and return truncated invalid JSON (the Dec-29 production incident). Injection resistance instead lives in the structural layer: imperative sentences are stripped from the text before inference (`scanInjectionMarkers` → `llmSafeText`) on every surface, because values an injection demands are literally present in the text and therefore invisible to provenance checking. Structure is enforced deterministically: a date-anchored spine (multilingual month stems/present-markers — en/de/fr/es/pt/nl) segments the career history, the model only enriches it, and merged-employer output is rescued or flagged with a review warning. `format=json`/jsonMode enforcement is disabled for local model servers — constrained decoding worsens small-model derailing. A corrective retry recovers occasional format failures.
4. **Async jobs for long extractions** — hosted inference can exceed proxy timeouts, so `async: true` returns `202` + job id immediately and the client polls real job states. `POST /api/resume/extract` (paste-text path) is synchronous because it skips file parsing.
5. **Fact guard** — `guardExtractedProfileFacts` drops anything the model emitted that is not literally present in the source text; dropped fields are reported in `provenanceDropped`.

## Localization & market matching

Profiles carry country, currency, language, and minimum salary. Scan requests forward them: salary figures are normalized into the requester's currency **before** ranking or fit comparison (₹/LPA parsing included — '12-18 LPA' and '₹6,00,000' are first-class inputs), location proximity orders the corpus before the relevance cut, and a relevance floor keeps off-target roles out of results. Estimated salaries are deterministic per title, labeled `est.`, and never treated as fact in scoring.

## Surfaces you may be looking for

- Gallery / zoom / related row: `src/components/TemplateGallery.tsx`
- ATS pill + drawer: `src/components/AtsBreakdown.tsx` + `src/lib/atsBreakdown.ts`
- Design controls: `src/components/CustomizeStudio.tsx`, `DesignControlPanel.tsx`
- Vault: `server/state/vault.mjs` + `src/components/CredentialVaultCard.tsx`
- Electron shell & tray: `electron/` (`serviceManager.mjs` probes the live model; `controlPanel.html` degrades cleanly under `file://`)
