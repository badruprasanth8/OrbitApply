## Zero-profile welcome

On first launch OrbitApply opens with a single empty **My Profile** tab and the onboarding wizard — no fake demo data, no pre-filled. Every surface that needs profile data shows an honest empty state instead of placeholder content.

## Resume import — real PDF extraction

Dropping a file onto the onboarding dropzone (or the Profiles **Import** button) reads it properly: PDFs are parsed byte-by-byte with `pdfjs-dist` in the browser — never raw binary noise — while `.txt` / `.md` / `.json` are read as text. With the local model server connected, extraction is **AI-assisted**: qwen structures the text into name, roles, companies, bullets, and skills, with the deterministic parser as a fallback base layer. The toast tells you honestly which engine ran — `AI-assisted extraction` or deterministic.

## Completion ring & missing-field alerts

The profile header shows a dotted completion ring that fills as required sections land. Missing essentials (contact details, experience, skills) surface as calm amber alerts — never red alarm, never silent.

## Headshot upload & ATS toggle

You can upload a headshot once and then **hide** it without deleting it — strict-ATS versions of the resume omit the photo while the file stays in your profile for portals that expect one.

## Draft-vs-Save isolation

Orbit AI edits never overwrite your master profile silently. Every chat edit lives in an in-memory **draft working copy** until you choose one of three explicit outcomes:

- **Save to Active Profile** — commits the draft into the currently active profile tab in SQLite.
- **Save as Tailored Copy** — clones the draft into a new named profile tab (e.g. for a specific company), leaving the master untouched.
- **Discard Draft** — reverts cleanly to the saved profile.

Reloading the page discards the draft — persistence is always a deliberate click, never a side effect.
