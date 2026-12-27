# resume-scan Open Company Registry

Community-extensible registry of real employers and their direct ATS career
boards. The backend merges every valid JSON file in this directory into the
company directory at seed time — one file per company, named after the company
in lowercase-kebab-case.

## Contributing a company (PR-friendly)

Add a single `<company-slug>.json` file:

```json
{
  "name": "Acme Corp",
  "city": "Bengaluru",
  "country": "India",
  "industry": "SaaS",
  "size": "500-1000",
  "atsPortal": "greenhouse",
  "careersUrl": "https://boards.greenhouse.io/acme"
}
```

Rules:
- `name`, `city`, `country`, `careersUrl` are required; the rest optional but strongly encouraged.
- `careersUrl` must be a **real, direct careers/ATS board URL** — no aggregators, no placeholders.
- `atsPortal` one of: `greenhouse`, `lever`, `workday`, `smartrecruiters`, `ashby`, `taleo`, `icims`, `custom`.
- One company per file. Regional offices of the same company may be separate files only when they hire independently.
- Invalid files are skipped at load time with a warning — they never break seeding.

Run `npx vitest run server/employer-registry.test.ts` to validate your entry before submitting.
