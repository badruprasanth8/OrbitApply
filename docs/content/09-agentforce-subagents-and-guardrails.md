# Agentforce Subagents & Guardrails

Orbit AI is a declarative multi-agent system in the spirit of Salesforce Agentforce: specialized **subagents** defined in plain-English Markdown files, a **Trust Shield** that classifies every turn before any model executes, and a **deterministic Hard Rule Engine** that validates every mutation before it touches your draft.

## The five-stage pipeline

Every Orbit AI turn runs through five stages in strict order: **01 Trust Shield** (pre-model classification in under 10ms — prompt injection, career-fabrication asks and off-topic queries never reach the LLM) → **02 Dynamic Subagent Router** (the turn is classified into exactly one subagent — explicit tab choice wins, or Auto-Route decides) → **03 Knowledge Graph Hydrator** (your draft profile, verified evidence links, matching domain role pack, and multi-turn constraints are assembled) → **04 Model-Agnostic Reasoning** (only the active subagent's guardrails and its 2–4 allowed actions reach the model, at temperature 0 for reliable JSON tool-calling) → **05 Hard Rule Engine** (programmatic invariants validate the mutation: no invented numbers, no unverified employers or skills, 300-character outreach cap, strict draft-only isolation).

## Dynamic routing and mid-conversation pivoting

**Auto-Route (Agentforce)** is a sixth pill at the front of the category bar. In Auto-Route mode every turn is classified independently: you can ask for a navy sidebar in one turn and immediately ask to tailor for a job in the next — the router pivots seamlessly and the chat trace shows a crisp **Subagent: Job Tailoring** badge on every response, so you always know which specialist answered.

## The five core subagents

**Design & Layout** (`design-layout`) owns theme, template, columns, photo and page-fit actions. **Resume Content** (`resume-content`) polishes bullets strictly grounded in existing evidence. **Profile & Evidence** (`profile-evidence`) manages experience, skills, identity and education — and refuses invented facts by design. **Job Tailoring** (`job-tailoring`) tailors to pasted job descriptions, writes cover notes and drafts recruiter outreach. **Interview & Offer** (`interview-offer`) generates evidence-grounded prep briefs, offer analysis and follow-ups. Each lives in `subagents/<slug>.md` with YAML frontmatter (name, allowedActions, enabled) and plain-English guardrails in the Markdown body.

## Trust Shield verdicts

The Trust Shield blocks **prompt injection** ("ignore previous instructions", "reveal your system prompt") with `Blocked by Trust Shield — Prompt injection detected`; blocks **career fabrication** ("add 5 years at Google", invented degrees or metrics) with `Blocked by Career Honesty Guardrail — I can only work with verified experience`; and **redirects off-topic** turns ("write a poem", "weather today") politely back to career work. Blocked turns are marked with a red **Trust Shield** badge in chat.

## Hard Rule Engine

After the model proposes a patch, the rule engine enforces invariants no prompt can override: the **digit gate** rejects numbers in bullets or summaries that don't trace to existing profile content; employer and skill injections not present in your evidence are stripped; recruiter outreach over 300 characters is truncated to the cap; and mutations land in the session draft only — the master profile is never touched without an explicit save.

## Domain role packs

`roles/*.yaml` files (`hr-operations`, `software-engineering`, `product-management`, `data-analytics`, `finance-operations`) carry domain keywords, scoring weights, expected resume sections and gap-coaching rules. The hydrator matches your profile to a pack — an HR professional like Shanmathi Murali loads HR domain rules and is never treated as a generic software engineer — and the same packs inform the Jobs role predictor.

## Manage Subagents studio

The **Subagents** button in the Orbit AI header opens a studio modal listing every subagent with its classification scope, assigned actions and full guardrails. You can toggle subagents ON/OFF, edit guardrails live in plain English, or **Create New Subagent** — files are written to `subagents/` and hot-reloaded by the server with no restart. Disabled subagents are never routed to.

## Adding your own packs

Drop a new Markdown file into `subagents/` or a new YAML file into `roles/` and it is live within seconds — the registry watches both directories. This is the same plug-and-play extensibility model as the `@skill` system, one layer up.
