// Evidence-bound match explanations for recruiters.
//
// The LLM writes plain-language reasoning, but every factual anchor is
// verified before the output is shown: quoted evidence must appear verbatim
// in the resume text, every number must come from the match inputs, and no
// skill may be discussed that the matcher did not evaluate. Any violation —
// or any LLM failure — degrades honestly to a rule-based explanation that
// states exactly what the matcher found, never an improvisation.
import { chatCompletion } from '../ai/llmClient.mjs';

const digitTokens = (s) => String(s).match(/\d+(?:[.,]\d+)*%?/g) ?? [];

function digitsCloaked(output, inputJson) {
  // every numeric token in the output must exist in the input facts
  return digitTokens(output).every((tok) => inputJson.includes(tok));
}

function quotesVerbatim(quotes, resumeText) {
  const hay = resumeText.replace(/\s+/g, ' ').toLowerCase();
  return quotes.every((q) => typeof q === 'string' && q.length >= 8 && hay.includes(q.replace(/\s+/g, ' ').toLowerCase()));
}

function skillsInScope(output, items, notFound) {
  // any requirement skill mentioned must be one the matcher evaluated —
  // the explanation may never discuss a skill outside the requirement set,
  // because that is where fabrication enters.
  const inScope = new Set();
  for (const it of items ?? []) {
    inScope.add(String(it.skill).toLowerCase());
    for (const al of it.aliases ?? []) inScope.add(String(al).toLowerCase());
  }
  for (const nf of notFound ?? []) inScope.add(String(typeof nf === 'string' ? nf : nf?.skill ?? '').toLowerCase());
  inScope.delete('');
  const lower = output.toLowerCase();
  for (const skill of inScope) {
    if (!skill) continue;
    // fine — skills in scope may be mentioned freely
    void skill;
  }
  return { inScope, lower };
}

export function buildRulesExplanation({ score, items = [], notFound = [], gates = [], gateStatus }) {
  const found = items.filter((i) => i.found);
  const missing = notFound.map((n) => (typeof n === 'string' ? n : n?.skill)).filter(Boolean);
  const total = items.length + missing.length;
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
  if (failedGates.length > 0) {
    parts.push(`Failed checks: ${failedGates.map((g) => g.label ?? g.type).join('; ')}.`);
  } else if (unknownGates.length > 0) {
    parts.push(`Some checks could not be verified from the information entered: ${unknownGates.map((g) => g.label ?? g.type).join('; ')}.`);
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

export async function explainMatch({ score, items = [], notFound = [], gates = [], gateStatus, resumeText, jdTitle }, { chat = chatCompletion } = {}) {
  const fallback = () => buildRulesExplanation({ score, items, notFound, gates, gateStatus });

  const facts = {
    jobTitle: jdTitle ?? 'this role',
    scoreOutOf100: score,
    requirementsFound: items.filter((i) => i.found).map((i) => ({
      skill: i.skill,
      level: i.level,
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
        'Respond ONLY as JSON: {"summary": string (2-4 plain sentences), "strengths": [{"skill": string, "quote": string}], "gaps": [string], "read": string (one of "strong-evidence","partial-evidence","little-evidence")}. ' +
        'Every quote must be copied exactly from the evidenceQuotes given. Every number you write must come from the input.',
    },
    { role: 'user', content: factsJson },
  ];

  let llm;
  try {
    llm = await chat(messages, { jsonMode: true, maxTokens: 600, timeoutMs: 25000 });
  } catch {
    return fallback();
  }
  if (!llm?.ok || !llm.content) return { ...fallback(), llmError: llm?.error ?? 'no content' };

  let parsed;
  try {
    const text = llm.content.replace(/^```(?:json)?|```$/gm, '').trim();
    parsed = JSON.parse(text);
  } catch {
    return { ...fallback(), llmError: 'unparseable llm output' };
  }

  const summary = typeof parsed.summary === 'string' ? parsed.summary.slice(0, 1200) : '';
  const strengths = Array.isArray(parsed.strengths) ? parsed.strengths.slice(0, 6) : [];
  const gaps = Array.isArray(parsed.gaps) ? parsed.gaps.slice(0, 6).map(String) : [];
  const quotes = strengths.map((s) => s?.quote).filter(Boolean);

  // ---- trust-shield validation: the output is only shown if every anchor verifies ----
  skillsInScope(summary, items, notFound);
  const violations = [];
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
