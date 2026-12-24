/**
 * Agent Orchestrator — Stages 2+3 of the Agentforce pipeline:
 *   Stage 2 — Dynamic subagent routing (Auto-Route classification + pivot)
 *   Stage 3 — Context hydration (draft + role pack + multi-turn constraints)
 * Stages 1 (trustShield) and 5 (ruleEngine) are sibling modules; the copilot
 * endpoint wires all five in order.
 */
import { listSubagents, getSubagentByCategory, matchRolePack } from './declarativeRegistry.mjs';

/**
 * Deterministic subagent classifier — keyword evidence scored per subagent.
 * Runs in microseconds; the LLM is never needed just to pick a lane. Returns
 * the winning subagent slug or null when evidence is too thin to be honest.
 */
const ROUTER_LEXICON = {
  'design-layout': /\b(accent|color|colour|font|layout|column|margin|page.?fit|photo|template|serif|theme|spacing|sidebar|one.?page|design)\b/i,
  'resume-content': /\b(polish|bullet|summary|reword|rewrite|rephrase|verb|quantify|stronger|punchier|highlight|reorder)\b/i,
  'profile-evidence': /\b(add|edit|update)\b[\s\S]{0,30}\b(experience|role|education|certification|skill|contact|linkedin|email|phone|profile)\b|\bcertification\b|\blinkedin\b/i,
  'job-tailoring': /\b(tailor|job\s+description|\bjd\b|cover|recruiter|outreach|gap|align|phonepe|bloomreach|apply)\b/i,
  'interview-offer': /\b(interview|star\b|offer|ctc|salary|compensation|negotiate|follow.?up|prep)\b/i,
};

/* tie-break order: most-specific intent first. resume-content is the most
   generic lane (summary/bullet wording appears in almost any request), so it
   must never win a tie against a domain-specific lane like job-tailoring. */
const SPECIFICITY = ['interview-offer', 'job-tailoring', 'profile-evidence', 'design-layout', 'resume-content'];

export function routeSubagent(message) {
  const scores = [];
  for (const [slug, rx] of Object.entries(ROUTER_LEXICON)) {
    const hits = String(message).match(new RegExp(rx.source, 'gi'))?.length ?? 0;
    if (hits > 0) scores.push({ slug, hits });
  }
  scores.sort((a, b) => b.hits - a.hits || SPECIFICITY.indexOf(a.slug) - SPECIFICITY.indexOf(b.slug));
  return scores[0]?.slug ?? null;
}

/**
 * Resolve the effective subagent for this turn. Explicit category selection
 * wins; otherwise Auto-Route classifies. Returns the subagent entry (or a
 * synthetic fallback descriptor when nothing is registered yet) plus whether
 * the resolution was automatic — the pivot badge depends on that honesty.
 */
export function resolveSubagent({ message, category }) {
  const agents = listSubagents().filter((a) => a.enabled);
  if (category && category !== 'auto') {
    const byCat = agents.find((a) => a.category === category) ?? getSubagentByCategory(category);
    return { subagent: byCat, category, autoRouted: false };
  }
  const slug = routeSubagent(message);
  const found = slug ? agents.find((a) => a.slug === slug || a.name === slug) : null;
  if (found) return { subagent: found, category: found.category, autoRouted: true };
  return { subagent: null, category: category ?? null, autoRouted: true };
}

/**
 * Stage 3 — context hydration: role pack evidence + multi-turn constraint
 * extraction. Constraints are honored honestly: we extract what we can
 * support deterministically and surface it in the trace.
 */
export function hydrateContext({ profile, history, message }) {
  const roleMatch = matchRolePack(profile ?? {});
  const constraints = [];
  // the current turn IS part of the conversation — a constraint stated now
  // ("keep under 1 page") applies from this turn onward, not just next time
  const corpus = [message ?? '', ...(history ?? []).map((h) => h?.content ?? h?.text ?? '')].join('\n');
  if (/under\s+1\s+page|one\s+page|single\s+page/i.test(corpus)) constraints.push({ kind: 'page-limit', value: 1 });
  if (/exclude\s+relocation|no\s+relocation/i.test(corpus)) constraints.push({ kind: 'exclude', value: 'relocation' });
  const tailorFor = corpus.match(/tailor\s+for\s+([A-Z][A-Za-z]+(?:\s+[A-Z][A-Za-z]+)?)/);
  if (tailorFor) constraints.push({ kind: 'target-company', value: tailorFor[1] });
  return { roleMatch, constraints };
}
