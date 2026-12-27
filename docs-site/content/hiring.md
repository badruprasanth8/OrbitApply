---
title: "Hiring workspace"
description: "Local-first client, candidate, and resume-to-job-description workflows."
---

The Hiring workspace keeps employer-side data in a separate local SQLite database. It supports client and project organization, resume intake, duplicate review, vendor submissions, deterministic resume-to-JD matching with quoted evidence, shortlist exports, and an audit log. Scores reflect requirements found in stored resume text; they are not a hiring decision, and failed gates never reject a candidate automatically.

## Why this score — evidence-checked explanations

Every match can be explained in plain language for non-technical recruiters. The local AI model writes the explanation, and the trust shield verifies it before anything is shown:

- quoted evidence must appear verbatim in the resume text
- every number must come from the match inputs — nothing invented
- no skill may be discussed that the matcher did not evaluate
- claimed gaps must be requirements the matcher actually reported missing

If any check fails — or the model is offline — the workspace shows an exact rule-based explanation instead, clearly labeled. Explanations respect hide-names mode: names, emails, and phone numbers are redacted, while employment and certification dates are preserved. The explanation budget is tunable with `RESUMESCAN_EXPLAIN_TIMEOUT_MS` for slower or faster inference setups.

## KPI cockpit — infographics for a pinned JD

Pin a job description in the workspace header (up to four, remembered across restarts) and its KPI cockpit is one click away:

- **score distribution** across the whole candidate pool
- **requirement coverage** — how many candidates carry verbatim evidence for each requirement, so a weak pool is visibly different from an unrealistic JD
- **submission funnel** from received to placed
- **vendor quality** — volume versus average score per vendor
- **weekly submissions** trend

Every figure is an exact aggregate of matcher and pipeline records, drawn as dependency-free SVG with no chart library, fully offline. The cockpit scales: validated at 2,000 candidates and 20,000 match rows across ten requisitions, with keyset paging and full-text search answering in sub-millisecond time and cockpit aggregation in milliseconds.

The **AI pool narrative** reads the pool in plain language — but only after the trust shield checks every number and skill in it against the exact chart figures, including strongest/weakest ordering claims. Anything unverifiable degrades honestly to the rule-based facts, labeled as such.

[Read the complete Hiring workspace guide in the repository](https://github.com/badruprasanth8/resume-scan/blob/main/docs/hiring-workspace.md).
