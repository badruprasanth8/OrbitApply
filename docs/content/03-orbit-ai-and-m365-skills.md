## Five specialized sub-tabs

Orbit AI is organized into five workflow sub-tabs — **Design & UI**, **Resume Content**, **Profile & Data**, **Job Tailor & Cover**, **Interview & Offer**. Switching tabs updates the focus badge, the Quick Examples, and the tool subset the local model is offered — small models pick the right tool far more reliably from a focused schema. The draft, undo/redo stack, and mirror slider are shared across all five.

## Always-visible Quick Examples

A collapsible chip strip above the composer shows concrete example prompts for the active tab — visible even after the conversation starts — each with a hover **Guide ↗** link into this documentation.

## M365-style composer

The composer carries a `+` menu (attach job description, choose skills), `@skill` autocomplete backed by industry-standard `SKILL.md` files, and an edit/ask mode pill. The **Manage Skills** panel toggles skills ON/OFF and creates custom ones; disabled skills never execute.

## Honest model gate

If no AI provider is connected, the composer is honestly disabled with a calm banner and a **Configure AI Provider** deep-link. Orbit AI never fakes intelligent edits — deterministic offline commands (colors, layout, page-fit) keep working regardless, because they need no model.

## Voice engine — on demand, on device

The microphone button downloads `Xenova/whisper-tiny.en` once into the browser cache and transcribes locally, Firefox-style: no audio ever leaves the machine, and the engine idles unloaded until you first ask for it.

## Processing shimmer

A luminescent border shimmer appears over the A4 only while tools execute — at rest the canvas is completely clean.
