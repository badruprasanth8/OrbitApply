## FlowCV Single-Source-of-Truth Renderer Guarantee

**Live Preview === Direct Print === Downloaded PDF.** All three render from the exact same compiled `.hbs` A4 HTML document (794×1123 px) — one template, one theme config, zero visual drift. The server compiles your active profile plus the exact `ResumeThemeConfig` (template, accent color, font, columns, spacing, photo) into a single self-contained HTML document; there is no separate preview-only rendering path that can diverge from what prints.

## Isolated iframe preview & true print

The live preview renders the compiled document inside an isolated `<iframe srcDoc>` — fully insulated from app CSS, with interactive zoom (`−`, `+`, percentage, **Fit**) preserved as pure visual scaling. Clicking **Print** calls `iframe.contentWindow.print()` directly: the browser prints only the pristine 794px-wide A4 document at 100% scale — no sidebar, no chat pane, no grid interference, no clipped right column.

## FlowCV-style template gallery

The resume studio ships a masonry gallery of 24 templates — serif executives, modern two-column, compact ATS — each rendering a live miniature of your real resume data, never a static stock screenshot. Switching templates (e.g. `editorial-slate`, `classic-ats`) re-compiles the same `.hbs` pipeline, so the preview, print output and PDF all move together.

## Export pipeline — bytes, not screenshots

- **Download PDF** — the same compiled HTML rendered through headless Chromium with `printBackground` enabled: selectable vector text, exact color fidelity, byte-level A4 structure. Never a hardcoded navy sidebar when Editorial Slate or single-column is active.
- **Download Word (.docx)** — a valid OOXML zip archive built from the same theme config (accent color, fonts), editable in Word or LibreOffice.
- **Copy Text** — the full resume as plain text, ready for paste-in portals.

## Undo / Redo & mirror compare

Every AI or manual edit pushes onto the revision stack. Top-bar `Undo` / `Redo` walk it faithfully, and the **Before / After mirror slider** overlays the two revisions at pixel level so you can see exactly what changed before deciding to keep it.
