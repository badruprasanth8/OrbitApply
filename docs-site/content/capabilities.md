---
title: "Dynamic AI capability system"
description: "How declarative YAML capabilities are routed, validated, and executed through Trust Shield."
---

The AI feature surface is organized as declarative YAML manifests under `capabilities/<lane>/`. Each manifest declares routing examples, positive and adversarial fixtures, evidence requirements, approval behavior, offline behavior, maturity, UI metadata, and the operation implemented by its lane module.

## Trust pipeline

1. Trust Shield input classification
2. Dynamic capability routing
3. Manifest/schema validation
4. Evidence-bound execution context
5. Typed tool or lane operation execution
6. Rule-engine output validation
7. Human approval gate when required
8. Audit/replay metadata

## Boundaries

Capabilities must not invent employers, metrics, skills, dates, citations, salary data, market data, or outcomes. They must not bypass CAPTCHA, OTP, portal terms, or human approval. Mutations execute through typed session-scoped tools rather than direct persistence writes. External side effects either require approval or return truthful guidance/status.

See the implementation contract in the repository at `docs/capability-system.md`.
