// Aggregated KPI analytics for a requisition — the recruiter cockpit.
//
// Everything here is a pure aggregation of what the matcher and pipeline
// already recorded: no new inference, no speculation. The AI narrative on
// top is validated against these exact numbers before it is shown, so a
// recruiter never sees a chart the data does not back.
import { chatCompletion } from '../ai/llmClient.mjs';
import { lenientJsonParse, unsupportedSkillTokens } from './explain.mjs';

const STAGE_ORDER = ['received', 'shortlisted', 'interview', 'offer', 'placed', 'rejected', 'withdrawn'];

/**
 * Aggregate every KPI the cockpit charts from existing matcher and pipeline
 * rows. Pure reads — no inference, no mutation. Returns null for unknown ids.
 * The `stale` flag is set when some matches predate the current JD revision,
 * so the UI can warn instead of silently mixing scoring generations.
 */
export function buildRequisitionAnalytics(db, requisitionId) {
  const requisition = db.prepare('SELECT * FROM requisitions WHERE id = ?').get(requisitionId);
  if (!requisition) return null;
  const requirements = JSON.parse(requisition.requirements || '[]');

  const matchRows = db.prepare(
    'SELECT candidateId, score, result, gateRank, requisitionRevision FROM matches WHERE requisitionId = ?',
  ).all(requisitionId);

  // score distribution in fixed quintile buckets — stable chart axes
  const buckets = [
    { range: '0–39', min: 0, max: 39, count: 0 },
    { range: '40–59', min: 40, max: 59, count: 0 },
    { range: '60–79', min: 60, max: 79, count: 0 },
    { range: '80–100', min: 80, max: 100, count: 0 },
  ];
  for (const row of matchRows) {
    const bucket = buckets.find((b) => row.score >= b.min && row.score <= b.max);
    if (bucket) bucket.count += 1;
  }

  // requirement coverage: how many matched candidates evidence each requirement
  const coverage = new Map();
  for (const req of requirements) {
    coverage.set(req.skill, { skill: req.skill, level: req.level, candidates: 0 });
  }
  for (const row of matchRows) {
    let items = [];
    try { items = JSON.parse(row.result || '{}').items ?? []; } catch { /* skip corrupt row */ }
    for (const item of items) {
      if (item.found && coverage.has(item.skill)) coverage.get(item.skill).candidates += 1;
    }
  }
  const totalMatched = matchRows.length;
  const requirementCoverage = [...coverage.values()].map((entry) => ({
    ...entry,
    percent: totalMatched > 0 ? Math.round((entry.candidates / totalMatched) * 100) : 0,
  }));

  // submission funnel in canonical stage order
  const stageRows = db.prepare(
    'SELECT stage, COUNT(*) AS count FROM submissions WHERE requisitionId = ? GROUP BY stage',
  ).all(requisitionId);
  const stageCounts = Object.fromEntries(stageRows.map((r) => [r.stage, r.count]));
  const funnel = STAGE_ORDER.map((stage) => ({ stage, count: stageCounts[stage] ?? 0 }));
  const activeCount = funnel.filter((f) => !['rejected', 'withdrawn'].includes(f.stage)).reduce((n, f) => n + f.count, 0);

  // vendor comparison: volume vs quality
  const vendorRows = db.prepare(
    `SELECT v.id, v.name, COUNT(*) AS submissions, AVG(m.score) AS avgScore, MAX(m.score) AS bestScore
     FROM submissions s
     JOIN vendors v ON v.id = s.vendorId
     LEFT JOIN matches m ON m.requisitionId = s.requisitionId AND m.candidateId = s.candidateId
     WHERE s.requisitionId = ?
     GROUP BY v.id, v.name ORDER BY submissions DESC`,
  ).all(requisitionId);
  const vendors = vendorRows.map((row) => ({
    vendorId: row.id,
    name: row.name,
    submissions: row.submissions,
    avgScore: row.avgScore == null ? null : Math.round(row.avgScore),
    bestScore: row.bestScore,
  }));

  // weekly submission trend from submittedAt (sparse weeks omitted — the chart connects them)
  const trendRows = db.prepare(
    `SELECT strftime('%Y-W%W', submittedAt) AS week, COUNT(*) AS count
     FROM submissions WHERE requisitionId = ? GROUP BY week ORDER BY week`,
  ).all(requisitionId);

  const scores = matchRows.map((r) => r.score);
  const gateCounts = { pass: 0, unknown: 0, fail: 0 };
  for (const row of matchRows) {
    // gateRank collapses unknown into the pass rank BY DESIGN — unknowns sort
    // with passes so an unentered-facts candidate is not buried. Counting
    // from the rank therefore reports unknowns as passes and leaves the
    // unknown bucket permanently zero. The authoritative per-candidate status
    // lives in the stored match result; only legacy rows written before the
    // status existed need the rank fallback.
    let status = null;
    try { status = JSON.parse(row.result || '{}').gateStatus ?? null; } catch { /* corrupt row — fall back */ }
    if (status === 'pass' || status === 'unknown' || status === 'fail') {
      gateCounts[status] += 1;
    } else if (row.gateRank === 2) {
      gateCounts.fail += 1;
    } else {
      gateCounts.pass += 1;
    }
  }

  // scores computed against an older JD revision are stale — the cockpit
  // must warn exactly like the matches table does instead of presenting
  // them as current
  const latestRevision = matchRows.reduce((max, row) => Math.max(max, row.requisitionRevision ?? 0), 0);
  const stale = matchRows.length > 0 && latestRevision < requisition.revision;

  return {
    requisitionId,
    title: requisition.title,
    stale,
    totals: {
      candidatesMatched: totalMatched,
      activeSubmissions: activeCount,
      avgScore: scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0,
      topScore: scores.length ? Math.max(...scores) : 0,
      gateCounts,
    },
    scoreDistribution: buckets,
    requirementCoverage,
    funnel,
    vendors,
    weeklySubmissions: trendRows,
  };
}

const digitTokens = (s) => String(s).match(/(?<![A-Za-z0-9])\d+(?:[.,]\d+)*%?(?![A-Za-z0-9])/g) ?? [];

// Plain-language read of the pool, written by the LLM but validated against
// the exact analytics numbers before display — the same trust-shield rule
// as per-candidate explanations, applied to aggregates.
/**
 * Write a plain-language pool summary with the local model, then validate it
 * against the exact analytics before anyone sees it. Validation layers, in
 * order: lenient JSON parsing, digit-token gate (every number must trace to
 * the facts), skill-scope scan, pool count/average attachment checks, and
 * sentence-set ordering validation for strongest/weakest claims. Any failure
 * — including the model being offline — degrades to the exact rule-based
 * summary with `source: 'rules'`; nothing unverified is ever shown. The chat
 * dependency is injectable for tests.
 */
export async function explainPool(analytics, { chat = chatCompletion } = {}) {
  const facts = {
    jobTitle: analytics.title,
    candidatesMatched: analytics.totals.candidatesMatched,
    averageScoreOutOf100: analytics.totals.avgScore,
    maxScore: 100,
    topScore: analytics.totals.topScore,
    scoreDistribution: analytics.scoreDistribution,
    requirementCoveragePercent: analytics.requirementCoverage.map((r) => ({
      skill: r.skill, level: r.level, percentOfCandidatesWithEvidence: r.percent,
    })),
    funnel: analytics.funnel,
    vendors: analytics.vendors.map((v) => ({ name: v.name, submissions: v.submissions, avgScore: v.avgScore })),
  };
  const factsJson = JSON.stringify(facts);
  const fallback = () => ({
    source: 'rules',
    summary:
      `${analytics.totals.candidatesMatched} candidates matched, averaging ${analytics.totals.avgScore} out of 100 ` +
      `(top score ${analytics.totals.topScore}). ` +
      (analytics.requirementCoverage.length
        ? `Requirement coverage: ${analytics.requirementCoverage.map((r) => `${r.skill} ${r.percent}%`).join(', ')}. `
        : '') +
      `Pipeline: ${analytics.funnel.filter((f) => f.count > 0).map((f) => `${f.count} ${f.stage}`).join(', ') || 'no submissions yet'}.`,
  });

  const messages = [
    {
      role: 'system',
      content:
        'You summarize hiring-pool analytics for a non-technical recruiter in EXACTLY 3 short sentences. ' +
        'STRICT RULES: use only numbers and skills present in the JSON the user provides; never invent figures, skills, or trends; ' +
        'if something is not in the JSON, do not mention it. Name the strongest and weakest requirement coverage by percent. ' +
        'Respond ONLY as JSON: {"summary": string, "mentionedSkills": [string]}. mentionedSkills must list every skill or technology you name.',
    },
    { role: 'user', content: factsJson },
  ];

  let llm;
  try {
    llm = await chat(messages, {
      jsonMode: true,
      // small models ramble — scale validation showed 280 tokens truncating
      // mid-JSON, which the lenient parser then cannot salvage
      maxTokens: 420,
      timeoutMs: Number(process.env.RESUMESCAN_EXPLAIN_TIMEOUT_MS) || 120000,
    });
  } catch {
    return fallback();
  }
  if (!llm?.ok || !llm.content) return { ...fallback(), llmError: llm?.error ?? 'no content' };

  const parsed = lenientJsonParse(llm.content);
  if (!parsed) return { ...fallback(), llmError: 'unparseable llm output' };
  const summary = typeof parsed.summary === 'string' ? parsed.summary.slice(0, 900) : '';
  if (!summary) return { ...fallback(), llmError: 'empty summary' };

  // trust shield: every number in the narrative must exist in the analytics
  // facts, and no skill may appear that the matcher did not evaluate
  const inputDigits = new Set(digitTokens(factsJson));
  const inventedDigit = digitTokens(summary).find((tok) => !inputDigits.has(tok) && !(tok.endsWith('%') && inputDigits.has(tok.slice(0, -1))));
  if (inventedDigit) return { ...fallback(), llmError: `trust-shield rejected llm output (number-not-in-evidence:${inventedDigit})` };
  const inScope = new Set(analytics.requirementCoverage.map((r) => r.skill.toLowerCase()));
  const mentionedSkills = Array.isArray(parsed.mentionedSkills) ? parsed.mentionedSkills.map((s) => String(s).toLowerCase()) : [];
  const outOfScope = mentionedSkills.find((sk) => sk && !inScope.has(sk));
  if (outOfScope) return { ...fallback(), llmError: `trust-shield rejected llm output (skill-out-of-scope:${outOfScope})` };
  // mentionedSkills is self-declared — also scan the prose directly for
  // technology-shaped tokens that never appear in the facts
  const invented = unsupportedSkillTokens(summary, factsJson);
  if (invented.length > 0) return { ...fallback(), llmError: `trust-shield rejected llm output (skill-not-in-evidence:${invented[0]})` };

  // numbers must attach to the right metric, not merely exist somewhere in
  // the facts. But subgroup figures are legitimate — "2 candidates in
  // interview" or "Vendor A averaging 70" — so only unambiguous pool-level
  // phrasings are validated; anything else still faces the token gate.
  const poolCountPhrasings = [
    /(?:pool of|all|total of)\s+(\d+)\s+candidates?/i,
    /(\d+)\s+candidates?\s+(?:were\s+|was\s+)?matched/i,
    /(\d+)\s+candidates?\s+(?:in total|overall)/i,
  ];
  const countClaim = poolCountPhrasings.map((re) => summary.match(re)).find(Boolean);
  if (countClaim && Number(countClaim[1]) !== analytics.totals.candidatesMatched) {
    return { ...fallback(), llmError: `trust-shield rejected llm output (wrong-candidate-count:${countClaim[1]})` };
  }
  const avgClaim = summary.match(/average\s+score\s+(?:of|is)?\s*(\d+)|averages?\s+(\d+)\s+out of/i);
  if (avgClaim) {
    const value = Number(avgClaim[1] ?? avgClaim[2]);
    if (value !== analytics.totals.avgScore) {
      return { ...fallback(), llmError: `trust-shield rejected llm output (wrong-average:${value})` };
    }
  }

  // ordering claims are validated against the actual extremes, same
  // sentence only — a percentage in a neighbouring sentence belongs to a
  // different claim, and over-rejecting correct narratives is worse than
  // missing an inverted phrasing. The small
  // model was observed calling the weakest coverage "strongest" with the
  // numbers technically present — technically-grounded but analytically wrong
  const percents = analytics.requirementCoverage.map((r) => r.percent);
  if (percents.length > 0) {
    const maxP = Math.max(...percents);
    const minP = Math.min(...percents);
    // mask intra-word dots (Node.js, ASP.NET, v1.2) so they don't read as
    // sentence boundaries — real sentence terminators are followed by
    // whitespace or end of text
    const masked = summary.replace(/(\w)\.(\w)/g, '$1\u0000$2');
    // every strongest/weakest keyword occurrence is checked, not just the
    // first — a correct opening claim must not shield a later contradiction.
    // validation is set-based within each sentence: multi-clause sentences
    // ('67% for Node.js, the strongest, while Go is weakest at 33%')
    // legitimately carry both figures, so the rule is that a ranking keyword
    // with percentages in its sentence must include the corresponding
    // extreme. a contradiction can never pass; the cost is occasional
    // over-rejection, which degrades to the exact rule-based facts.
    for (const sentence of masked.split(/[.!?](?:\s|$)/)) {
      const sentencePercents = [...sentence.matchAll(/(\d+)%/g)].map((m) => Number(m[1]));
      if (sentencePercents.length === 0) continue;
      if (/(?:strongest|highest|best|most coverage)/i.test(sentence) && !sentencePercents.includes(maxP)) {
        return { ...fallback(), llmError: 'trust-shield rejected llm output (strongest-claim-mismatch)' };
      }
      if (/(?:weakest|lowest|least coverage)/i.test(sentence) && !sentencePercents.includes(minP)) {
        return { ...fallback(), llmError: 'trust-shield rejected llm output (weakest-claim-mismatch)' };
      }
    }
  }

  return { source: 'llm', summary };
}
