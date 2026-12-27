# System Architecture

resume-scan is four cooperating modules, each independently inspectable and extensible. Data never leaves your machine unless you explicitly configure a cloud AI provider.

## Module 1 — Desktop & Web Workspace (`src/`)

The React workspace is where you work: multi-role profile editing, the 24-template resume studio with its isolated A4 preview, AI Editor chat, the jobs directory, and settings. Two design decisions matter:

- **Client-side scoring** — resume analysis runs in-process through a WASM engine: microsecond feedback, zero network.
- **On-device voice** — the microphone downloads a compact Whisper model once into the browser cache and transcribes locally; audio never leaves the machine.

## Module 2 — Local Engine & Database (`server/`)

The Node backend on `:4177` is the system's memory and hands:

- **SQLite in WAL mode** — profiles, drafts, application ledger, credential vault, Q&A memory.
- **Knowledge graph** — verified career evidence (roles, bullets, skills, metrics) as a queryable graph; every AI feature grounds in it.
- **Document exporter** — compiles profile + theme through shared Handlebars templates into one A4 HTML document that powers preview, print and PDF identically, plus native editable Word export.
- **Durable job runner** — application workflows survive restarts and pause honestly for human input.

## Module 3 — Chrome Extension Fill-Broker (`extension/`)

A thin MV3 content script that pairs to the backend with a short code. It injects field values via the trusted `DataTransfer` path — the same events real typing produces, so even shadow-DOM React portals fill correctly — attaches your tailored PDF, and syncs live over server-sent events. **It never submits**: you review every field and press the button yourself.

## Module 4 — AI Orchestration & Guardrails (`subagents/`, `roles/`, `skills/`)

Every AI Editor turn runs a strict five-stage pipeline:

```
Trust Shield → Subagent Router → Knowledge Graph Hydrator → Model Gateway → Hard Rule Engine
```

- **Trust Shield** — pre-model classification in under 10ms blocks prompt injection and career fabrication, and redirects off-topic turns.
- **Subagent Router** — the turn is classified into exactly one specialist subagent; Auto-Route pivots mid-conversation.
- **Knowledge Graph Hydrator** — draft profile, verified evidence, matching domain role pack, and multi-turn constraints.
- **Model Gateway** — local Docker `qwen2.5:1.5b` or your cloud key, at temperature 0 for reliable tool calls.
- **Hard Rule Engine** — deterministic invariants no prompt can override: no invented numbers, no unverified employers, 300-character outreach cap, draft-only isolation.

## Extending the system

All four extension points are plug-and-play files, hot-reloaded without restart:

**Add a subagent** — create `subagents/my-agent.md`:

```markdown
---
name: my-agent
title: My Agent
description: What this specialist owns.
allowedActions:
  - update_summary
enabled: true
---

# Instructions & Guardrails

You are the My Agent subagent. Never invent facts.
```

**Add a reusable skill** — create `skills/my-skill/SKILL.md` with frontmatter (`name`, `description`) and instructions; mention it in chat with `@my-skill`.

**Add a domain role pack** — create `roles/my-domain.yaml`:

```yaml
id: my-domain
title: My Domain
keywords: [keyword1, keyword2]
scoringWeights: {}
expectedSections: [summary, experience]
gapCoachingRules: []
```

**Add an employer dossier** — create `employers/acme.yaml` with hiring signals, portal family and culture notes; it joins the company directory.

> **Note:** The Manage Subagents studio in the AI Editor header does all of this visually too — inspect, toggle, edit guardrails live, or create new subagents without touching the filesystem.
