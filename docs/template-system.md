# resume-scan Japanese-Editorial Template System

resume-scan's template catalog is generated from reusable design-system data rather than maintained as dozens of unrelated template implementations.

## Reusable design-system artifacts

| Artifact | Purpose |
|---|---|
| `templates/design-system/japanese-colorways.json` | Nine named Japanese-inspired colorways and the design principle behind each |
| `templates/design-system/sanzo-wada-palettes.json` | Machine-readable five-role harmonic palette library used by the colorways |
| `templates/design-system/layout-archetypes.json` | Six reusable layout archetypes, their measured-design findings, and per-cell variant rules |
| `templates/design-system/typography-voices.json` | Gothic, Mincho, and hybrid typography voices plus archetype voice-selection rules |
| `templates/design-system/legacy-template-map.json` | Compatibility mapping from the original 24 ids into the new matrix |
| `templates/design-system/catalog-matrix.json` | Full 9×6 catalog matrix: template id, archetype, colorway, voice, density, notes, and legacy design config |
| `templates/design-system/research-findings.json` | Machine-readable FlowCV reverse-engineering findings and resume-scan implementation decisions |
| `templates/<id>.json` | Server-consumable parametric preset for each template |
| `src/lib/generated/templateCatalog.generated.ts` | Static browser catalog generated from the same matrix |
| `src/lib/generated/templatePresets.generated.ts` | Static browser customization registry generated from the same presets |

`japanese-colorways.json`, `layout-archetypes.json`, `typography-voices.json`, and `legacy-template-map.json` are authoritative generator inputs. `sanzo-wada-palettes.json`, `catalog-matrix.json`, `templates/<id>.json`, and the two `src/lib/generated/*.ts` files are regenerated outputs; edit the inputs or `src/data/colorPalettes.ts`, never the generated files.

Regenerate everything with:

```bash
npm run generate:templates
```

Validate structural rendering with:

```bash
npm run validate:templates
# optional first-page captures outside git:
node scripts/validate-template-renders.mjs --shots /tmp/orbit-template-shots
```

## Matrix

**9 colorways × 6 archetypes = 54 templates.**

Colorways: Aizome, Kintsugi, Matcha, Fuji, Kaki, Momiji, Celadon, Bamboo, Sumi.

Archetypes:

1. `ats-classic` — parse-safe single column
2. `zen-editorial` — warm washi-like editorial single column
3. `left-sidebar` — colored bound-book spine, left rail
4. `right-sidebar` — reverse-spine variant
5. `masthead-band` — editorial top band over two columns
6. `compact-grid` — dense technical two-column grid

Typography voices:

- **Gothic:** Zen Kaku Gothic New for clean modern structure
- **Mincho:** Shippori Mincho for bookish editorial cadence
- **Hybrid:** Mincho headings over Zen Gothic body copy

All 24 pre-existing template ids remain valid compatibility anchors; their visual presets are regenerated inside the new system instead of being left as a separate aging catalog.

## Research findings implemented

The FlowCV inspection found 150 published templates but 149 unique customization configs. Their quality comes primarily from bounded parametric recipes over a shared renderer: 87 one-column, 43 two-column, and 20 mixed layouts; disciplined font/spacing scales; content-preserving template application; measured physical pagination; and real-text PDF output.

The corresponding resume-scan implementation work is:

- independent sidebar/two-column pagination across pages
- measured splitting for oversized line-item blocks such as long skill inventories
- semantic title-before-date DOM order for right-aligned dates
- header style decoupled from two-column body layout
- reusable JSON design-system artifacts
- a 54-template generated matrix instead of hand-maintained isolated blobs
- validation that executes the real packer in Chromium, including vertical clipping, dense 140-skill continuation, manual sidebar breaks, long-title wrapping, unbroken contact-link wrapping, and proficiency-bar inventories
- readable accent-mode sidebar fills and non-duplicated masthead contact/photo ownership
- editable DOCX column preservation for mixed two-column templates

No proprietary FlowCV assets, images, markup, or templates are copied. The design language is original: sumi ink, aizome indigo, washi-like warm neutrals, tea/celadon ceramics, maple/wisteria accents, bamboo greens, and kintsugi-like metallic restraint.

## Design rules

- Keep body text between 9–10 pt in catalog presets.
- Keep margins, line-height, and spacing within the clamped safe ranges.
- Use saturated color mainly in sidebars, mastheads, rules, chips, dates, or small accents.
- Prefer dark ink on light tinted panels; do not reuse light sidebar text on pale `tintedBg` panels.
- Avoid photo slots in ATS-pure archetypes.
- Sidebar rails must continue across pages rather than existing only on page one.
- Templates are design recipes; user content must survive template switching.
