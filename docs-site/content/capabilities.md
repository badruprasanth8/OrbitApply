---
title: "Dynamic AI capability system"
description: "How declarative YAML capabilities are routed, validated, and executed through Trust Shield."
---

The AI feature surface is organized as declarative YAML manifests under `capabilities/<lane>/`, with dynamic routing taking precedence over legacy hard-coded fallback paths. Each manifest declares routing examples, positive and adversarial fixtures, evidence requirements, approval behavior, offline behavior, maturity, UI metadata, and the operation implemented by its lane module.


## Shipped catalog

The current catalog contains 120 validated capabilities across 12 lanes:

| Lane | Count | Primary boundary |
|---|---:|---|
| resume-design-layout | 10 | typed visual mutations only |
| resume-content-editorial | 10 | editorial transforms grounded in existing text |
| profile-evidence-graph | 10 | explicit user facts and evidence citations |
| ats-extraction-scoring | 10 | deterministic read-only analysis |
| job-discovery-market | 10 | real scan/directory evidence or honest degradation |
| tailoring-application-packet | 10 | attached-JD and verified-profile grounding |
| portal-form-automation | 10 | portal-state evidence, review, CAPTCHA/OTP pauses |
| interview-offer-communication | 10 | verified profile evidence and user-supplied offer context |
| workflow-lifecycle-tracking | 10 | durable checkpoint/audit state and approval gates |
| analytics-kpi-learning | 10 | local outcome/telemetry evidence only |
| privacy-security-data-control | 10 | local data boundary, redaction, export/purge review |
| copilot-platform-admin | 10 | registry/provider/session/platform introspection |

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
