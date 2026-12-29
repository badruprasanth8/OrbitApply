export const ENGINE_VERSION = 'rules-1';

const ALIASES = {
  javascript: ['js'], typescript: ['ts'], kubernetes: ['k8s'], postgresql: ['postgres'], golang: ['go'], go: ['golang'],
  'node.js': ['nodejs', 'node'], react: ['react.js', 'reactjs'], 'machine learning': ['ml'], aws: ['amazon web services'],
  gcp: ['google cloud'], 'ci/cd': ['cicd', 'continuous integration'],
};
// Short names that are also ordinary words or letters only count inside a list of skills.
const LIST_ONLY = new Set(['go', 'r', 'c', 'ai', 'ml', 'ts', 'js', 'node', 'rest', 'express', 'spring', 'swift', 'rust']);

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function lineHasTerm(line, term) {
  const t = term.toLowerCase();
  if (LIST_ONLY.has(t)) {
    const items = line.replace(/^[^:]{0,40}:/, '').split(/[,;|•·/]/).map((s) => s.trim().toLowerCase());
    return items.length > 1 && items.includes(t);
  }
  return new RegExp(`(^|[^a-z0-9+#.])${escapeRe(t)}(?=$|[^a-z0-9+#])`, 'i').test(line);
}

/**
 * Locate verbatim resume lines evidencing a skill. Word-boundary aware so
 * 'Go' does not match 'Google'; short ambiguous names (go, r, c, ai) only
 * count inside list-shaped skill lines. Aliases merge built-in and per-
 * requirement expansions. Every quote returned can be checked verbatim —
 * this is the grounding the trust shield validates explanations against.
 */
/**
 * Bounded evidence window centered on the matched term. Capping at the line
 * start produced quotes that omitted the very skill they evidenced whenever
 * the match sat past the cap, and a hard mid-token cut could slice through
 * an email — the unrecognizable fragment then survived redaction. The window
 * is instead aligned to whitespace at both edges: every token in the quote
 * is whole, so redaction sees complete shapes and the skill is always visible.
 */
export function evidenceQuote(line, term, radius = 160) {
  const text = String(line ?? '').trim();
  if (text.length <= radius * 2) return text;
  // position the window by the same boundary rules that matched the term — a
  // plain substring search centers on 'java' inside 'JavaScript', and the
  // quote then omits the standalone occurrence that actually earned the match
  const t = String(term).toLowerCase();
  let at = -1;
  if (t) {
    const rx = new RegExp(`(^|[^a-z0-9+#.])${escapeRe(t)}(?=$|[^a-z0-9+#])`, 'i');
    const m = rx.exec(text);
    at = m ? m.index + m[1].length : text.toLowerCase().indexOf(t);
  }
  if (at === -1) at = Math.floor(text.length / 2);
  let start = Math.max(0, at - radius);
  let end = Math.min(text.length, at + t.length + radius);
  // align start BACKWARD to whitespace and end FORWARD: every emitted token
  // is whole, so redaction always sees complete shapes (a mid-token clip of
  // an email left an unrecognizable fragment that survived redaction), and
  // backward alignment can never jump past the term — forward alignment did,
  // dropping the very skill the quote evidenced on spaceless skills lines
  if (start > 0) {
    const ws = text.lastIndexOf(' ', start);
    start = ws !== -1 ? ws + 1 : 0;
  }
  if (end < text.length) {
    const ws = text.indexOf(' ', end);
    end = ws !== -1 ? ws : text.length;
  }
  // a phone number spans whitespace-separated digit groups ('+91 98450 12345'),
  // so a whitespace-aligned edge can still sit in the middle of one — and a
  // fragment under the redaction floor leaks. EXTEND the window over any
  // digit-shaped continuation so a phone is always whole inside the quote
  // (and redacts) — dropping fragments instead could mangle a complete phone
  // that merely starts at the boundary after sentence punctuation.
  const phoneish = (ch) => ch !== undefined && /[\d\s().+-]/.test(ch);
  const digitish = (s) => /\d/.test(s);
  if (/^\d{1,7}(?=\s|$)/.test(text.slice(start, end)) && phoneish(text[start - 1])) {
    let s = start;
    const floor = Math.max(0, start - 24);
    while (s > floor && phoneish(text[s - 1])) s--;
    // only accept the extension when it actually captures digit context —
    // otherwise the digit group genuinely starts here
    if (digitish(text.slice(s, start))) start = s;
  }
  if (/(?<=^|\s)\d{1,7}$/.test(text.slice(start, end)) && phoneish(text[end])) {
    let e = end;
    const ceil = Math.min(text.length, end + 24);
    while (e < ceil && phoneish(text[e])) e++;
    if (digitish(text.slice(end, e))) end = e;
  }
  return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
}

export function findEvidence(text, skill, aliases = [], limit = 3) {
  // ALIASES is a plain object: a skill literally named 'constructor' (or
  // 'toString', …) would read the inherited Object member instead of missing —
  // spreading that function throws and kills the whole matching run
  const builtIn = Object.hasOwn(ALIASES, skill.toLowerCase()) ? ALIASES[skill.toLowerCase()] : [];
  const terms = [...new Set([skill, ...builtIn, ...aliases])];
  const hits = [];
  const lines = String(text).split('\n');
  for (let i = 0; i < lines.length && hits.length < limit; i += 1) {
    const term = terms.find((t) => lineHasTerm(lines[i], t));
    if (term) hits.push({ line: i + 1, quote: evidenceQuote(lines[i], term), term });
  }
  return hits;
}

/** gates: { maxRate:{amount,currency,period}, workAuthorization:[..], locations:[..], availableBy:'YYYY-MM-DD' } */
/**
 * Evaluate hard gates (rate ceiling, work authorization, location, start
 * date) against candidate facts. Returns pass/unknown/fail entries — unknown
 * means the fact is missing, never a silent fail: gates affect sorting and
 * labels, never automatic rejection.
 */
export function evaluateGates(gates = {}, facts = {}, rate = null) {
  const out = [];
  const add = (gate, known, ok, detail) => out.push({ gate, status: !known ? 'unknown' : ok ? 'pass' : 'fail', detail });
  const has = (list, v) => list.some((x) => x.trim().toLowerCase() === String(v).trim().toLowerCase());
  if (gates.maxRate) {
    const m = gates.maxRate;
    const comparable = rate?.amount != null && rate.currency === m.currency && rate.period === m.period;
    add('rate', comparable, comparable && rate.amount <= m.amount,
      comparable ? `${rate.amount} vs max ${m.amount} ${m.currency}/${m.period}` : 'no rate in the same currency and period');
  }
  if (gates.workAuthorization?.length) {
    const v = facts.workAuthorization;
    add('workAuthorization', Boolean(v), Boolean(v) && has(gates.workAuthorization, v), v || 'not recorded');
  }
  if (gates.locations?.length) {
    const v = facts.location;
    add('location', Boolean(v), Boolean(v) && has(gates.locations, v), v || 'not recorded');
  }
  if (gates.availableBy) {
    const v = facts.availableFrom;
    add('availability', Boolean(v), Boolean(v) && v <= gates.availableBy, v || 'not recorded');
  }
  const status = out.some((g) => g.status === 'fail') ? 'fail' : out.some((g) => g.status === 'unknown') ? 'unknown' : 'pass';
  return { status, gates: out };
}

/** requirements: [{ skill, level:'must'|'nice', aliases?:string[] }] */
/**
 * Deterministic resume-to-JD scoring: count requirements with verbatim
 * evidence, weight must-haves over nice-to-haves, attach gate evaluation.
 * ENGINE_VERSION is stamped on every stored match row so a scoring change
 * is visible in the data rather than silently mixing generations.
 */
export function matchResume({ text, requirements, gates, facts, rate }) {
  const items = requirements.map((r) => {
    const evidence = findEvidence(text, r.skill, r.aliases);
    return { skill: r.skill, level: r.level, found: evidence.length > 0, evidence };
  });
  const weight = (r) => (r.level === 'must' ? 3 : 1);
  const total = items.reduce((n, r) => n + weight(r), 0);
  const got = items.reduce((n, r) => n + (r.found ? weight(r) : 0), 0);
  const gate = evaluateGates(gates, facts, rate);
  return {
    engineVersion: ENGINE_VERSION,
    score: total === 0 ? null : Math.round((got / total) * 100),
    gateStatus: gate.status, gates: gate.gates, items,
    notFound: items.filter((r) => !r.found).map((r) => r.skill),
  };
}
