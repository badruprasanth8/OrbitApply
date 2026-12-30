/**
 * Agent Orchestrator — Stages 2+3 of the guardrail pipeline:
 *   Stage 2 — Dynamic subagent routing (Auto-Route classification + pivot)
 *   Stage 3 — Context hydration (draft + role pack + multi-turn constraints)
 * Stages 1 (trustShield) and 5 (ruleEngine) are sibling modules; the copilot
 * endpoint wires all five in order.
 */
import { listSubagents, getSubagentByCategory, matchRolePack } from './declarativeRegistry.mjs';

/**
 * Deterministic subagent classifier — keyword evidence scored per subagent.
 * The lexicon is declarative frontmatter in subagents/*.md (plus user overlays),
 * not a hard-coded router table. Runs in microseconds; the LLM is never needed
 * just to pick a lane. Returns null when evidence is too thin to be honest.
 */
function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function keywordHits(message, keyword) {
  const raw = String(keyword ?? '').trim();
  if (!raw) return 0;
  const source = escapeRegExp(raw.toLowerCase()).replace(/\s+/g, '\\s+');
  const bounded = /^[a-z0-9+#]+$/i.test(raw) ? `\\b${source}\\b` : source;
  return String(message ?? '').toLowerCase().match(new RegExp(bounded, 'gi'))?.length ?? 0;
}

// lanes whose allowedActions never mutate the resume are read-only analysis
// lanes. routing an EDIT-intent message to one guarantees failure: the model
// is asked to change the summary but the lane carries no edit tools. topic
// keywords inside the edit request ('add my notice period to my summary')
// must not override the intent — intent is the stronger signal.
const EDIT_INTENT = /\b(?:add|update|change|rewrite|edit|remove|fix|reword|shorten|lengthen|tweak)\b[\s\S]{0,60}\b(?:resume|summary|experience|skills?|section|bullet|objective|headline|layout|theme|template)\b|\b(?:resume|summary|experience|skills?|section|bullet|objective|headline)\b[\s\S]{0,40}\b(?:add|update|change|rewrite|edit|remove|fix)\b/i;
const MUTATION_ACTION = /^(?:set|update|toggle|autofit|apply|insert|remove|tailor|write|rewrite)_/;

function laneCanMutate(agent) {
  return (agent.allowedActions ?? []).some((a) => MUTATION_ACTION.test(String(a)));
}

// negated edit verbs are not edit intent: 'help me practice for the
// interview — don't change my summary' is an interview request that
// mentions editing only to forbid it. strip the negations before testing.
const NEGATED_EDIT = /(?:don'?t|do not|never|without|no need to)\s+(?:add|update|change|rewrite|edit|remove|fix|reword|shorten|lengthen|tweak)\w*(?:\s+(?:it|them|this|anything|the\s+\w+))?/gi;
// a negation with an exception clause is a scoped edit request, not a
// refusal: 'don\'t change the summary except to add my notice period' asks
// for exactly one edit — stripping the negation removes the target noun and
// the request routes away from the editing lanes entirely. the rescue reads
// the ORIGINAL message: exception + edit verb + any resume-section noun.
const EXCEPTION_EDIT = /except\s+(?:to\s+)?(?:add|update|change|rewrite|edit|remove|fix|reword|shorten|lengthen|tweak)\b/i;
const RESUME_NOUN = /\b(?:resume|summary|experience|skills?|section|bullet|objective|headline)\b/i;

export function routeSubagent(message) {
  const raw = String(message ?? '');
  const cleaned = raw.replace(NEGATED_EDIT, ' ');
  const editIntent = EDIT_INTENT.test(cleaned) || (EXCEPTION_EDIT.test(raw) && RESUME_NOUN.test(raw) && /\b(?:add|update|change|rewrite|edit|remove|fix|reword|shorten|lengthen|tweak)\b/i.test(raw));
  const scores = [];
  for (const agent of listSubagents().filter((a) => a.enabled)) {
    if (editIntent && !laneCanMutate(agent)) continue;
    const hits = (agent.routeKeywords ?? []).reduce((total, keyword) => total + keywordHits(message, keyword), 0);
    if (hits > 0) scores.push({ slug: agent.slug, hits, priority: agent.routePriority ?? 0 });
  }
  scores.sort((a, b) => b.hits - a.hits || b.priority - a.priority || a.slug.localeCompare(b.slug));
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
