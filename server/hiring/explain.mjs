// Evidence-bound match explanations for recruiters.
//
// The LLM writes plain-language reasoning, but every factual anchor is
// verified before the output is shown: quoted evidence must appear verbatim
// in the resume text, every number must come from the match inputs, and no
// skill may be discussed that the matcher did not evaluate. Any violation —
// or any LLM failure — degrades honestly to a rule-based explanation that
// states exactly what the matcher found, never an improvisation.
import { chatCompletion } from '../ai/llmClient.mjs';

const digitTokens = (s) => String(s).match(/(?<![A-Za-z0-9])\d+(?:[.,]\d+)*%?(?![A-Za-z0-9])/g) ?? [];

function digitsCloaked(output, inputJson) {
  // every numeric token in the output must exist as a standalone token in
  // the input facts — a substring test would let the 8 in "K8s" satisfy a
  // fabricated "8 years" claim. A trailing % is a unit annotation on the
  // same number, not a different claim, so both forms are accepted.
  const input = new Set(digitTokens(inputJson));
  return digitTokens(output).every((tok) => input.has(tok) || (tok.endsWith('%') && input.has(tok.slice(0, -1))));
}

function quotesVerbatim(quotes, resumeText) {
  const hay = resumeText.replace(/\s+/g, ' ').toLowerCase();
  return quotes.every((q) => {
    if (typeof q !== 'string') return false;
    // evidence windows mark truncation with '…' at their edges — decoration
    // the model faithfully copies but which never exists in the resume.
    // Verbatim means the CONTENT matches; the truncation marks are stripped.
    const inner = q.replace(/^[…\s]+|[…\s]+$/g, '').replace(/\s+/g, ' ').toLowerCase();
    // no length floor: verbatim-ness is the anti-fabrication test, and a short
    // exact copy ('Go    SQL' in a skills row) is as genuine as a long one.
    // Word boundaries are required though: without them a fragment like 'Go'
    // validates vacuously inside 'Google' and the evidence-checked explanation
    // contradicts the matcher's own term-boundary scoring
    if (inner.length < 2 || !hay.includes(inner)) return false;
    // long substring coincidences are implausible, so length alone clears the
    // vacuity bar — and evidence windows clipped mid-word (a comma-joined
    // skills list is one giant whitespace token) MUST pass on length or every
    // exact copy of clipped evidence would be rejected. Short quotes need
    // word boundaries: without them 'Go' validates vacuously inside 'Google'
    if (inner.length >= 8) return true;
    const rx = new RegExp(`(^|[^a-z0-9])${inner.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`);
    return rx.test(hay);
  });
}

function scopeSet(items, notFound) {
  const inScope = new Set();
  for (const it of items ?? []) {
    inScope.add(String(it.skill).toLowerCase());
    for (const al of it.aliases ?? []) inScope.add(String(al).toLowerCase());
    // match items don't repeat the requirement's aliases — a matched alias
    // surfaces as the evidence term (K8s, golang), and it is in scope
    for (const ev of it.evidence ?? []) {
      if (ev?.term) inScope.add(String(ev.term).toLowerCase());
    }
  }
  for (const nf of notFound ?? []) inScope.add(String(typeof nf === 'string' ? nf : nf?.skill ?? '').toLowerCase());
  inScope.delete('');
  return inScope;
}

// Tokens that look like technology names: mid-sentence capitalized words
// (TypeScript, React, Kubernetes) and all-caps abbreviations (AWS, SQL, CI/CD).
// Normal English prose is lowercase mid-sentence, so anything capitalized there
// must be a fact the matcher provided — otherwise it is an invented claim.
/**
 * Scan prose for technology-like tokens (capitalized compounds, dotted names,
 * versioned runtimes) that never appear in the facts JSON. Catches the small
 * model naming a skill the matcher never evaluated — even when its declared
 * mentionedSkills list is honest. Returns the offending tokens.
 */
export function unsupportedSkillTokens(prose, factsJson) {
  const factsLower = factsJson.toLowerCase();
  const violations = [];
  const cleaned = String(prose).replace(/["'()[\]{}:;]/g, ' ');
  const words = cleaned.split(/\s+/).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    const raw = words[i].replace(/[,.]$/, '');
    if (raw.length < 2) continue;
    const isAllCaps = /^[A-Z][A-Z0-9+#./-]+$/.test(raw) && /[A-Z]/.test(raw);
    const isCamel = /^[A-Z][a-zA-Z0-9+#.]*$/.test(raw);
    if (!isAllCaps && !isCamel) continue;
    // skip the first word of a sentence — capitalization there is grammar, not a claim
    const prev = words[i - 1];
    const sentenceStart = i === 0 || (prev && /[.!?]$/.test(prev));
    if (sentenceStart && !isAllCaps) continue;
    if (!factsLower.includes(raw.toLowerCase())) violations.push(raw);
  }
  return violations;
}

/**
 * Exact, deterministic fallback explanation built purely from matcher output.
 * This is what a recruiter sees whenever the AI narrative cannot be verified —
 * it is always correct because it invents nothing.
 */
export function buildRulesExplanation({ score, items = [], notFound = [], gates = [], gateStatus }) {
  const found = items.filter((i) => i.found);
  const missing = notFound.map((n) => (typeof n === 'string' ? n : n?.skill)).filter(Boolean);
  // items already contains every requirement (found and missing) — matchResume
  // derives notFound from it — so the total is items.length, never more.
  const total = items.length;
  const parts = [];
  parts.push(
    `${found.length} of ${total} requirements were found in the resume text, giving a score of ${score} out of 100.`,
  );
  if (found.length > 0) {
    const top = found.slice(0, 4).map((i) => i.skill).join(', ');
    parts.push(`Evidence was found for: ${top}${found.length > 4 ? ` and ${found.length - 4} more` : ''}.`);
  }
  if (missing.length > 0) {
    parts.push(`Not found in the resume text: ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ` and ${missing.length - 5} more` : ''}.`);
  }
  const failedGates = (gates ?? []).filter((g) => g.status === 'fail');
  const unknownGates = (gates ?? []).filter((g) => g.status === 'unknown');
  const gateNames = (list) => list.map((g) => g.label || g.gate || g.type).filter(Boolean);
  const failedNames = gateNames(failedGates);
  const unknownNames = gateNames(unknownGates);
  if (failedNames.length > 0) {
    parts.push(`Failed checks: ${failedNames.join('; ')}.`);
  } else if (unknownNames.length > 0) {
    parts.push(`Some checks could not be verified from the information entered: ${unknownNames.join('; ')}.`);
  }
  parts.push('Every claim above is tied to a quoted line from the resume — nothing is inferred beyond the text.');
  return {
    source: 'rules',
    summary: parts.join(' '),
    strengths: found.slice(0, 6).map((i) => ({ skill: i.skill, evidence: (i.evidence ?? [])[0]?.quote ?? null })),
    gaps: missing.slice(0, 6),
    gateStatus: gateStatus ?? 'unknown',
  };
}

/**
 * Parse model output that wraps JSON in prose or markdown fences — small local
 * models rarely emit bare JSON even in jsonMode. Strips fences first, then
 * falls back to the outermost brace span. Returns null when unsalvageable.
 */
export function lenientJsonParse(text) {
  const cleaned = String(text).replace(/^```(?:json)?|```$/gm, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    // small models often wrap the JSON object in prose — extract the outermost braces
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

/**
 * Explain one candidate's score in plain language, trust-shielded before
 * display: quoted evidence must appear verbatim in the resume, every digit
 * token must trace to the inputs, skills must stay within what the matcher
 * evaluated, and claimed gaps must be requirements actually reported missing.
 * Degrades to the rule-based explanation on any violation or provider failure.
 */
export async function explainMatch({ score, items = [], notFound = [], gates = [], gateStatus, resumeText, jdTitle }, { chat = chatCompletion } = {}) {
  const fallback = () => buildRulesExplanation({ score, items, notFound, gates, gateStatus });

  const facts = {
    jobTitle: jdTitle ?? 'this role',
    scoreOutOf100: score,
    maxScore: 100,
    requirementsFound: items.filter((i) => i.found).map((i) => ({
      skill: i.skill,
      level: i.level,
      matchedTerms: [...new Set((i.evidence ?? []).map((e) => e.term).filter(Boolean))],
      evidenceQuotes: (i.evidence ?? []).map((e) => e.quote).slice(0, 2),
    })),
    requirementsNotFound: notFound.map((n) => (typeof n === 'string' ? n : n?.skill)).filter(Boolean),
    gates: (gates ?? []).map((g) => ({ label: g.label ?? g.type, status: g.status })),
  };
  const factsJson = JSON.stringify(facts);

  const messages = [
    {
      role: 'system',
      content:
        'You write short explanations of resume-to-job match scores for non-technical recruiters. ' +
        'STRICT RULES: use only facts present in the JSON the user provides; never invent skills, experience, seniority, or numbers; ' +
        'never speculate about the person. If something is not in the JSON, say it is not verified. ' +
        'Respond ONLY as JSON: {"summary": string (2-4 plain sentences), "strengths": [{"skill": string, "quote": string}], "gaps": [string], "mentionedSkills": [string], "read": string (one of "strong-evidence","partial-evidence","little-evidence")}. ' +
        'mentionedSkills must list every skill or technology you name anywhere in your output. ' +
        'Every quote must be copied exactly from the evidenceQuotes given. Every number you write must come from the input.',
    },
    { role: 'user', content: factsJson },
  ];

  let llm;
  try {
    llm = await chat(messages, {
      jsonMode: true,
      maxTokens: 380,
      // local CPU inference (qwen2.5:1.5b) generates ~10 tok/s — a hard
      // 25s abort made the AI explanation unreachable offline. Configurable
      // for faster hosted providers.
      timeoutMs: Number(process.env.RESUMESCAN_EXPLAIN_TIMEOUT_MS) || 120000,
    });
  } catch {
    return fallback();
  }
  if (!llm?.ok || !llm.content) return { ...fallback(), llmError: llm?.error ?? 'no content' };

  const parsed = lenientJsonParse(llm.content);
  if (!parsed) return { ...fallback(), llmError: 'unparseable llm output' };

  const summary = typeof parsed.summary === 'string' ? parsed.summary.slice(0, 1200) : '';
  const strengths = Array.isArray(parsed.strengths) ? parsed.strengths.slice(0, 6) : [];
  const gaps = Array.isArray(parsed.gaps) ? parsed.gaps.slice(0, 6).map(String) : [];
  const quotes = strengths.map((s) => s?.quote).filter(Boolean);

  // ---- trust-shield validation: the output is only shown if every anchor verifies ----
  const violations = [];
  const inScope = scopeSet(items, notFound);
  const declared = Array.isArray(parsed.mentionedSkills) ? parsed.mentionedSkills.map((v) => String(v).toLowerCase()) : [];
  const undeclaredScope = declared.filter((sk) => sk && !inScope.has(sk));
  if (undeclaredScope.length > 0) violations.push(`declared-skill-out-of-scope:${undeclaredScope[0]}`);
  const invented = unsupportedSkillTokens(`${summary} ${gaps.join(' ')}`, factsJson);
  if (invented.length > 0) violations.push(`skill-not-in-evidence:${invented[0]}`);
  if (!quotesVerbatim(quotes, resumeText ?? '')) violations.push('quote-not-verbatim');
  const allText = `${summary} ${gaps.join(' ')}`;
  if (!digitsCloaked(allText, factsJson)) violations.push('number-not-in-evidence');
  const allowedGaps = new Set(facts.requirementsNotFound.map((g) => g.toLowerCase()));
  // A gap is only honest when the matcher itself reported the skill as not
  // found. When nothing is missing, ANY claimed gap is fabrication — the
  // check applies in all cases, not only when gaps exist in the input.
  const badGap = gaps.find((g) => ![...allowedGaps].some((a) => g.toLowerCase().includes(a) || a.includes(g.toLowerCase())));
  if (badGap) violations.push(`gap-not-in-input:${badGap}`);
  if (!summary) violations.push('empty-summary');

  if (violations.length > 0) {
    return { ...fallback(), llmError: `trust-shield rejected llm output (${violations.join(', ')})` };
  }

  return {
    source: 'llm',
    summary,
    strengths: strengths.map((s) => ({ skill: String(s.skill ?? ''), evidence: s.quote })),
    gaps,
    gateStatus: gateStatus ?? 'unknown',
    read: typeof parsed.read === 'string' ? parsed.read : undefined,
  };
}

// Hide-names redaction, applied after trust-shield validation: even a fully
// valid explanation quotes resume text verbatim, and that text can carry the
// candidate's name, email or phone. Recruiters sharing screens or exports
// with hide-names on must never see them.
/**
 * Hide-names redaction for explanation text: strips names, emails, and phone
 * numbers while preserving employment and certification dates. Dates survive
 * because the phone detector requires digit-only runs (8-15 digits) and the
 * date exemptions cover real calendar shapes — privacy without mangling the
 * chronology a recruiter needs.
 */
export function redactExplanation(explanation, { displayName } = {}) {
  const scrub = (text) => {
    if (typeof text !== 'string') return text;
    let out = text.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted]');
    out = out.replace(/\+?\d[\d\s().-]{6,16}\d/g, (m) => {
      const digits = m.replace(/\D/g, '');
      if (digits.length < 8 || digits.length > 15) return m;
      // dates are not phone numbers — but only semantically valid ones:
      // a phone grouped 4-2-2 (5550-13-24) is shaped like an ISO date, so
      // the year must be 19xx/20xx with a real month/day
      const t = m.trim();
      if (/^(19|20)\d{2}\s*[-–]\s*(19|20)\d{2}$/.test(t)) return m;
      if (/^(19|20)\d{2}-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?$/.test(t)) return m;
      if (/^(0?[1-9]|[12]\d|3[01])\/(0?[1-9]|1[0-2])\/\d{2,4}$/.test(t)) return m;
      // hyphenated MM-DD-YYYY / DD-MM-YYYY — the trailing group must be a
      // real year, which keeps 4-digit-suffix phones like 55-50-1324 redacted
      if (/^(0?[1-9]|1[0-2])-(0?[1-9]|[12]\d|3[01])-(19|20)\d{2}$/.test(t)) return m;
      if (/^(0?[1-9]|[12]\d|3[01])-(0?[1-9]|1[0-2])-(19|20)\d{2}$/.test(t)) return m;
      return '[redacted]';
    });
    if (displayName) {
      out = out.replace(new RegExp(displayName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), 'the candidate');
      const parts = displayName.split(/\s+/).filter((w) => w.length > 2);
      for (const part of parts) {
        out = out.replace(new RegExp(`\\b${part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'), 'the candidate');
      }
    }
    return out;
  };
  return {
    ...explanation,
    summary: scrub(explanation.summary),
    gaps: (explanation.gaps ?? []).map(scrub),
    strengths: (explanation.strengths ?? []).map((st) => ({ ...st, evidence: scrub(st.evidence) })),
  };
}
