# Profiles & Resume Studio

## Master profile and tailored copies

Your **master profile** is the verified career record everything branches from. When you tailor for a specific application, save as a **tailored copy** — the master stays pristine, and each copy carries its own name and accent in the profile switcher. Orbit AI edits always land in an unsaved **draft** first: nothing persists until you explicitly choose **Save to Active Profile**, **Save as Tailored Copy**, or **Discard Draft**.

## Verified Career Evidence Cards

Every experience entry is an evidence card: role, company, dates, and achievement bullets. These cards are the only raw material any AI feature may use — polish rewords them, interview prep anchors STAR stories to them, and the digit-gate structurally rejects any rewrite that invents numbers absent from your originals. Upload a headshot if you want one, and toggle it off anytime for strict-ATS parsing.

## The 24-template studio

The gallery ships 24 templates across four families — clean single-column parsers, editorial mastheads, dark sidebar layouts, compact density designs — each rendering a live miniature of your real data through the same parametric engine the studio uses. Cards lazy-mount as they scroll into view, so the gallery opens instantly even with all 24. Switching templates is a dramatic, immediate transformation: one engine drives the live preview, print output and exports, so what you see is byte-for-byte what you get.

**Three layout families, visually unmistakable:**

- **Classic ATS** — single-column parser-first layout with horizontal section rules.
- **Editorial Slate** — bold accent top rule over a left-aligned masthead; structured two-column body with contact, pill skills and education in the tinted side rail, summary and experience as clean cards in the main column.
- **Executive dark sidebar** (Atlantic Slate and siblings) — full-height deep sidebar with crisp white typography for identity, contact and skills.

## The parametric JSON template engine

Every template in the gallery is a **pure JSON preset** (`templates/<id>.json`) — no hardcoded layouts anywhere. One typed `customization` object (~40 keys: `layout`, `columnSplit`, `marginsMm`, `typography`, `colors`, `headerStyle`, `showPhoto` + `photoShape`, `skillDisplay`, `sectionOrder`, and friends) drives a single parametric renderer. Switching templates or asking Orbit AI for a design change is just a clean key-patch on this object — the same patch propagates identically to preview, print, PDF and Word.

**100% inline-styled canvas.** Inside the resume canvas there are zero external CSS classes: every color, `mm` margin, `pt` font size, line height and `%` column split is a self-contained inline `style` attribute. The document therefore renders pixel-identically in the editor, the print path, and headless Chromium — there is nothing upstream that can drift.

## Off-screen multi-page packer

Resumes longer than one page are laid out by a deterministic **off-screen height packer**. Each section heading and experience entry is first measured in a hidden measurement root (`position: absolute; left: -10000px`) with real `getBoundingClientRect()` geometry — margins included — then packed into discrete `210mm × 297mm` `.resumePage` containers. The packer strictly keeps every **section heading attached to its first entry**: a heading is never orphaned at the bottom of a page, it moves to the next page together with its content. The A4 toolbar shows a live **`Page X of N`** indicator as you scroll.

## The `previewPageCount` PDF parity guarantee

**Download PDF** sends the same `customization` JSON plus the on-screen `previewPageCount` to the server. Headless Chromium runs the *identical* document — the same inline bootstrap packer paginates it in the same browser engine — and the produced PDF's page count is verified against what you saw. The result is reported honestly in response headers (`X-Resume-Page-Parity`) and surfaced in the confirmation toast: *"PDF downloaded — 2 page(s), matches preview exactly."* **Preview === Print === PDF** is no longer a hope, it is a checked invariant. **Download Word (.docx)** syncs the same customization (layout, columns, colors, section order) into a native editable OOXML document.

## Undo, redo and the mirror slider

Every edit pushes onto the revision stack. Top-bar **Undo / Redo** walk it faithfully, and the **Before / After mirror slider** overlays two revisions at pixel level — hold **Compare** after any AI edit to inspect exactly what changed before deciding to keep it. When an edit lands, the paper flashes briefly and a confirmation pill tells you what happened, so you never wonder whether a command did anything.
