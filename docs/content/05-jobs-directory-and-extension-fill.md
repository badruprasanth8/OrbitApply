# Jobs Directory & Extension Fill

## Location search with market-verification links

The Jobs workspace opens with a search-first location picker — type any city from the built-in index of 100+ hiring markets or add a custom location, multi-select any combination, and remove chips freely. Every selected location carries direct LinkedIn, Indeed, Naukri, and Google Jobs links pre-filled with your target role so you can verify the real market yourself in one click instead of trusting a visualization.

## Dual-mode discovery

- **Company-Targeted** — a curated directory of 1,000+ real companies (Bengaluru + global), each with an executive dossier: hiring signals, the ATS portal family they hire through, direct careers links, culture notes.
- **Job-Targeted** — live role discovery grounded against your verified skills, never scraped noise.

## Domain-accurate role prediction

Role predictions follow your actual domain, informed by the same declarative `roles/*.yaml` domain packs that hydrate AI Editor context — an HR operations profile predicts HR Generalist / HRBP / Talent Acquisition clusters, never a default software-engineering fallback. When scan data is thin, the UI says so honestly.

## Honest fit signals

Every company row carries a semantic resume-affinity score with filterable badges — you sort and filter by real fit instead of scanning blind. Low-affinity rows are honest data, never hidden and never dressed up. Stale or unverifiable postings are surfaced as risks rather than silently dropped.

## Copy-paste AI job importer

Paste any job posting URL or raw text and the importer extracts title, company and requirements — with the local model when connected, deterministic parsing otherwise, honestly labeled either way.

## One-click extension fill, human-confirmed submit

Click a role and the workflow begins: the backend tailors your PDF and prepares per-field answers from verified facts, the extension fills the real portal through the trusted input path, attaches the PDF via the native file-transfer channel, and writes a non-empty cover note. Then it stops. **Nothing ever auto-submits** — you review every field on the real portal and press the button yourself, then confirm the submission in the dashboard so the ledger stays truthful.

## Save to Memory

When a portal asks a screening question you have answered before, the answer bank fills it; when it asks something new, an inline **Save to Memory** pill appears after you type — one click and the answer joins your bank for every future application, matched by semantic similarity rather than exact strings.

## Persistent browser side panel

The extension docks as a real browser side panel (Manifest V3 chrome.sidePanel, with sidebar_action for Firefox) rather than a transient popup. Clicking the toolbar icon — or the floating in-page pill's **Panel** button — opens the panel alongside the active job tab, styled in the dashboard's light workspace aesthetic. Pairing happens inside the panel itself: enter the 6-character code from Settings and the connection status flips to a green dot naming the profile it fills as.

## Ambient job detection and live analysis

The content script reads every posting you browse — LinkedIn, Naukri, Wellfound, Greenhouse, Lever, Workday, Ashby, SmartRecruiters, Workable — extracting title, company, location, posted age and description, even on listing pages with no application form. The panel streams this context to POST /api/extension/analyze-session, which scores it against your verified evidence graph and answers honestly: a match badge (percent plus Strong/Moderate/Low-Fit label), a freshness badge distinguishing early-bird postings under 24h from stale or reposted ones, verified matched strengths, and the gaps you genuinely do not have evidence for. Low-fit postings hide the guided fill behind the honesty gate — the extension never helps you bluff.

## Pinterest-style pin to jobs board

One click on **Pin to Jobs Board** posts the posting to POST /api/jobs/pin, deduplicated by URL or title-and-company, so opportunities collect in your pipeline while you browse — no copy-pasting, no tab hoarding. The pin carries the live match score so the board stays sorted by real fit.

## Four-step guided fill walkthrough

**Walk Through Form Fill** starts a transparent checklist the user watches live: step 1 populates profile fields and links; step 2 attaches the tailored PDF through the native DataTransfer file channel; step 3 applies remembered screening answers from the memory bank — novel questions still offer inline save; step 4 is the amber human gate: the extension pauses, you review everything, and you press submit yourself. Always. The milestone for every step streams from the content script into the panel in real time.

### Canonical Indian & global screening fields

The semantic form mapper carries dedicated slots for the fields Indian and global portals ask most: **Current CTC** and **Expected CTC** map to distinct compensation slots (never conflated), **Notice Period** resolves select/radio/text variants, and **Work Authorization** understands radio-button phrasing. Values come from the canonical answers you save once in Profiles → Email & Answers. When a required field maps confidently but you have not saved a canonical answer yet, the pipeline refuses to submit empty — it surfaces the gap at the amber human gate, and the answer you type joins the memory bank for every future application.

## Session activity timeline

Every milestone — page scanned, job pinned, draft tailored, fill paused for review, submission confirmed — is written durably to the SQLite activity log and merged into the dashboard Activity timeline, so the complete audit of every form-fill session survives restarts and is inspectable in one place.

