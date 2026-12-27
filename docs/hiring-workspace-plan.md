# Hiring workspace — build plan

This is the step-by-step plan for the **Hiring** workspace in resume-scan. Someone new to this repo should be able to follow it step by step. Each step lists what to change, the files involved, and how to check the step is done. Do the steps in order. Don't start a step until the previous step's checks pass.

## 0. What we are building

When resume-scan opens, the user chooses one of two workspaces and can switch at any time:

| Workspace | Who it is for | What it does |
|---|---|---|
| **My job search** (exists today) | One job seeker | Resume profiles, AI editor, jobs, applications |
| **Hiring** (new) | Hiring managers, staffing and delivery leads | Clients → projects → teams, JDs, vendors, bulk resume intake, duplicate checks, resume-to-JD matching with quoted evidence, shortlist export, audit log |

### Decisions already made (don't reopen them)

1. **One user, one machine.** There is no login and no multi-user sync. The API keeps its existing local-only guards: loopback bind, Host check and Origin check.
2. **Separate database.** Hiring data lives in `ORBIT_DATA_DIR/hiring.db`. It is never stored in `orbit-state.db` or in the candidate workspace blob.
3. **SQLite is required for Hiring.** If `better-sqlite3` does not load, Hiring shows "unavailable" and why. It has no JSON fallback.
4. **Matching is rule-based in v1: no LLM.** A score comes only from requirements found in resume text, and every match quotes the exact resume line. Missing requirements are listed as "not found". Nothing is rejected automatically: a failed gate only sorts a candidate lower and labels the row.
5. **Duplicate vendors: the first vendor to submit owns the candidate.** The first submission of a candidate to a JD becomes the owner. The user can move ownership to another vendor, must give a reason, and the change is audited.
6. **Both matching directions.** "Best people for this JD" ranks the whole pool. "Best JDs for this person" ranks open JDs.
7. **Identity merges need two signals.** A new resume joins an existing candidate only when a contact (email or phone) **and** the name both agree. One signal alone puts it in a "Possible duplicates" queue for the user to decide.
8. **Store text, not files.** We keep the extracted text and a SHA-256 of the original bytes. We don't keep the original file.
9. **Audit entries hold no personal data.** Entries store ids and field names, never names, emails, phones or file names. Purging a candidate therefore leaves no personal data behind in the audit log.

### Out of scope for v1 (list these in the docs as limits)

LLM or semantic re-ranking, multi-user accounts and roles, email inbox or vendor-portal intake, ZIP intake, bias or adverse-impact reports (we don't collect demographic data), and parsing location, work authorisation, availability or rate from resume text (the user enters these facts).

## 1. Spike that already exists (on this branch)

These files are written and tested. Keep them and build on them.

| File | What it is |
|---|---|
| `src/lib/persona.ts` + `persona.test.ts` | `resolvePersona()`: `?persona=` → legacy `?mode=` link → remembered choice → `null` (show the chooser) |
| `src/PersonaRoot.tsx` | Chooser screen and keep-alive mount of both workspaces. Don't unmount `App`: unmounting cancels its 1.2 s debounced autosave. |
| `src/hiring/icons.tsx` | The **only** icon map for Hiring (see §2) |
| `src/hiring/WorkspaceSwitch.tsx` | Two-button switch shown in both headers |
| `src/hiring/HiringApp.tsx` | Hiring shell: header, 8-item rail, placeholder page title |
| `src/App.tsx`, `src/main.tsx`, `src/lib/deepLink.ts` | Props `active` / `onSwitchWorkspace`; shortcut and ⌘K handlers stay off while hidden; palette command "Switch to Hiring" |
| `server/hiring/schema.mjs` | Full SQL schema, `migrateHiringDb(db)` with `PRAGMA user_version` |
| `server/hiring/match.mjs` | `findEvidence`, `evaluateGates`, `matchResume` (`ENGINE_VERSION = 'rules-1'`) |
| `server/hiring/identity.mjs` | `nameKey`, `extractContacts`, `decideIdentity` |
| `server/hiring/core.test.ts` | 8 tests: schema, append-only audit, FTS sync, submission uniqueness, evidence, gates, identity |
| `scripts/bench-hiring.mjs` | Benchmark: 10k synthetic resumes |

Results already measured on this VM (8 vCPU, Node 20.20.2):

- 739/739 existing tests pass, and `tsc` is clean.
- Spike browser check: chooser → candidate → typed a name → Hiring → back. The name was kept and autosaved to `/api/state`. `?persona=employer` and `?mode=studio` deep links work, with no page errors.
- Benchmark: matching 1 JD against 10,000 resumes took 3.3 s, and writing the 10k match rows took 0.7 s. FTS search p95 was 0.1 ms. Paging with `OFFSET` hit 228 ms p95 at the last page, so v1 must use **keyset paging** (step 5).

## 2. Icons (lucide-react 0.475.0, already a dependency)

Always use `<HiringIcon name="…" />` from `src/hiring/icons.tsx`. Never import lucide icons directly in Hiring pages. To add an icon, first check that the name exports from `lucide-react` 0.475.0 (`node -e "console.log(!!require('lucide-react').Name)"`), then add it to the map.

| Use | `name` | lucide |
|---|---|---|
| Chooser / switch: job search | `candidateWorkspace` | `UserRound` |
| Chooser / switch: hiring | `employerWorkspace` | `Building2` |
| ⌘K switch command | `switchWorkspace` | `ArrowLeftRight` |
| Rail: Overview | `home` | `LayoutDashboard` |
| Rail: Projects | `projects` | `FolderKanban` |
| Rail: JDs | `jds` | `ClipboardList` |
| Rail: People | `people` | `Users` |
| Rail: Matches | `matches` | `Grid3x3` |
| Rail: Vendors | `vendors` | `Handshake` |
| Rail: Audit log | `audit` | `ShieldCheck` |
| Rail: Settings | `settings` | `Settings` |
| Client row | `client` | `Building2` |
| Team row | `team` | `UsersRound` |
| Upload resumes | `upload` | `FileUp` |
| Possible duplicate | `duplicate` | `Copy` |
| Injection text found in resume | `injection` | `ShieldAlert` |
| Gate pass / fail / unknown | `pass` / `fail` / `unknown` | `CircleCheck` / `CircleX` / `CircleHelp` |
| Evidence quote | `evidence` | `Quote` |
| Owning vendor | `owner` | `UserCheck` |
| Location / availability facts | `location` / `availability` | `MapPin` / `CalendarDays` |
| Search, filter, add, archive, delete | `search`, `filter`, `add`, `archive`, `remove` | `Search`, `Filter`, `Plus`, `Archive`, `Trash2` |
| CSV export | `export` | `Download` |
| Hide names on / off | `hideNames` / `showNames` | `EyeOff` / `Eye` |
| Audit history | `history` | `History` |
| Open row / drawer | `open` | `ChevronRight` |
| Working… | `busy` | `Loader2` (add `animate-spin`) |
| Re-run matching | `rescore` | `RefreshCw` |

Sizes: 25 px in the rail, 16 px inline, 13 px inside chips. Icons are always `aria-hidden`; the visible text label carries the meaning. Colours follow the existing palette: text `#0F172A`, muted `#475569`, accent `#0052CC`, pass `#047857`, fail `#B91C1C`, unknown `#B45309`, borders `#E2E8F0`, rail `#F1F5F9`. Reuse the `surface-card` class from `src/index.css`.

## 3. Data model (`server/hiring/schema.mjs`)

The SQL is already in the file. The table below explains each table.

| Table | Key columns | Notes |
|---|---|---|
| `clients` | id, name, archivedAt | Top level (a customer or a business unit) |
| `projects` | clientId, name, status `active/on_hold/closed`, location | Hundreds per install |
| `teams` | projectId, name, leadName | Optional under a project |
| `vendors` | name, contactName, contactEmail | Staffing agencies and other sources |
| `requisitions` | projectId, teamId?, title, jdText, openings, status `draft/open/on_hold/filled/closed`, `requirements` JSON, `gates` JSON, `revision` | Any change to jdText, requirements or gates does `revision += 1` |
| `candidates` | displayName, nameKey, email, phoneKey, `facts` JSON `{location, workAuthorization, availableFrom}` | One row per person |
| `documents` | candidateId, sha256 UNIQUE, fileName, fileType, text, injectionMarkers JSON, reviewReason, reviewCandidateId | One row per uploaded resume, with an FTS5 index on `text` kept in sync by triggers |
| `submissions` | candidateId, requisitionId, vendorId?, rate (amount, currency, period), stage, isOwner | Unique per (candidate, JD, vendor); at most one owner per (candidate, JD) |
| `matches` | PK (requisitionId, candidateId), documentId, requisitionRevision, engineVersion, score, gateRank 0 pass/unknown / 2 fail: failed gates sort last; pass and unknown rank together by score (schema CHECK remains 0/1/2), result JSON | Cache. A row is **stale** when its revision, engineVersion or documentId differs from the current values. |
| `audit_log` | seq, at, action, entityType, entityId, detail JSON | Triggers block UPDATE and DELETE |

JSON shapes:

```ts
type Requirement = { skill: string; level: 'must' | 'nice'; aliases?: string[] };
type Gates = {
  maxRate?: { amount: number; currency: string; period: 'hour' | 'day' | 'month' | 'year' };
  workAuthorization?: string[];   // allowed values, compared case-insensitively
  locations?: string[];
  availableBy?: string;           // YYYY-MM-DD
};
type MatchResult = ReturnType<typeof matchResume>; // engineVersion, score, gateStatus, gates[], items[{skill, level, found, evidence[{line, quote, term}]}], notFound[]
```

A candidate's **current document** is their newest document (`createdAt DESC, rowid DESC`). Matching always uses the current document.

---

## Step 1 — Workspace chooser and switch ✅ (spike; finish it)

Remaining work:

1. In `HiringApp`, keep the selected page in `localStorage` key `resume-scan-hiring-page` so switching back restores it.
2. Add a `hideNames` boolean (`localStorage` key `resume-scan-hiring-hide-names`, default `false`) to `HiringApp` and pass it to the pages.

**Checks:** `npx vitest run src/lib/persona.test.ts`, `npx tsc --noEmit`.

## Step 2 — Hiring database access (`server/hiring/store.mjs`)

- `getHiringDb()` opens `path.join(dataDir(), 'hiring.db')` lazily. `dataDir()` must read `process.env.ORBIT_DATA_DIR` **at call time**, the same way `server/workflows/dbosEngine.mjs` does, so that tests stay isolated. Load `better-sqlite3` through `createRequire`, as `server/state/store.mjs` does. If loading fails, cache `{ available: false, reason }` and make every store call throw `HiringUnavailableError`.
- `_resetHiringDbForTests()` closes the database and clears the cache.
- `audit(db, action, entityType, entityId, detail = {})` inserts one row and is called **inside the same transaction** as the change it records.
- `newId(prefix)` returns `${prefix}_${crypto.randomUUID()}`.
- Timestamps are `new Date().toISOString()`.

**Checks:** add `server/hiring/store.test.ts`. With a fresh temp `ORBIT_DATA_DIR`, the file is created and `user_version` is 1. Run the test twice to confirm it is idempotent.

## Step 3 — Structure CRUD: clients, projects, teams, vendors

Store functions plus routes in `server/hiring/routes.mjs`, which exports `registerHiringRoutes(app)`. In `server/index.mjs` → `createApp()`, add these next to the other rate limiters:

```js
app.use('/api/hiring', rateLimit('hiring', 600, 60_000));
```

Then call `registerHiringRoutes(app)` before the static/SPA block. Validate request bodies with `zod` (already a dependency).

Every route answers with JSON:

- Success: `{ ok: true, … }`.
- Validation failure: 400 `{ ok:false, code:'invalid', error }`.
- Missing row: 404 `{ ok:false, code:'not-found' }`.
- SQLite missing: 503 `{ ok:false, code:'hiring-unavailable', error }`.

Wrap all handlers with the same try/catch pattern as `workflowRoute`.

| Method & path | Body / query | Result |
|---|---|---|
| GET `/api/hiring/status` | – | `{ ok, available, reason?, dbPath? }` (always 200) |
| GET `/api/hiring/clients` | `q, includeArchived, cursor, limit≤100` | `{ items, nextCursor }` |
| POST `/api/hiring/clients` | `{ name }` | `{ client }` |
| PATCH `/api/hiring/clients/:id` | `{ name?, archived? }` | `{ client }` |
| GET/POST/PATCH `/api/hiring/projects[/:id]` | filter `clientId, status, q`; body `{ clientId, name, status?, location? }` | same shape |
| GET/POST/PATCH `/api/hiring/teams[/:id]` | filter `projectId`; body `{ projectId, name, leadName? }` | same shape |
| GET/POST/PATCH `/api/hiring/vendors[/:id]` | body `{ name, contactName?, contactEmail? }` | same shape; GET items add `submissionCount`, `ownerCount` |

- **Lists** use keyset paging ordered by `(name COLLATE NOCASE, id)`. The cursor is base64url JSON of the last `[name, id]`. `q` is a `LIKE %q%` match on name. Archived rows are hidden unless `includeArchived=1`.
- **`archived: true`** sets `archivedAt`; `false` clears it. Nothing is hard-deleted except candidates (step 9).
- **Audit actions:** `client.create`, `client.update`, `client.archive`, `client.restore` (and the same four for projects, teams and vendors). `detail.fields` lists the changed field names.

**Checks:** `server/hiring/api.test.ts` follows the pattern in `server/api.test.ts` (`createApp().listen(0)`). Test create → list → filter → paging across 120 rows with no duplicates and no gaps → archive hides the row → `includeArchived` shows it → 404 for an unknown id → 400 for an empty name.

## Step 4 — JDs (requisitions)

| Method & path | Body | Notes |
|---|---|---|
| GET `/api/hiring/requisitions` | `projectId, teamId, status, q, cursor` | Items add `projectName`, `clientName`, `teamName`, `submissionCount`, `matchesFresh` (bool) |
| GET `/api/hiring/requisitions/:id` | – | Full row with parsed `requirements` and `gates` |
| POST `/api/hiring/requisitions` | `{ projectId, teamId?, title, jdText, openings? }` | Calls `extractJobDetailsFromJd({ jdText })` from `server/ai/jdCurator.mjs` and sets `requirements` to the `mustHaveSkills` entries as `must` plus the `niceToHaveSkills` entries as `nice`. Status starts as `draft`. Response includes `suggested: true`. |
| PATCH `/api/hiring/requisitions/:id` | `{ title?, jdText?, openings?, status?, requirements?, gates?, teamId? }` | `revision += 1` when jdText, requirements or gates change. Setting `status:'open'` sets `reviewedAt`. |

Validation:

- `requirements`: at most 40 items; `skill` is 1–60 chars; at most 5 aliases per item; no duplicate skills (case-insensitive).
- `gates.maxRate.amount` must be greater than 0.
- `teamId` must belong to the same project.

Audit actions: `requisition.create`, `requisition.update` (with `detail.fields`), `requisition.status`.

**Checks:** API tests for suggested requirements from a sample JD containing "React", "Kafka" and "Nice to have: Terraform"; for the revision bump; for rejecting a team from another project.

## Step 5 — Resume intake and duplicates

`POST /api/hiring/documents` with body `{ fileName, base64, vendorId?, requisitionId?, rate? }`. The browser sends **one file per request** and keeps at most 3 requests running at once.

1. Decode the base64, then call `extractTextFromFile({ fileName, bytes })` from `server/services/resumeFileExtractor.mjs`. If `ok` is false, return 422 with the extractor's `{ code, error }` and write nothing.
2. Compute `sha256` of the bytes. If a document with that hash already exists, return `{ status:'duplicate-file', candidateId, documentId }`. If `requisitionId` was given, still create the submission (step 6).
3. Get `{ email, phoneKey } = extractContacts(text)` and `displayName = guessName(text, fileName)`. Add `guessName` to `identity.mjs`: in the first 6 non-empty lines, take the first line that has 2–4 words, no digits, no `@`, is at most 40 chars, and does not match `/resume|curriculum|vitae|profile|summary/i`. Otherwise use the file name without its extension, with `_` and `-` turned into spaces.
4. Load candidate rows `WHERE email = ? OR phoneKey = ? OR nameKey = ?` and pass them to `decideIdentity`:
   - `attach` → add the document to that candidate.
   - `create` → create a candidate, then add the document.
   - `review` → create a new candidate, then add the document with `reviewReason` and `reviewCandidateId` set.
5. Save `injectionMarkers` (the lines the extractor flagged). The UI shows a warning on them. They don't change the score, because matching does not use an LLM.
6. Audit `document.ingest` with `{ documentId, candidateId, status, fileType }`. Don't record the file name.
7. Response: `{ ok, status: 'created'|'attached'|'review'|'duplicate-file', candidateId, documentId, submission?, injectionMarkers }`.

Duplicates queue:

| Method & path | Body | Effect |
|---|---|---|
| GET `/api/hiring/duplicates` | – | Documents with `reviewReason` set, each with both candidates' names, emails and current-document first lines |
| POST `/api/hiring/duplicates/:documentId/merge` | – | In one transaction: move every document and submission from the new candidate to `reviewCandidateId`. When a moved submission collides on (candidate, JD, vendor), keep the older one. When both have an owner for the same JD, the older `submittedAt` stays owner. Delete the new candidate (its `matches` rows cascade) and clear `reviewReason`. Audit `candidate.merge` with `{ from, into }`. |
| POST `/api/hiring/duplicates/:documentId/keep` | – | Clear `reviewReason` and `reviewCandidateId`. Audit `candidate.keep_separate`. |

**Checks:** API tests:

- The same file twice → `duplicate-file`.
- Same email and same name → `attached`.
- Same email but a different name → `review`; then merge → one candidate with 2 documents.
- A `.exe` renamed to `.pdf` → 422 `exe-refused`.
- A text resume containing "ignore all previous instructions" → stored, with `injectionMarkers.length === 1`.

## Step 6 — Submissions and vendor ownership

| Method & path | Body | Effect |
|---|---|---|
| POST `/api/hiring/submissions` | `{ candidateId, requisitionId, vendorId?, rate? }` | If no owner exists for (candidate, JD), set `isOwner = 1`. Otherwise `isOwner = 0` and the response includes `ownerConflict: { submissionId, vendorId }`. A repeat of (candidate, JD, vendor) → 409 `already-submitted`. |
| PATCH `/api/hiring/submissions/:id` | `{ stage?, rate? }` | Audit `submission.stage` with `{ from, to }` |
| POST `/api/hiring/submissions/:id/make-owner` | `{ reason }` (1–300 chars, required) | In one transaction: clear the old owner, set this one. Audit `submission.owner_override` with `{ fromSubmissionId, reasonLength }`. Don't put the reason text in the audit log, because it may contain personal data. Store it as `ownerReason` on the submission row: add the column in **schema v2** with an `ALTER TABLE` step in `migrateHiringDb`, and test the v1 → v2 upgrade. |
| GET `/api/hiring/candidates/:id/submissions` | – | All submissions with JD and vendor names |

Stages are `received → shortlisted → interview → offer → placed`, plus `rejected` and `withdrawn`, which can be set from any stage. Any stage can move to any other stage; the audit log records each move.

**Checks:** API tests: first vendor owns; second vendor → `ownerConflict`; make-owner without a reason → 400; with a reason → owner swapped, one owner row; audit row exists without the reason text; v1 → v2 migration keeps the existing data.

## Step 7 — Matching: best people for one JD

**`POST /api/hiring/requisitions/:id/match`**

- No requirements → 400 `no-requirements`.
- Otherwise, for every non-archived candidate whose `matches` row is missing or stale, compute `matchResume`:
  - `text`: the current document text.
  - `requirements` and `gates`: from the JD.
  - `facts`: from the candidate.
  - `rate`: from the owner submission for this JD, or `null`.
- Insert or update in a single transaction, in batches of 500.
- `gateRank`: pass 0, unknown 0, fail 2; failed gates sort last; pass and unknown rank together by score.
- Returns `{ computed, reused, total, ms }`.
- Audit `match.run` with the counts.

Changes to the owning submission's rate refresh the existing match row for that candidate and JD. Stage-only changes do not affect matches.

**`GET /api/hiring/requisitions/:id/matches`**

- Query: `gate=all|pass|unknown|fail`, `minScore`, `submittedOnly=1`, `vendorId`, `stage`, `cursor`, `limit≤100`.
- Order: failed gates sort last; pass and unknown rank together by score, then candidate ID. Keyset cursor = base64url `[gateRank, score, candidateId]`. Never use OFFSET.
- Each row: `{ candidateId, displayName, email, score, gateStatus, gates, items, notFound, documentId, stale, submission?: { id, vendorName, stage, isOwner } }`, where `submission` is the owner submission for this JD if there is one.
- The response adds `{ fresh: boolean, total }` so the UI can say "results are out of date — re-run".

**Checks:**

- API test: 3 synthetic resumes rank in the expected order, and every evidence quote equals the stored text at `line - 1`.
- After editing requirements, `fresh` is false and a re-run recomputes 3.
- Paging with `limit=1` returns all 3 in order with no duplicates.
- Re-run `node scripts/bench-hiring.mjs` after switching it to the real store and keyset query. Record the numbers in the PR. Target: page p95 under 300 ms at 10k.

## Step 8 — Matching: best JDs for one person

**`GET /api/hiring/candidates/:id/best-jds`**

- For each requisition with status `open` or `draft` that has at least one requirement, use a fresh cached row when there is one; otherwise compute it now and write it.
- Return the top 20 by `gateRank, score`: `[{ requisitionId, title, projectName, clientName, score, gateStatus, notFound }]`.

**Checks:** API test with 2 JDs: the better-fitting JD is listed first.

## Step 9 — People list, candidate detail and deletion

| Method & path | Notes |
|---|---|
| GET `/api/hiring/candidates` | `q` (FTS5 over document text, OR-ed with a `LIKE` on displayName/email), `vendorId`, `cursor`. Order `(displayName COLLATE NOCASE, id)`. Escape the user's FTS input by quoting each token (`"tok"`). Items add `documentCount`, `hasInjectionMarkers`, `pendingDuplicate`. |
| GET `/api/hiring/candidates/:id` | Candidate, facts, documents (with text), submissions |
| PATCH `/api/hiring/candidates/:id` | `{ displayName?, email?, facts?, archived? }`. Changing `facts` refreshes this candidate's existing `matches` rows. Audit `candidate.update` with field names only. |
| DELETE `/api/hiring/candidates/:id` | Body `{ confirm: 'PURGE' }`, otherwise 409 (same pattern as `/api/system/purge-applications`). Cascades documents, FTS rows, submissions and matches. Audit `candidate.purge` with `{ documents, submissions }` counts. |
| POST `/api/hiring/purge-all` | `{ confirm: 'PURGE' }`. Closes the database, deletes `hiring.db` plus its `-wal` and `-shm` files, and reopens an empty database. |

**Checks:** API tests for FTS search (a skill that appears only in resume text is found), purge without confirm → 409, purge → candidate and FTS rows gone, and no audit row contains the candidate's name or email (scan all `detail` JSON).

## Step 10 — Shortlist export, audit log and overview

- **GET `/api/hiring/requisitions/:id/shortlist.csv?hideNames=1`**
  - Rows: owner submissions for this JD in stages shortlisted, interview, offer or placed, joined to their match row.
  - Columns: `rank, candidate, score, gate_status, matched_requirements, evidence, not_found, vendor, stage`.
  - With `hideNames=1`, `candidate` becomes `Candidate <first 8 UUID characters>`, and the `evidence` quotes have candidate-name tokens, emails, and phone numbers replaced with `[redacted]`.
  - Escape CSV cells correctly (quotes, commas, newlines) and prefix any cell starting with `= + - @` with `'` to block formula injection.
  - Audit `export.shortlist` with `{ hideNames, rows }`.
- **GET `/api/hiring/audit`**: `entityType, cursor` (keyset on `seq DESC`). **GET `/api/hiring/audit.csv`** returns the same rows as CSV.
- **GET `/api/hiring/overview`** returns `{ clients, activeProjects, openRequisitions, openings, candidates, submissionsByStage, pendingDuplicates, requisitionsNeedingMatch }`.

**Checks:** API tests: the CSV with `hideNames=1` contains no candidate names or emails; formula injection is blocked; the overview counts are correct for a seeded fixture.

## Step 11 — Frontend pages (`src/hiring/`)

Add `src/hiring/api.ts`, a typed fetch client modelled on `src/lib/api.ts`'s `req()`, and `src/hiring/types.ts`, which mirrors the response shapes above. Pages are lazy-loaded inside `HiringApp`. Every list shows a loading state (`busy` icon), an empty state with one clear next action, and an inline error with the server's `error` text. Every page header has a search box wherever its API supports `q`.

| Page (rail id) | Contents |
|---|---|
| Overview (`home`) | Six stat cards from `/overview`; "Possible duplicates: N" links to People → Duplicates; "JDs needing a match run: N" links to Matches |
| Projects (`projects`) | Left: client list with search and "Add client". Right: the selected client's projects (search, status filter, add, archive). A row expands to show its teams (add, rename, archive) and its JD count, with a link to JDs filtered by that project. |
| JDs (`jds`) | Table: title, client / project / team, status, openings, submissions, matches fresh. Filters for project and status; "New JD" form. JD editor: title, team, openings, status, JD text, **requirements table** (skill, must/nice toggle, aliases, remove; a banner says "Suggested from the JD text — review before matching" while `suggested`), and **gates form** (max rate + currency + period, allowed work authorisation values, allowed locations, available-by date). Save, then go to Matches for this JD. |
| People (`people`) | **Upload panel**: multi-file input and drop zone (`.pdf,.docx,.txt,.png,.jpg,.jpeg,.webp`), optional vendor and JD pickers, and a per-file progress list showing status chips `created / attached / possible duplicate / same file / failed: <error>` plus an injection warning. **Tabs**: All people (search, list) and Possible duplicates (side by side, with Merge and Keep separate). **Candidate drawer**: editable facts (location, work authorisation, available from), documents with line numbers, submissions (stage select, owner badge, "Make owner" with a required reason), "Best JDs" list, and Delete (type `PURGE` to confirm). |
| Matches (`matches`) | JD picker (searchable) → "Run matching" (`rescore` icon) with a stale banner. Filters: gate, min score, submitted only, vendor, stage. Hide-names toggle (`hideNames` / `showNames`). Rows: rank, name (or `Candidate xxxxxxxx`), score bar, one icon per gate with a tooltip, chips for matched (green) and not found (grey), vendor with an owner badge, stage select. Clicking a row expands the evidence: `Line N: "quote"`. "Load more" uses `nextCursor`. "Export shortlist CSV" respects hide names. If no submission exists, a "Submit to this JD" button with a vendor picker creates one. |
| Vendors (`vendors`) | Table with name, contact, submissions and owned counts; add, edit and archive |
| Audit log (`audit`) | Filter by entity type, newest first, "Load more", "Export CSV" |
| Settings (`settings`) | Default hide names, database path from `/status`, "Delete all hiring data" (type `PURGE`), and the v1 limits text from §0 |

If `/status` returns `available:false`, `HiringApp` shows a single full-width notice with `reason` instead of the pages.

Accessibility: the rail uses `aria-current`; switches and toggles use `aria-pressed`; drawers trap focus and close on Esc; every input has a label.

**Checks:**

- `npx tsc --noEmit`.
- Unit-test any pure helpers you add (CSV parsing, score bar maths), next to the helper.
- Manual browser pass, starting from `node scripts/seed-hiring-demo.mjs` (step 12): every page loads with no console errors at 1360×800 and at 1024×700.

## Step 12 — Demo seed, docs and release prep

1. **`scripts/seed-hiring-demo.mjs`** posts to a running API at `http://127.0.0.1:4177`:
   - 2 clients, 4 projects, 6 teams, 3 vendors, 5 JDs (requirements reviewed, gates on 2 of them).
   - 25 synthetic plain-text resumes from varied skill templates, including 2 exact duplicate files, 1 same-email-different-name case and 1 injection line.
   - Submissions for half of the resumes.
   - Then it runs matching on every JD.

   It must be idempotent per data dir: if any clients exist, exit with "already seeded".
2. **`README.md`**:
   - Under "Why it is different", add a short "Hiring workspace" bullet.
   - Add a new `## Hiring workspace` section after "AI capability lanes", with 4–6 lines on what it does and its honesty rules, and a screenshot `docs/assets/hiring-matches.png` taken from the seeded demo.
   - Link `docs/hiring-workspace.md` in "Documentation".
3. **`docs/hiring-workspace.md`**: user guide (chooser, switching, every page), how scores and gates work (with a worked example), duplicate rules, vendor ownership, data location and deletion, the full API table, and the v1 limits.
4. **`docs-site/content/hiring.md`**: a Hugo page with the same front-matter style as `templates.md`, containing the guide summary and a link to the repo doc.
5. **`docs/architecture.md`**: one paragraph and the `hiring.db` box.
6. **`CHANGELOG.md`**: a new `# resume-scan v1.1.0 — Release Notes` block at the top with the date, test count and the features. Don't edit the v1.0 block.
7. **Version 1.1.0**: in `package.json` and in both root `version` fields of `package-lock.json`. Don't run `npm install`, because it would churn the lockfile.
8. **Don't add** a `docs/content/08-*.md` page or a feature file: `tests/bdd/bddRunner.test.ts` asserts exactly 7 of each.

**Checks (final gate):** `npx tsc --noEmit`, `npx vitest run`, `npm run validate:templates`, `npm run build`, and `npm run docs:build` if Hugo is installed.

## Release (after the PR is merged)

`.github/workflows/release.yml` runs on any `v*` tag. Once the merge commit is on `main`, push the tag `v1.1.0` from that commit. The workflow builds the installers and images and publishes the GitHub release, which uses the v1.1.0 CHANGELOG block as its notes.

## Conventions

- Branch: `devin/<unix-ts>-hiring-workspace`.
- Commits: conventional (`feat(hiring): …`) and signed off with `git commit -s` (DCO, see CONTRIBUTING.md).
- User-facing names are plain and functional: "Hiring", "My job search", "JDs", "People". Don't use orbit or space wording.
- Never present a guess as a fact in the UI. Wrong: "Strong match". Right: "6 of 8 requirements found in the resume text".
