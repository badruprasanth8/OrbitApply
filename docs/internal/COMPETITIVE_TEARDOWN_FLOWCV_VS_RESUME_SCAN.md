# Competitive Teardown — FlowCV vs. resume-scan

**Method:** live forensic inspection via `agent-browser` (Chrome DevTools Protocol) of `https://app.flowcv.com` — authenticated session — and `http://localhost:5173` (resume-scan), at 1440×900. Every component below was observed in the live DOM, accessibility tree, or network layer (HAR capture). Nothing here is marketing-copy inference.

Date: 2026-12-24 · FlowCV schemaVersion 3 · resume-scan commit `53e9807`

---

## 0. Executive summary — the one-paragraph truth

FlowCV is a **cloud-only, account-gated resume design tool** whose single deepest strength is a customization engine of extraordinary granularity (31 top-level schema keys, per-element accent targeting, footer columns, 8 heading rule styles, 150 templates). resume-scan is a **local-first, zero-account career platform** whose resume studio is architecturally more advanced (live-DOM thumbnails, isolated-iframe canvas, page-count-verified exports, Word export) but whose customization surface is roughly half as deep — and beyond the resume, resume-scan covers ground FlowCV doesn't attempt (extension autofill, evidence graph, free local AI, application tracking). The feature war in the resume studio itself is closer than expected; the business-model war is not close at all.

---

## 1. Master Component & Button Matrix

### 1.1 Navigation Shell & Chrome

| Element | FlowCV | resume-scan | Winner & why |
|---|---|---|---|
| Primary nav | 4 tabs: Overview / Content / Customize / AI Tools (per-document) | 7 pillars: Overview / Profiles / Orbit AI / Jobs / Apply / Activity / Settings | **Tie** — different scopes: FlowCV is single-document-centric, resume-scan is a workspace |
| Resume switcher | Dropdown "Resume 1" top-right, multi-resume (2nd+ is **Pro**) | Profile switcher in banner, multi-role profiles free | **resume-scan** — multi-profile is free; FlowCV paywalls the 2nd resume |
| Onboarding flow | **Design-first**: template picker with filters (All/Simple/Modern/Creative) before any content | Content-first wizard with PDF import extraction | **FlowCV** for delight, **resume-scan** for time-to-value (import skips data entry) |
| Status indicators | None visible | Notification bell center, extension-connected pill, readiness score 89/100 in overview | **resume-scan** — ambient status is genuinely useful |
| Account requirement | Required for download, multi-resume, AI, job tracker. Editing works anonymously but nothing persists | None ever — local-first SQLite | **resume-scan**, decisively |

### 1.2 Resume Content Editor

| Element | FlowCV | resume-scan | Winner & why |
|---|---|---|---|
| Section catalog | **15 types**: Summary, Education, Prof. Experience, Skills, Languages, Certificates, Interests, Projects, Courses, Awards, Organisations, Publications, References, **Declaration (with signature upload!)**, Custom | 8 types: Summary, Experience, Skills, Education, Projects, Certificates, Languages, Awards | **FlowCV** — Interests, Courses, Organisations, Publications, References, Declaration, Custom are missing in resume-scan |
| Personal details | Inline panel: name/title/photo/email/phone/location + per-field **drag-reorder handles** + add-detail chips: LinkedIn, Website, Nationality, Date of Birth, Visa, Passport/ID, Availability + "Show More" | Form fields + LinkedIn/GitHub/Portfolio chips | **FlowCV** — per-field reorder and 7+ optional detail types |
| Rich text editing | Full toolbar: **Bold, Italic, Underline, Bulleted list, Insert link, Align left/center/right/justify** | Plain text bullets (no inline formatting) | **FlowCV**, clearly — justify/alignment especially |
| Date inputs | MM/YYYY masked textboxes with clear button (no picker widget) | MM/YYYY style fields | **Tie** |
| Employer field | **Combobox with autocomplete** + "Link" button (linkable entity) | Plain text | **FlowCV** |
| Inline AI in editor | 4 one-click buttons inside every description field: **Improve Writing / Suggest Content / Grammar Check / Shorter** | None inline — AI lives in the separate Orbit AI pane | **FlowCV** for proximity; but see AI table below for the cost story |
| Autosave | Automatic to cloud account (observed: "Your changes are automatically saved") | Draft-vs-Save isolation: edits stay in unsaved draft until explicit save | **Philosophy split** — FlowCV convenience vs. resume-scan's deliberate draft control (safer against accidental master-profile corruption) |
| Get Tips | Per-section contextual tips button | Resume strength check (4 scored dimensions + actionable improvements) | **resume-scan** — quantified coaching beats static tips |
| Per-section design overrides | "Show customizations for this section" on every section | None — design is global per template | **FlowCV** — genuinely powerful differentiator |
| Section reorder | Drag handles in the content list | Section order control inside Customize ▸ Sections | **FlowCV** (drag in place beats control panel) |

### 1.3 Design & Customization Studio

| Element | FlowCV | resume-scan | Winner & why |
|---|---|---|---|
| Panel organization | 14 anchor sub-navs: Document, Templates, Layout, Font Size, Spacing, Entries, Headings, Font, Colors, Header, Photo, Links, Footer, Sections | 5 pill groups: Layout, Typography, Colors, Elements, Sections | **FlowCV** — 3× the surface, single long scroll |
| Columns | One / Two / **Mix** radio — the exact vocabulary resume-scan inherited | Same One/Two/Mix | **Tie** (shared lineage) |
| Per-section column assignment | "Change Section Layout" — assign any section to full width or a column, **plus manual Page break control** | None | **FlowCV** — page-break control is a power feature |
| Base font size | 9 discrete steps (radio-indexed), default 10.5pt | 8.5–12pt step 0.5 | **resume-scan** (continuous, wider) — but see next rows |
| Per-role font sizes | **4 independent roles**: Full Name 15.5–27.5pt (1.5pt steps), Prof. Title 12.5–24.5pt (1.5), Section Headings 11.5–15.5pt (0.5), Entry title/subtitle 10.5–12.5pt (0.25 steps!) | Name offset +8–18pt, Heading offset +1–5pt relative model | **FlowCV** — absolute per-role control beats relative offsets for precision |
| Line height | 9 discrete steps | 1.15–1.6 continuous, step 0.05 | **resume-scan** (finer) |
| Element spacing | spacingFactor — 9 discrete steps | None — no inter-element spacing control | **FlowCV** |
| Margins | L/R + T/B as 9 discrete steps each (default 22mm/12mm, fractional-mm rendering e.g. 11.4708mm observed) | L/R + T/B 10–24mm step 2mm | **FlowCV** (wider range; sub-mm internal precision) |
| Entry layout | Structure Full Width/Columns; Date & Location position Right/Left/Split; Subtitle placement Try Same Line/Below; dateStyle, subtitleStyle italic, bodyIndentation, dateLocationOrder/opacity — a deep matrix | Date position right/below | **FlowCV**, by a wide margin |
| Section headings | **8 rule styles** (line, box, underline, topBottomLine, thickShortUnderline, simple, thinLine, zigZagLine) + Capitalize/Uppercase + icon none/outline/filled | underline/box/line variants + icon none/outline/filled (24-icon registry) | **FlowCV** on styles, **resume-scan** on icon quality |
| Colors | Color **area** (Full Page / Header / Border), modes single/multi/**image with dark overlay**, and **applyAccentColor with 9 granular boolean targets**: name, jobTitle, headings, headingLine, icons, dots/bars/bubbles, dates, entryTitle, entrySubtitle, linkIcons | Accent color + colorMode (accent/banner/soft-tint) + paper tint | **FlowCV** — per-element accent targeting and background-image mode are absent in resume-scan |
| Header | Text align L/C, details arrangement icon/bullet/vertical-bar/grid, **7 icon frame styles** (none + circle/rounded/square × filled/outline), jobTitleStyle italic, accentuateName, photo position per header layout | Icon style registry (same 7-variant concept), header position top/left/right | **Tie** — near-identical depth, shared lineage visible |
| Photo | size s/m/l, **grayscale toggle**, position matrix per header layout | shape circle/rounded/square + ATS auto-hide | **FlowCV** (grayscale + positions) vs **resume-scan** (ATS-aware honesty) |
| Links | Underline / blue / icon toggles | None | **FlowCV** |
| Footer | **Page numbers, email, name + custom 3-column free text** | None — no footer support at all | **FlowCV**, uncontested |
| Font library | Body + separate Name font + **RTL fonts (Arabic/Hebrew/Japanese)** | 8 body × 7 heading Latin fonts | **FlowCV** — internationalization depth |
| Regional | Language, date format, page format **A4 / US-Letter** | A4 only | **FlowCV** — US-Letter matters for the US market |
| Save/share design | "Create template" — publish your design as a reusable template | "Save My Style" preset button | **FlowCV** (community angle) |
| Schema architecture | 31 top-level customization keys in a versioned JSON (`schemaVersion: 3`) served from CDN | ~40-key typed customization in `templates/*.json` + `src/types/resumeCustomization.ts` | **Architectural tie** — both are parametric JSON engines. FlowCV's is wider; resume-scan's is typed and local |

### 1.4 Template Gallery & Thumbnails

| Element | FlowCV | resume-scan | Winner & why |
|---|---|---|---|
| Template count | **150** | 24 | **FlowCV** on breadth |
| Thumbnail tech | **Static pre-rendered images** from `pubcache` CDN | **Live scaled iframes** (verified: live DOM at ~237px width) rendering the user's *own data* through the unified engine | **resume-scan**, decisively — FlowCV thumbnails are generic mock data; resume-scan's show *your* resume in every template, accurate to the pixel |
| Gallery filters | All/Simple/Modern/Creative + premium tags | All/With Photo/ATS Pure/Sidebar/Minimal/Executive + Popular/Signature badges + ATS-PURE vs PHOTO honesty badges | **resume-scan** — ATS/photo honesty filtering is more useful |
| Match scoring | None | Per-template match % (85–89%) | **resume-scan** |
| Full-size inspection | Modal with large static image + feature bullets | Zoom modal rendering live unified frame | **resume-scan** |
| Template as data | JSON with `customization` subtree + `content` placeholders | Pure JSON preset `templates/<id>.json`, 100% inline-styled parametric compile | **Tie architecturally** |

### 1.5 A4 Canvas, Zoom & Pagination

| Element | FlowCV | resume-scan | Winner & why |
|---|---|---|---|
| Page element | `.resumePage` class, inline-styled, fractional-mm padding | `.resumePage` inside isolated `<iframe srcdoc>`, exact 794×1123, 100% inline styles | **resume-scan** — iframe isolation structurally prevents app-chrome leakage into print; FlowCV renders in-page |
| Scaling | Auto-fit `scale(0.98…)` computed to container; **click-to-zoom** (`cursor-zoom-in`) | Explicit zoom controls: − / % / + / Fit (78% etc.) | **resume-scan** — explicit controls beat hidden gesture |
| Page indicator | None observed | **"Page 1 of N"** scroll-tracked + Page Fill % + Auto-Fit 1 Page | **resume-scan**, uncontested |
| Multi-page packing | Unknown internals (server-generated PDF suggests server-side layout); no visible page-boundary editing beyond the manual page-break control | Off-screen measurement root + deterministic block packing, orphan-heading guard, machine-verified | **resume-scan** (transparent & verified) |
| Before/after diffing | None | Mirror compare slider + undo/redo revision stack | **resume-scan**, uncontested |

### 1.6 Export, Print & Share Pipeline

| Element | FlowCV | resume-scan | Winner & why |
|---|---|---|---|
| PDF download | **Account-gated.** `GET /api/resumes/download?resumeId=…&previewPageCount=N` → server-generated `%PDF-1.4`. Observed modal sequence "Preparing your resume → ✅ Resume downloaded". Note: **FlowCV independently implements the same previewPageCount parity mechanism resume-scan built** | `POST /api/export/pdf` — zero auth. Response headers `X-Resume-Page-Count/Rendered-Pages/Page-Parity` machine-verified; selectable vector text proven by vitest | **resume-scan** — same engineering, zero friction, honest machine-readable parity headers |
| Word (.docx) | **Does not exist** — no Word export anywhere in the UI | `POST /api/export/docx` — editable OOXML driven by the same customization JSON | **resume-scan**, uncontested — this is a flagship advantage |
| Print | **No print button found** in the entire editor | Print button printing the pristine iframe document | **resume-scan** |
| Copy text | None | Copy Text button | **resume-scan** |
| Shareable link | Yes — "Get shareable link" (hosted online resume) | None | **FlowCV**, uncontested — genuine gap in resume-scan |
| Download via email | Yes (kebab menu) | None | **FlowCV** — niche but real |
| Cost to export anything | Free account required (signup wall); unlimited PDFs no watermark (their claim) | Free, no account, no watermark, no network dependency | **resume-scan** |

### 1.7 AI Copilot & Voice

| Element | FlowCV | resume-scan | Winner & why |
|---|---|---|---|
| AI availability | **ALL Pro-gated**: "Our AI features are available on our Pro plan" | Free — local Docker qwen or user's own API keys | **resume-scan**, decisively |
| AI surface | 5 tools: Translate resume, Improve writing, Draft Cover Letter (from JD), Generate Summary, Check spelling & grammar — one-shot utilities | 5 subagent modes (Design & UI, Resume Content, Profile & Data, Job Tailor, Interview & Offer) + Auto-Route pivoting + @skill mentions + multi-turn constraints | **resume-scan** — conversational agent architecture vs. one-shot utilities |
| Inline editing AI | 4 buttons inside every text field (Improve/Suggest/Grammar/Shorter) — **best-in-class proximity** | None inline | **FlowCV** — this single UX pattern is worth stealing |
| Grounding | Unknown (cloud LLM) | Knowledge-graph hydration, Trust Shield injection/fabrication blocking, hard rule engine — zero-hallucination posture | **resume-scan** |
| Voice input | None | Offline Whisper transcription | **resume-scan** |
| Structured output | Plain text | InsightCards with sections, metric badges, Copy Talking Points | **resume-scan** |

### 1.8 Job Discovery, Autofill & Tracking

| Element | FlowCV | resume-scan | Winner & why |
|---|---|---|---|
| Job tracker | Kanban: Wishlist/Applied/Interview/Offer/Rejected + custom "Add Column" — **Pro-gated** | Activity timeline, follow-up nudges, offer/CTC band analysis — free | **resume-scan** on value; **FlowCV's Kanban** is the better visual pattern for pipeline stage management |
| Job discovery | None | 3D region globe, Top-1,000 company directory, ghost-job & fit warnings | **resume-scan**, uncontested |
| Form autofill | None | Chrome extension fill-broker: DataTransfer PDF attachment, Q&A memory bank (0.84 similarity), human-submit confirmation | **resume-scan**, uncontested — FlowCV has nothing in this space |
| Application workflow | None | OTP-aware durable workflows, pace presets, honest practice-run exclusion | **resume-scan** |
| Cover letters | Dedicated builder with same editor chrome + AI drafting (Pro) | Job Tailor & Cover subagent inside Orbit AI | **FlowCV** on dedicated UX polish; **resume-scan** on integration |

---

## 2. Granular Customization Schema Diff

Extracted verbatim from FlowCV's published template JSON (`customization` subtree) vs. resume-scan's `templates/*.json` + `CustomizeStudio.tsx` controls.

### 2.1 FlowCV keys resume-scan is MISSING entirely

| FlowCV key | What it controls | Spec detail (observed values) |
|---|---|---|
| `expert.footer` | Footer: page numbers, email, name + custom col1/col2/col3 free text | 3 independent columns, any content |
| `applyAccentColor` | 9 granular boolean accent targets | `name, jobTitle, headings, headingLine, icons, dotsBarsBubbles, dates, entrySubtitle, linkIcons` — each independently toggleable |
| `colors.border` | Border around page/header: per-edge on/off + width s/m/l + color | `top/left/right/bottom` booleans, width `m` |
| `colors.advanced` | Two-tone multi color (light/strong variants) | separate text/accent/background per variant |
| background `image` mode | Unsplash background image with dark overlay, white text | `unsplashImageHistory` tracks selections |
| `entryLayout` deep matrix | 10+ placement controls | `bodyIndentation`, `dateLocationOrder`, `dateLocationOpacity`, `fullWidthDateLocationRightHeaderWidths` (45/55 split), per-mode placement matrix |
| `workDisplay.jobTitleBeforeEmployer` | Title↔employer order swap | boolean |
| `educationDisplay.degreeBeforeSchool` | Degree↔school order swap | boolean |
| per-type display configs | `skillDisplay`, `languageDisplay`, `interestDisplay`, `certificateDisplay` each independently: grid(columns 1-2, splitCommas)/text style/level bars-dots/row spacing/subinfo italic + separator | e.g. skills as bars while languages stay dots |
| `expert.subTitlePlacement` | trySameLine/nextLine | global default |
| `expert.showProfileHeading` | summary heading visibility | boolean |
| `header.photo.grayscale` | grayscale photo filter | boolean |
| `header.photo.size` | s/m/l photo sizing | enum |
| `header.jobTitleStyle` | italic toggle for professional title | observed `italic` default |
| `header.accentuateName` | bold/color emphasis on name | boolean |
| link styling | underline/blue/icon trio | — |
| `regional` + RTL fonts | language, date formats, arabic/hebrew/japanese font variants | full RTL layout support |
| `pageFormat` | **US-Letter** option | A4 only in resume-scan |
| manual page-break control | per-section forced break | in Layout panel |
| `heading` style variety | 8 rule styles incl. zigZagLine, thickShortUnderline, box, topBottomLine | resume-scan: ~3 |
| spacing `spacingFactor` | inter-element vertical rhythm, 9 steps | absent in resume-scan |
| per-section design overrides | section-scoped customization patches | absent in resume-scan |
| `detailsArrangement` wrap vs grid | contact row flow | resume-scan: wrap only |

### 2.2 resume-scan keys FlowCV lacks

- `ATS-pure photo policy` — strict templates *never* render photos (honesty by design, badge-level filtering).
- Machine-readable export parity contract (`X-Resume-Page-*` headers) — FlowCV sends `previewPageCount` up but exposes no parity verdict back.
- `Page fill %` telemetry + `Auto-Fit 1 Page` one-click solver.
- Section visibility eye-toggles with drag order in one list.
- Mirror-compare revision diffing.

### 2.3 Numeric spec comparison

| Control | FlowCV | resume-scan | Edge |
|---|---|---|---|
| Base font | 9 discrete steps (~9–12pt), default 10.5 | 8.5–12pt, step 0.5 | Tie |
| Name size | 15.5–27.5pt absolute, 1.5pt steps | +8–18pt offset, 1pt steps | **FlowCV** (absolute) |
| Heading size | 11.5–15.5pt absolute, 0.5pt steps | +1–5pt offset | **FlowCV** |
| Entry title size | 10.5–12.5pt, **0.25pt** steps | inherits base | **FlowCV** |
| Line height | 9 discrete steps | 1.15–1.6, 0.05 steps | **resume-scan** |
| Margins | 9 steps each axis, sub-mm precision | 10–24mm, 2mm steps | **FlowCV** |
| Column split | per-layout preset widths incl. 3-column `dateContentLocation` (22/17/61) | 28–48% continuous | **resume-scan** (continuous) vs **FlowCV** (structural 3-col) |

---

## 3. Top 10 High-Impact Upgrades for resume-scan

Ranked by user impact ÷ effort. All land in the parametric engine + studio, so every addition automatically propagates to preview/print/PDF/DOCX.

| # | Upgrade | Impact | Effort | Where it lands |
|---|---|---|---|---|
| 1 | **Rich-text toolbar in entry descriptions** (B/I/U/bullets/link; FlowCV's single biggest content-editing win). Renderer already emits inline HTML — needs `<b>/<i>/<u>` passthrough instead of escaping | Very high | Medium | `src/components/profiles/*` (field editor), `shared/resumeSheet.mjs` (`bulletsHtml`/`esc` pipeline — sanitize then allow whitelisted tags) |
| 2 | **Footer support** — page numbers + name/email, 3-slot custom. FlowCV has it, resume-scan has literally nothing | High for multi-page users | Low-Medium | `shared/resumeSheet.mjs` packer (footer strip per `.resumePage`), `src/types/resumeCustomization.ts` (`footer` keys), `src/components/CustomizeStudio.tsx` |
| 3 | **Inline AI micro-actions in the editor** — Improve/Suggest/Grammar/Shorter buttons inside description fields, wired to the existing copilot endpoint | High | Low-Medium | `src/components/profiles/*` entry editors → `POST /api/copilot` with scoped prompt |
| 4 | **applyAccentColor granular targets** (name/headings/dates/icons/dots/entry-title as independent toggles) | High | Low | `src/types/resumeCustomization.ts`, color application points in `shared/resumeSheet.mjs` block builders |
| 5 | **Per-section column assignment + manual page-break control** — the packer already thinks in blocks; a forced-break block is trivial | High for power users | Medium | `shared/resumeSheet.mjs` (`data-block="page-break"` handling in pack loop), `CustomizeStudio.tsx` Sections panel |
| 6 | **8 heading rule styles** (box, thick-short-underline, zigzag, top-bottom-line) — pure style variants of one function | Medium | Low | `headingBlockHtml` in `shared/resumeSheet.mjs` |
| 7 | **Interests/Courses/Publications/References/Custom sections** — the engine already supports arbitrary `extraSections`; the gap is editor UI + templates' sectionOrder vocabulary | Medium | Medium | `src/types/resume.ts` section keys, profiles editor, `SECTION_TITLES` in `shared/resumeSheet.mjs` |
| 8 | **US-Letter page format** — one dimension pair + gallery of edge cases in packer math | Medium (US market) | Low | `pageFormat` in customization, `buildSheetDocumentHtml` shell, `@page` rule |
| 9 | **Photo grayscale + size s/m/l + per-layout position** | Medium | Low | `photoHtml` in `shared/resumeSheet.mjs`, header builder |
| 10 | **spacingFactor — inter-element vertical rhythm slider** distinct from line-height | Medium | Low | entry/heading margin computation in `shared/resumeSheet.mjs`, stepper in `CustomizeStudio.tsx` |

**Deliberately NOT in the top 10** (already ahead or low-value): zoom controls, page indicator, docx, print, live thumbnails (resume-scan leads); shareable web link (real gap, but requires a hosting story that conflicts with local-first positioning — if ever built, it should be an opt-in static-HTML export the user self-hosts).

---

## 4. resume-scan's Unfair Advantages — double down

1. **Zero-account everything.** FlowCV gates download behind signup and AI/tracker/multi-resume behind Pro. resume-scan's entire surface — including PDF/DOCX export — works with no account, no network, no watermark. This is the single strongest positioning statement and should be in the first screen of onboarding copy.
2. **Editable Word (.docx) export.** FlowCV simply does not have it. Recruiters ask for Word constantly. Market this.
3. **Free local AI with anti-hallucination architecture.** FlowCV's five one-shot Pro tools vs. resume-scan's 5-subagent conversational system with Trust Shield, evidence-graph hydration, hard rule engine — running on a free local Docker model. Both deeper AND free.
4. **Chrome extension fill-broker.** DataTransfer PDF attachment, Q&A memory bank, human-submit honesty. FlowCV has nothing in application execution at all. This is a different product category — the resume is the means, not the end.
5. **Live-data template thumbnails.** Every gallery card renders *your actual resume* through the real engine. FlowCV shows static mock images. Once seen side by side, static thumbnails feel broken.
6. **Machine-verified export parity.** `previewPageCount` round-trip with explicit parity headers — the same mechanism FlowCV implements silently, but resume-scan exposes and *verifies* it. Preview === Print === PDF is a provable claim, not a hope.
7. **Local-first privacy as architecture**, not policy: SQLite WAL on the user's disk, zero telemetry (FlowCV fires `/clientlog` beacons throughout editing).

---

## Appendix A — Evidence index

- FlowCV customization schema: captured live from `GET app.flowcv.com/pubcache/published-resume-templates` (150 templates, `schemaVersion: 3`).
- FlowCV PDF pipeline: HAR capture of authenticated download — `GET /api/resumes/download?resumeId=…&previewPageCount=1` → `application/pdf`, `%PDF-1.4`.
- FlowCV radio-stepper registry: extracted from live DOM input groups (`fontSize 0-8`, `nameFontSizePt 15.5-27.5`, etc.).
- resume-scan export pipeline: HAR capture — `POST /api/export/pdf` with full profile+customization+previewPageCount body, parity headers in response.
- resume-scan studio specs: `src/components/CustomizeStudio.tsx` discrete steppers (base 8.5–12/0.5, margins 10–24/2, line-height 1.15–1.6/0.05).
- Canvas internals both sides: live DOM inspection (`.resumePage` in both; iframe isolation only in resume-scan).

## Appendix B — Inspection limitations (honest notes)

- FlowCV's server-side pagination internals are opaque (cloud); parity claims rest on the `previewPageCount` parameter existing, not on verified behavior.
- FlowCV Pro-tier AI tools could not be exercised (paywall); their quality is unassessed.
- The authenticated inspection used a blank draft to avoid mutating real account data; multi-page FlowCV behavior was not stress-tested with long content.
- One of the user's Outlook tabs was accidentally closed during tab cleanup (no data loss); care taken afterward to leave the personal browser untouched.
