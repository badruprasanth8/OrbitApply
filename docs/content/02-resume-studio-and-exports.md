## FlowCV-style template gallery

The resume studio ships a masonry gallery of 24 templates — serif executives, modern two-column, compact ATS — each rendering a live miniature of your real resume data, never a static stock screenshot.

## Live A4 preview with real zoom

The preview renders at true A4 proportions (794×1123 px) with interactive zoom controls: `−`, `+`, percentage readout, and **Fit**. Scaling is visual only — the layout never breaks or clips at any zoom level, and the toolbar stays fully inside the viewport at both 1440×900 and 1280×800.

## Export pipeline — bytes, not screenshots

- **Download PDF** — compiled from real Handlebars (`.hbs`) templates with embedded text objects. Open the result in any reader: text is selectable and copyable, because it is a real document — never a flat screenshot.
- **Download Word (.docx)** — a valid OOXML zip archive containing editable candidate content. Open it in Word or LibreOffice and keep editing.
- **Copy Text** — the full resume as plain text, ready for paste-in portals.
- **Print** — direct in-place printing via `@media print` rules that strip chrome and keep the A4 pristine.

## Undo / Redo & mirror compare

Every AI or manual edit pushes onto the revision stack. Top-bar `Undo` / `Redo` walk it faithfully, and the **Before / After mirror slider** overlays the two revisions at pixel level so you can see exactly what changed before deciding to keep it.
