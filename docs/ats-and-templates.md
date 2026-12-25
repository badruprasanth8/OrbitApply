# ATS Scoring & Templates

## The score

`ATS 88` shown on gallery cards, the zoom header, and the preview bar =

```
score = clamp(5..99, round(analyzeResume(profile).atsScore − overflowPenalty))
```

- `analyzeResume` (`src/wasm/engine.ts`) runs in-process (WASM with JS fallback): word count, skill count, metric count, action verbs, sections present, summary length.
- `overflowPenalty` derives from `estimateA4PageFillPct` (`src/lib/resumeDesign.ts`): `overflow` → `min(14, (fillPct−100)/4)`, `light` → 2, `optimal` → 0.
- Gallery cards: `templateReadability(profile, templateId)` in `TemplateGallery.tsx`. The drawer + preview pill use the identical formula via `computeAtsBreakdown` (`src/lib/atsBreakdown.ts`).

## The breakdown checks

`computeAtsBreakdown(profile, design, pageCount?)` returns five measured checks — every number is read from the profile/config, nothing is assumed:

| Check | Measures | Fix offered |
|-------|----------|-------------|
| Page fit & overflow | real `Page Fill %` + packed page count | Auto-Fit 1 Page (steps margins/line-height/font down) |
| Reading order & columns | `design.columns` — single vs multi/sidebar | Switch to Single Column (one-click design patch) |
| Contact bar extractable | count of populated contact fields; icons are `aria-hidden`, text selectable | — |
| Standard section headings | 4 standard keys present in `sectionOrder` minus `hiddenSections` | — |
| Date consistency | every entry's `duration`/`date` matches a year-or-present pattern | — |

Score bands: ≥80 green "Strong", 60–79 amber "Fair", <60 red "At risk". The <60 verdict distinguishes real failures ("resolve the failing checks") from thin content ("add more detail").

## Templates & presets

24 templates in `RESUME_TEMPLATES` (`src/lib/resumeDesign.ts`), each a `design` object → bridged through `customizationFromLegacy` into a full `ResumeCustomization` preset.

**Adding or changing a template/design key:**

1. Edit `RESUME_TEMPLATES` (or `ResumeDesignConfig` for new keys).
2. If the key is new: update the union types (`src/types.ts`, `src/types/resumeCustomization.ts`), the bridge (`shared/customizationBridge.mjs` — DEFAULT + `fromLegacy` + `toLegacy`), the `pick` whitelists in `clampDesignConfig`, and the renderer (`shared/resumeSheet.mjs`).
3. Regenerate: `node scripts/gen-template-presets.mjs` (rewrites `templates/*.json` + the generated registry — a contract test enforces parity).
4. Add the control in `CustomizeStudio.tsx` if user-facing.

Design keys worth knowing: `columns` (one/two/mix), `sidebarSide`, `leftColumnPct`, `headingStyle` (10 options incl. `centered-rules`), `datePosition` (right/below/`left-gutter`), `edgeBand` (none/left/right), `colorMode`, `paperTint`, `skillStyle`, `bulletStyle`, `sectionOrder`, `hiddenSections`, `pageFormat` (A4/Letter), `pageBreakBefore`.
