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

[Read the complete Hiring workspace guide in the repository](https://github.com/badruprasanth8/resume-scan/blob/main/docs/hiring-workspace.md).
