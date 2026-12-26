---
title: "Source development setup"
description: "Contributor setup for building and testing resume-scan from source."
---

```bash
npm ci
npm run build
node server/index.mjs
npm run dev
```

Useful validation commands:

```bash
npx tsc --noEmit
npx vitest run
npm run validate:templates
```

Contributions must keep security gates intact. Do not silence tests, disable Trivy, weaken assertions, or hide failures behind type suppressions.
