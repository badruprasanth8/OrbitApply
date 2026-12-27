# AI Editor — Subagents & Skills

## Five specialist subagents plus Auto-Route

AI Editor is a team of specialists, not one generalist. Five workflow sub-tabs scope each turn — **Design & UI** (themes, templates, layout, photo, page-fit), **Resume Content** (bullet polish, summaries, reordering), **Profile & Data** (experience, skills, identity, education), **Job Tailor & Cover** (job-description tailoring, cover notes, recruiter outreach), **Interview & Offer** (prep briefs, offer analysis, follow-ups).

A sixth pill — **Auto-Route** — classifies every turn automatically and pivots mid-conversation: ask for a crimson accent in one message and tailoring in the next, and the correct specialist answers each time. Every response carries a crisp **Subagent** badge so you always know who answered.

## Structured insight cards

Read-only turns produce tangible output, not paragraphs of prose. Interview prep renders **interactive STAR story cards** — situation, action, result — with verified metric badges lifted from your real bullets, plus honest gap-defense scripts when a job description exposes missing keywords. Job tailoring renders **skill-gap diff cards**: verified matches in green, honest gaps in amber, with a coaching script. Every card carries a **Copy Talking Points** button for one-click use in the real interview or application.

## Guardrails you can read

Every turn passes the **Trust Shield** before any model runs: prompt injection and requests to invent employers, degrees or metrics are blocked with an honest explanation, and off-topic questions redirect politely back to career work. After the model responds, the **Hard Rule Engine** enforces what no prompt can override — no invented numbers, no unverified skills, outreach capped at 300 characters, and strict draft isolation. The Manage Subagents studio (header → **Subagents**) lets you inspect every specialist's guardrails in plain English, toggle them, edit them live, or create your own.

## Reusable skills with @mentions

Type `@` in the composer to invoke reusable skills — industry-standard `SKILL.md` files like `@quantify-impact` (metric-first bullet polish) or `@fit-one-page`. The **Manage Skills** panel toggles skills, creates custom ones, and imports existing SKILL.md files; disabled skills never execute. Skills are composable with subagents: mention a skill inside any mode and its instructions constrain the specialist answering you.

## Quick examples that never disappear

A collapsible chip strip above the composer shows concrete example prompts for the active mode — visible even mid-conversation — each with a hover guide link into this documentation. The same registry drives this portal's prompt library, so examples can never drift between app and docs.

## Voice input, on device

The microphone button downloads a compact Whisper model once into the browser cache and transcribes locally — no audio ever leaves your machine, and the engine idles unloaded until you first ask for it.

## The honest model gate

If no AI provider is connected, the composer disables model-backed editing with a calm banner and a **Configure AI Provider** link. AI Editor never fakes intelligent edits — deterministic offline commands (colors, layout, page-fit) keep working regardless, because they need no model.
