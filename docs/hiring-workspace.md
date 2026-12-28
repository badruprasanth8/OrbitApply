# Hiring workspace

> **Model recommendation:** the evidence-checked AI narratives work with any Ollama-compatible model, but pool narratives at scale need a model that can follow ordering constraints. `qwen2.5:1.5b` is the recommended minimum for recruiter machines — the smaller `0.5b` often fails validation and falls back to exact rule-based facts (correct, but not AI-phrased).

Hiring is a local-first workspace for staffing and delivery teams. It stores clients, projects, teams, job descriptions (JDs), resumes, submissions, and audit events in a database separate from the My job search workspace.

## Open and switch workspaces

When no workspace choice is remembered, the chooser offers **My job search** and **Hiring**. Use the workspace switch in either header to move between them; the candidate workspace stays mounted while switching so unsaved editing state is not discarded. The selected Hiring page is remembered locally. The Hide names preference is also remembered and defaults to off.

If the Hiring status check says SQLite is unavailable, the app shows the server's reason instead of the Hiring pages. Hiring requires `better-sqlite3`; it does not fall back to the candidate workspace database or a JSON store.

## Pages

- **Overview** shows client, project, open-JD, opening, candidate, and submission counts. The duplicate-review card opens People → Possible duplicates; the stale-match card opens Matches.
- **Projects** organizes clients, their projects, teams, and JDs. Expand a project to add, rename, or archive teams and see the JD count.
- **JDs** creates and edits requisitions, including reviewed requirements and optional rate, location, work-authorisation, and availability gates.
- **People** accepts one or more PDF, DOCX, TXT, or supported image resumes. Each file is sent as its own request, with up to three uploads at once. Review possible duplicates before merging; the candidate drawer shows extracted text, facts, submissions, and best matching JDs.
- **Matches** runs deterministic matching for one JD, filters by gate, score, and submission, shows quoted evidence, and exports a shortlist.
- **Cockpit** is the KPI view for one pinned JD: score-distribution bars, requirement-coverage heatmap, submission funnel, vendor comparison, and a weekly trend — every figure an exact aggregate of matcher and pipeline records. Pin JDs from the Matches view or the cockpit itself (up to four, kept across restarts); pinned JDs stay in the header strip for one-click access from any page. The **Explain in plain language** button asks the local AI to read the pool; the trust shield verifies every number and skill against the exact chart figures — including strongest/weakest ordering — and anything unverifiable degrades honestly to the exact rule-based facts, labeled as such.
- **Vendors** manages vendor contacts and counts of their submissions and ownerships.
- **Audit log** lists the newest events, filters by entity type, and exports CSV.
- **Settings** shows the Hiring database path and privacy defaults, provides a typed confirmation to delete all Hiring data, and documents version 1 limits.

## Scores, evidence, and gates

The score is based only on reviewed JD requirements found in the candidate's current extracted resume text. Each `must` requirement has weight 3 and each `nice` requirement has weight 1:

```text
score = round(weight of found requirements / weight of all requirements × 100)
```

For example, a JD has three `must` requirements (React, TypeScript, Node.js) and one `nice` requirement (PostgreSQL), for a total weight of 10. A resume containing React, TypeScript, and Node.js but not PostgreSQL scores 90%. The UI lists PostgreSQL as not found. A found requirement can be expanded to show the exact source line and quote; the score does not claim proficiency or predict hiring success.

Gates are separate from the score. Rate is compared only when the candidate's owning submission has a rate with the same currency and period as the JD maximum. Work authorisation, location, and availability come from user-entered candidate facts, not resume parsing. For example, a USD 95/hour submission passes a USD 120/hour maximum; an explicitly entered `Remote` location passes a `Remote` gate. An absent or incomparable fact is `unknown`, not a pass. Any failed gate makes the overall gate status `fail`; otherwise an unknown gate makes it `unknown`, and all known passing gates produce `pass`.

Failed gates sort last; pass and unknown rank together by score, then candidate ID. A failed gate only changes its label and position. It never rejects or removes a person automatically. Matching uses no LLM or semantic re-ranking.

## Identity review and vendor ownership

An exact repeat of the same source bytes is detected by SHA-256. A resume is attached automatically only when a contact signal (email or phone) and the candidate name agree. A matching contact with a different name, or a matching name without a contact signal, becomes a **Possible duplicate** review item; it does not silently merge two people. **Merge records** moves the source candidate's documents and submissions to the target candidate, resolves collisions, retains the older owner for a JD, and deletes the source candidate. **Keep separate** clears the review marker without merging.

For each candidate/JD pair, the first submission owns the candidate. Later vendor submissions remain visible but are not the owner. Changing ownership requires a reason, stores that reason on the submission, and records only its length in the audit event. Submission stages are editable and can move between any supported stage.

## Local data, privacy, and deletion

The Hiring database is `hiring.db` under `ORBIT_DATA_DIR` (the default data directory is used when the variable is unset). Hiring does not write to `orbit-state.db`. Original resume file bytes are not retained: the extracted text and a SHA-256 of the source bytes are stored. File names are retained on document records for the local user's reference.

Audit details record identifiers, action names, and changed field names, not candidate names, email addresses, phone numbers, or uploaded file names. A reason for changing vendor ownership is kept on the submission row, not copied into audit details.

In Settings, type `PURGE` to delete the Hiring database and recreate an empty one. In a candidate drawer, type `PURGE` to delete that candidate's documents, submissions, and matches. These actions are permanent.

## API reference

The local API is under `/api/hiring`. List endpoints use keyset cursors where applicable; `limit` is at most 100. Every request uses the existing local Host and Origin guards.

| Method and path | Input / purpose |
|---|---|
| `GET /api/hiring/status` | Database availability, reason, path, and schema version |
| `GET /api/hiring/clients` | Search with `q`, `cursor`, `limit`, and `includeArchived=1` |
| `POST /api/hiring/clients` | `{ name }` |
| `PATCH /api/hiring/clients/:id` | `{ name?, archived? }` |
| `GET /api/hiring/projects` | Filter by `clientId`, `status`, `q`, `cursor`, and `includeArchived` |
| `POST /api/hiring/projects` | `{ clientId, name, status?, location? }` |
| `PATCH /api/hiring/projects/:id` | Update project fields or `{ archived }` |
| `GET /api/hiring/teams` | Filter by `projectId`, `q`, `cursor`, and `includeArchived` |
| `POST /api/hiring/teams` | `{ projectId, name, leadName? }` |
| `PATCH /api/hiring/teams/:id` | Update team fields or `{ archived }` |
| `GET /api/hiring/vendors` | Search and page vendor records; includes submission and owner counts |
| `POST /api/hiring/vendors` | `{ name, contactName?, contactEmail? }` |
| `PATCH /api/hiring/vendors/:id` | Update vendor fields or `{ archived }` |
| `GET /api/hiring/requisitions` | Filter by `projectId`, `teamId`, `status`, and `q` |
| `GET /api/hiring/requisitions/:id` | Full requisition with parsed requirements and gates |
| `POST /api/hiring/requisitions` | `{ projectId, teamId?, title, jdText, openings? }`; returns suggested requirements |
| `PATCH /api/hiring/requisitions/:id` | Update title, JD text, openings, status, requirements, gates, or team |
| `POST /api/hiring/documents` | One file per request: `{ fileName, base64, vendorId?, requisitionId?, rate?, expiresInDays?, expiresAt? }` — expiry makes the resume temporary: once past, it drops out of matching, search and exports until extended |
| `PATCH /api/hiring/documents/:id` | Extend or clear a resume's expiry: `{ extendDays }` or `{ expiresAt }` (ISO date, or `null` for never) |
| `GET /api/hiring/duplicates` | List possible-duplicate review items |
| `POST /api/hiring/duplicates/:documentId/merge` | No body; merges the new candidate into the suggested match |
| `POST /api/hiring/duplicates/:documentId/keep` | Keep candidates separate and clear the review item |
| `POST /api/hiring/submissions` | `{ candidateId, requisitionId, vendorId?, rate? }` |
| `PATCH /api/hiring/submissions/:id` | `{ stage?, rate? }` |
| `POST /api/hiring/submissions/:id/make-owner` | `{ reason }` (1–300 characters) |
| `GET /api/hiring/candidates/:id/submissions` | Candidate submissions with JD and vendor names |
| `GET /api/hiring/candidates/:id/best-jds` | Top 20 open or draft JDs for the candidate |
| `POST /api/hiring/requisitions/:id/match` | Recompute stale or missing match rows for a JD |
| `GET /api/hiring/requisitions/:id/matches` | Filter by `gate`, `minScore`, `submittedOnly`, `vendorId`, `stage`; keyset `cursor` and `limit` |
| `GET /api/hiring/candidates` | Search with `q` (resume text, name, email), filter by `vendorId`, and page with `cursor` Supports `sort=name\|newest\|oldest`, `uploadedAfter`/`uploadedBefore` (dates), `expired=1` and `includeExpired=1` |
| `GET /api/hiring/candidates/:id` | Candidate facts, extracted documents, and submissions |
| `PATCH /api/hiring/candidates/:id` | Update `displayName`, `email`, `facts`, or `archived` |
| `DELETE /api/hiring/candidates/:id` | `{ confirm: "PURGE" }` |
| `POST /api/hiring/purge-all` | `{ confirm: "PURGE" }`; deletes and recreates `hiring.db` |
| `GET /api/hiring/requisitions/:id/shortlist.csv` | CSV export; `hideNames=1` redacts candidate names and contact details in evidence |
| `GET /api/hiring/audit` | Filter by `entityType`; keyset `cursor` and `limit` |
| `GET /api/hiring/audit.csv` | Audit events as CSV, optionally filtered by `entityType` |
| `GET /api/hiring/overview` | Counts for clients, projects, JDs, candidates, submissions, duplicates, and stale matches |

Validation errors are JSON responses. Missing resources return 404; duplicate submissions return 409; unsupported or unextractable files return 422; unavailable SQLite returns 503.

## Version 1 limits

- No LLM or semantic re-ranking.
- No multi-user accounts or roles.
- No email inbox, vendor-portal intake, or ZIP intake.
- No bias or adverse-impact reports; demographic data is not collected.
- Location, work authorisation, availability, and rate are entered by the user, not parsed from resume text.
