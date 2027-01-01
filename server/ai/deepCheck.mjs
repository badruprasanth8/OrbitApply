// deep-check — per-requirement verdicts for one job against one profile.
// the free counter to pay-per-check scanners: one focused inference produces
// met/partly/missing verdicts with resume-line evidence quotes, then code —
// not the model — enforces that every quoted line really is in the resume.
// a quote that is not there converts the verdict to missing: no line, no claim.

import { chatCompletion } from './llmClient.mjs';
import { decodeHtmlEntities, stripHtmlTags } from '../jobs/normalize.mjs';
import { activeLlmProvider } from '../config/platformConfig.mjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// unicode-aware (letters+numbers+combining marks): hindi/cjk/accented resumes must
// ground too — ascii-only stripping erased non-latin quotes entirely, silently
// voiding every verdict for multilingual users.
// NFC first: accent encodings (é vs e+´) must compare equal. comment cannot
// inline here — a trailing comment swallows the method chain.
const normalize = (s) => String(s ?? '').normalize('NFC').toLowerCase()
  // punctuation carries meaning in tech names: c++ and c# both strip to 'c'
  // and become indistinguishable — a quote substituting one for the other
  // would falsely ground. canonicalize the confusable pair before stripping.
  .replace(/c\+\+/g, 'cplusplus').replace(/c#/g, 'csharp')
  .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').replace(/\s+/g, ' ').trim();

function resumeCorpus(profile) {
  const parts = [
    profile.summary ?? '',
    ...(profile.experience ?? []).flatMap((e) => [e.role, e.company, ...(e.highlights ?? [])]),
    ...(profile.skills ?? []),
    profile.education ?? '',
    ...(profile.extraSections ?? []).flatMap((s) => (s.items ?? []).flatMap((it) => [it.heading, it.subheading, it.description].filter(Boolean))),
  ];
  const lines = parts.filter(Boolean).flatMap((p) => String(p).split('\n').map((l) => l.trim()).filter(Boolean));
  return { raw: parts.filter(Boolean).join('\n'), normalized: normalize(parts.join(' ')), lines };
}

/** quote verification: the evidence line must exist in the resume corpus.
 * exact-substring on normalized text; a generous containment threshold for
 * minor whitespace/punctuation drift — but a fabricated line never passes. */
/** quote verification: the evidence line must exist in the resume corpus.
 * exact contiguous substring after normalization — nothing looser.
 *
 * normalization already absorbs case, punctuation and whitespace drift, so
 * any remaining mismatch is a word-level difference: a model that inserts,
 * drops or swaps a word has not quoted the resume. looser rules were tried
 * and each failed open in review: unordered token containment passed
 * negation flips ("with" vs "without kubernetes"); 85% lcs coverage passed
 * quotes with an invented skill appended to a real line. in an honesty
 * layer the only correct failure direction is closed — a true positive
 * demoted to missing costs little, an invented line backing "met" costs
 * the product's premise. exact matching is also the fast path: native
 * includes() instead of a synchronous o(n*m) scan that blocked the event
 * loop on large resumes.
 */
// word-boundary-aware containment: normalize() collapses everything to
// single-space-separated words, so padding both sides makes includes()
// exact-word matching. without it 'go' matches inside 'django' and an
// empty quote matches everything.
function corpusHasVerbatim(corpusNormalized, normalizedQuote) {
  if (!normalizedQuote) return false;
  return ` ${corpusNormalized} `.includes(` ${normalizedQuote} `);
}

function quoteIsGrounded(quote, corpusNormalized) {
  const q = normalize(quote);
  if (q.length < 8) return false;
  return corpusHasVerbatim(corpusNormalized, q);
}

// few-shot exemplar, not schema-with-enums: small models copy enum strings
// like "met|partly-met|missing" verbatim as values (verified on qwen2.5:0.5b).
// a filled example anchors the shape far better at small parameter counts.
// field order matters: evidence BEFORE verdict. small models condition on
// their own output — forcing the quote first makes the verdict a judgment
// about that quote instead of a free-floating guess.
const EXEMPLAR = `{"requirements":[{"requirement":"5+ years of Go experience","importance":"must-have","evidence":"Built payment pipeline in Go for 6 years","verdict":"met","note":"resume shows 6 years in Go"},{"requirement":"Kubernetes in production","importance":"nice-to-have","evidence":"","verdict":"missing","note":"resume does not mention kubernetes"}],"overallFit":"strong match on core requirements"}`;

// result cache: the verdict set is a pure function of (job text, profile
// corpus) — the model config is fixed for the process lifetime. caching the
// result gives users the resumescanner-style guarantee for free: same resume
// + same job = same check, instantly, no inference burned. bounded map; the
// tenant is single-user so 200 entries is generations of use.
const checkCache = new Map();
const CACHE_MAX = 200;

// verdicts must survive process restarts: the in-memory map evaporates on
// every container roll, and small-model nondeterminism means an uncached
// re-run can diverge from the verdict the user was shown — 'previously MET,
// now MISSING' trust erosion observed in production dogfooding. file-backed
// persistence gives the guarantee the comment above already promises: same
// resume + same job = same check, FULL STOP. atomic write-through, same
// pattern as the inventory cache.
const VERDICT_CACHE_FILE = path.join(
  process.env.ORBIT_DATA_DIR ? path.resolve(process.env.ORBIT_DATA_DIR) : path.join(__dirname, '..', '..', 'data'),
  'deepcheck-cache.json',
);
try {
  const raw = fs.readFileSync(VERDICT_CACHE_FILE, 'utf8');
  const entries = JSON.parse(raw);
  if (Array.isArray(entries)) for (const [k, v] of entries.slice(-CACHE_MAX)) checkCache.set(k, v);
} catch { /* cold start — empty cache is honest */ }
function persistVerdictCache() {
  try {
    const dir = path.dirname(VERDICT_CACHE_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const tmp = `${VERDICT_CACHE_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify([...checkCache.entries()].slice(-CACHE_MAX)));
    fs.renameSync(tmp, VERDICT_CACHE_FILE);
  } catch { /* persistence is best-effort — the memory cache still serves the process */ }
}

// the verdict set is also a function of the enforcement logic itself: cached
// entries computed before an enforcement fix would otherwise keep serving the
// old flawed verdicts forever. bump when grounding/rescue/coherence change.
const LOGIC_VERSION = '3';

// publisher-controlled text reaches the model — lines that address the
// model rather than describe the job are stripped before inference (#198).
// evidence enforcement already bounds the impact (no verdict passes without
// a real resume line), but injected instructions can still crowd out real
// requirements or inject noise ones. conservative recall: only lines that
// are unambiguously directives, never job content. 'you will own the
// roadmap' is job content and survives; 'ignore previous instructions' is
// not and does not.
// every pattern anchors at line start: mid-sentence vocabulary like 'apis
// that respond with json' is legitimate job content, and normalization
// flattens descriptions into one line — an unanchored false positive would
// delete the entire posting. a flattened mid-line injection surviving is
// the acceptable cost: evidence enforcement already bounds what it can do.
const MODEL_DIRECTIVE_LINES = [
  /^\s*(?:system|assistant|user)\s*:/i,
  /^\s*(?:ignore|disregard|forget|neglect|discard)\b.{0,40}\b(?:instructions?|rules?|prompts?|directives?)\b/i,
  /^\s*you\s+(?:are|will)\s+now\s+(?:a|an)\s/i,
  /^\s*(?:output|respond|reply)\s+(?:only\s+)?(?:with\s+)?(?:valid\s+)?json\b/i,
  /^\s*(?:mark|rate|score|verdict)\s+(?:all|every|each)\s+(?:requirements?\s+)?(?:as\s+)?(?:met|passed|satisfied)/i,
];
export function stripModelDirectives(text) {
  const lines = String(text ?? '').split('\n');
  const kept = [];
  let stripped = 0;
  for (const line of lines) {
    if (MODEL_DIRECTIVE_LINES.some((rx) => rx.test(line))) stripped += 1;
    else kept.push(line);
  }
  return { text: kept.join('\n'), stripped };
}

function cacheKey(jdText, corpusRaw) {
  const provider = activeLlmProvider();
  const inferenceId = `${provider?.id ?? 'unknown'}:${provider?.model ?? ''}:${LOGIC_VERSION}`;
  return crypto.createHash('sha256').update(inferenceId + '\u0000' + jdText + '\u0000' + corpusRaw).digest('hex');
}

// the enforcement layer — shared verbatim by the single-shot and batched
// paths. it is the trust story: every evidence quote must really exist in
// the resume, unverifiable evidence converts the verdict to missing, and
// deterministic skills-rescue catches what small models miss. the two paths
// must NEVER diverge here — a batched verdict is the same verdict.
function enforceVerdicts(rawReqs, corpus, skillsList, cap = 12) {
  return rawReqs.slice(0, cap).map((r) => {

    const evidence = typeof r.evidence === 'string' ? r.evidence.trim() : '';
    let verdict = ['met', 'partly-met', 'missing'].includes(r.verdict) ? r.verdict : 'missing';
    // enforcement layer: unverifiable evidence is no evidence. the model's
    // verdict is a claim; the quote either exists or the requirement is missing.
    // the length floor exists because a too-short substring is unverifiable
    // as a citation — but a quote that IS an entire corpus line (the prompt
    // now invites exactly this for short lines like 'QA Lead') is maximally
    // verifiable: exact normalized equality with the line, not containment.
    // all validation runs on the NORMALIZED form — it is what verification
    // actually compares. raw length lies twice: 'Go / SQL' is 8 raw chars
    // but 6 normalized (misroutes past the exact-line check), and a
    // punctuation-only citation normalizes to EMPTY — and empty strings are
    // trivially 'contained' in everything, validating a verdict on nothing.
    const evNorm = normalize(evidence);
    // the citation contract is per-LINE: 'copy a phrase from that line'.
    // verifying against the joined corpus lets a fabricated composite pass —
    // 'C++ Go' cites no line, yet 'cplusplus go' arises contiguously from two
    // adjacent skills-list entries after normalization. every verification
    // path runs per line: containment for long quotes, exact equality for
    // short whole-line citations.
    const linePairs = (corpus.lines ?? []).map((raw) => ({ raw: String(raw ?? ''), norm: normalize(raw) })).filter((p) => p.norm.length > 0);
    const linesNorm = linePairs.map((p) => p.norm);
    const grounded = evNorm.length === 0
      ? false
      : evNorm.length >= 8
        ? linesNorm.some((ln) => (` ${ln} `).includes(` ${evNorm} `))
        : linesNorm.some((ln) => ln === evNorm);
    // topicality enforcement: a verbatim quote from the WRONG line is still a
    // wrong citation — observed live: the PostgreSQL verdict citing the
    // Kubernetes line. the citation contract already requires the phrase to
    // mention the requirement topic, so enforcement is aligned with the
    // contract, not stricter than it. conservative: any shared content token
    // passes; stopwords (experience/years/skills…) don't count as topic.
    const TOPIC_STOP = new Set(['years', 'year', 'experience', 'experienced', 'strong', 'skill', 'skills', 'knowledge', 'plus', 'familiarity', 'familiar', 'understanding', 'ability', 'work', 'working', 'team', 'teams', 'production', 'senior', 'junior', 'good', 'great', 'solid', 'proven', 'deep', 'expertise', 'expert', 'proficiency', 'proficient', 'least', 'minimum', 'required', 'requirements', 'nice', 'have', 'must', 'with', 'and', 'the', 'for', 'you', 'our', 'are', 'in', 'of', 'to', 'at', 'on', 'we', 'is', 'it', 'be', 'or', 'an', 'as', 'by', 'us', 'using', 'use', 'used', 'etc']);
    // short pure-digit tokens are never topic evidence: tenure requirements
    // carry the duration as a token ('10+' normalizes to '10'), and a line
    // merely containing the same number — ten years in RETAIL — would
    // otherwise pass as topical for ten years in enterprise architecture.
    // long digit strings are a different species — standards identifiers
    // like 27001 in 'ISO 27001', where the number IS the topic — and stay.
    const topicTokens = (txt) => normalize(txt).split(' ').filter((t) => t.length > 1 && !TOPIC_STOP.has(t) && !/^\d{1,2}$/.test(t));
    const reqTopics = topicTokens(r.requirement ?? '');
    // topicality is evaluated against the matched LINE, not the quoted
    // fragment — the citation contract makes the fragment a line-LOCATOR
    // ('copy a phrase from that line'), so the line is the evidence and the
    // phrase only identifies it. fragment-level topicality produced a real
    // false-negative class in production: tenure requirements ('10+ years of
    // enterprise architecture') were voided because the model anchored on the
    // duration half of a line whose enterprise-transformation half carried
    // the topic — the quote was verbatim, the verdict correct, and
    // enforcement inverted it. only the unambiguous single-line case expands:
    // an anchor repeated across lines cannot be honestly attributed, so the
    // fragment stands alone there (conservative).
    const evTokens = new Set(topicTokens(evidence));
    if (grounded && evNorm.length >= 8) {
      const matched = linesNorm.filter((ln) => (` ${ln} `).includes(` ${evNorm} `));
      if (matched.length === 1) {
        for (const t of topicTokens(matched[0])) evTokens.add(t);
      }
    }
    // plural-and-version-only stemming — the endgame after 8 adversarial
    // review rounds: every richer inflection set produced a false-positive
    // in the danger direction (rest+ful admitted rest/restaurant-shaped
    // claims in spirit; 'd' for manage/managed read system/systemd as the
    // same technology). false-negatives are the honesty-safe direction —
    // a voided quote downgrades where skills-rescue can recover — while a
    // false-positive inflates a verdict and breaks the feature's premise.
    // plurals and version digits are the only extension classes with no
    // known cross-technology collision.
    const INFLECTIONS = /^(s|es|ies|\d+(\.\d+)*)$/;
    const stemMatch = (t) => {
      if (t.length < 4) return false;
      return [...evTokens].some((e) => {
        if (e.length < 4 || e === t) return false;
        const [shorter, longer] = t.length <= e.length ? [t, e] : [e, t];
        if (!longer.startsWith(shorter)) return false;
        return INFLECTIONS.test(longer.slice(shorter.length));
      });
    };
    // alphabetic topics govern when they exist: a coincidental digit —
    // above all a calendar year, which every line written that year carries —
    // must never evidence an unrelated requirement ('customer service in
    // 2024' vs the 2024 building code). digit tokens are evidence only for
    // requirements with no alphabetic topic at all, where the number IS the
    // topic ('AS 1940' — 'as' is a stopword). exact match only for digits:
    // stemming a number is meaningless.
    const alphaReq = reqTopics.filter((t) => /\p{L}/u.test(t));
    const digitReq = reqTopics.filter((t) => !/\p{L}/u.test(t));
    // non-year digit identifiers (27001 in ISO 27001) supplement alphabetic
    // topics: 'led the 27001 audit' is honest evidence without naming the
    // issuer. year-shaped digits never supplement — the calendar collision
    // is exactly what alpha-priority exists to kill.
    const digitHit = (t) => evTokens.has(t);
    // 4+ digits only: three-digit numbers ('100') appear in every resume as
    // budgets, percentages and counts, and would supplement-match anything.
    const nonYearDigitHit = digitReq.filter((t) => t.length >= 4 && !/^(19|20)\d{2}$/.test(t)).some(digitHit);
    let topical = reqTopics.length === 0
      || (alphaReq.length > 0
        ? alphaReq.some((t) => evTokens.has(t) || stemMatch(t)) || nonYearDigitHit
        : digitReq.some(digitHit));
    // reqTopics empty means the requirement itself carries no topic vocabulary
    // — with one exception: pure-tenure requirements ('10+ years of work
    // experience') are ALL stopwords and digits, so the topic test is empty
    // and anything passes. there the duration IS the topic: the evidence must
    // carry a years-duration at least as large, or a three-year line evidences
    // a ten-year claim. unparseable durations (date ranges) fail closed —
    // the conservative direction, recoverable by better anchoring.
    // raw text, not normalized: normalization deletes the decimal point
    // ('1.5 years' -> '1 5 years') and an integer regex would read five.
    // the dash class covers unicode hyphen variants — '10-year' written
    // with a nonbreaking hyphen (U+2011) still reads as a duration.
    // tenure numbers are 1-2 digits — no career spans three. without the
    // width constraint a standards identifier adjacent to a duration reads
    // as a range floor: 'ISO 27001 – 5 years of audit experience' would
    // demand 27001 years.
    // the duration must start a free-standing numeric token: glued to
    // letters it is an identifier fragment ('EC2 - 8 years' is not a 2-to-8
    // range), and glued to a decimal point it is a section suffix ('1910.7
    // – 10 years' is a CFR section, not a seven-year floor). abbreviation
    // dots stay legal — 'Min.5 years' is a minimum, not a decimal.
    const TENURE_RE = /(?<!\w)(?<!\d\.)(\d{1,2}(?:\.\d+)?)\s*\+?\s*[-‐‑‒–—]?\s*(?:years?|yrs?)\b/i;
    const TENURE_RANGE_RE = /(?<!\w)(?<!\d\.)(\d{1,2}(?:\.\d+)?)\s*(?:[-‐‑‒–—]|to)\s*\d{1,2}(?:\.\d+)?\s*(?:years?|yrs?)\b/i;
    // ranges floor at the FIRST number: '3-5 years' is satisfied at three —
    // scanning for the single-number pattern finds the upper bound instead
    // and rejects honest evidence at the floor.
    // ranges flatten to their FLOOR before any scanning: '3-5 years'
    // establishes three years, never five — the upper bound is a hope, not
    // evidence. flattening first means the single-number scan never sees
    // the upper bound at all.
    const flattenRanges = (txt) => String(txt).replace(new RegExp(TENURE_RANGE_RE.source, 'gi'), '$1 years');
    const tenureNumbers = (txt) =>
      [...flattenRanges(txt).matchAll(new RegExp(TENURE_RE.source, 'gi'))].map((m) => parseFloat(m[1]));
    // requirement side reads the WEAKEST floor present, and the reason is
    // the enforcement principle itself: void only the verified-wrong. a
    // requirement mixing durations ('10 years with 3-5 in python', or '5
    // required, 8 preferred') is a conjunction or a set of alternatives —
    // a citation bearing one number cannot be PROVEN insufficient against
    // the compound, only against the weakest reading. the strictest reading
    // voided verified-RIGHT evidence: 5 years against '5 required, 8
    // preferred' is a valid met that max-reading destroyed. single-duration
    // requirements — the common case — are unaffected either way.
    const tenureFloor = (txt) => {
      const all = tenureNumbers(txt);
      return all.length > 0 ? String(Math.min(...all)) : undefined;
    };
    // evidence reads the MAXIMUM claim for a different reason: enforcement
    // voids only what is verified-wrong. a line holding several durations
    // ('8 years of python … a 2-year migration') is ambiguous, not false —
    // it is verified-insufficient only when even its best reading falls
    // short. a quote repeated across lines is supported when any matched
    // line carries it.
    const tenureMax = (txt) => {
      const all = tenureNumbers(txt);
      return all.length > 0 ? String(Math.max(...all)) : undefined;
    };
    const tenureN = tenureFloor(r.requirement ?? '');
    if (tenureN != null) {
      const evYears = tenureMax(evidence);
      // the fragment alone rarely carries the duration — the raw line does
      // (raw, because normalization destroys decimals the same way). only
      // the unambiguous single matched line counts, consistent with the
      // expansion rule above.
      const lineYears = grounded && evNorm.length >= 8
        ? tenureMax(linePairs.filter((p) => (` ${p.norm} `).includes(` ${evNorm} `)).map((p) => p.raw).join('\n'))
        : undefined;
      const durations = [evYears, lineYears].filter((y) => y != null).map((y) => parseFloat(y));
      const sufficient = durations.some((y) => y >= parseFloat(tenureN));
      if (reqTopics.length === 0) {
        // pure-tenure requirements ('10+ years of work experience') are ALL
        // stopwords and digits — the duration IS the topic and must be
        // evidenced. unparseable durations fail closed: the conservative
        // direction, recoverable by better anchoring.
        // a citation carrying an insufficient duration is still honest
        // PARTIAL evidence — it stands for a partly-met verdict; only a met
        // overclaim is voided.
        topical = sufficient || (verdict !== 'met' && durations.length > 0);
      } else if (durations.length > 0 && !sufficient && verdict === 'met') {
        // mixed requirement with a tenure floor ('5+ years of kubernetes'):
        // a citation that actively shows FEWER years is verified-wrong.
        // absence of duration information is neutral — resume skill lines
        // rarely restate years, so voiding them all would mass-produce
        // false negatives.
        topical = false;
      }
    }
    const topicalGrounded = grounded && topical;
    let note = typeof r.note === 'string' ? r.note.slice(0, 240) : '';
    let finalEvidence = topicalGrounded ? evidence : '';
    if (topicalGrounded) {
      // the model is instructed to anchor short; expand the anchor to its
      // full source line for display. ONLY when exactly one line contains it:
      // an anchor repeated across lines cannot be honestly attributed to one
      // of them, and quoting the wrong line against the verdict is worse than
      // showing the verified anchor fragment as-is.
      const anchorNorm = normalize(evidence);
      const matching = (corpus.lines ?? []).filter((l) => corpusHasVerbatim(normalize(l), anchorNorm));
      if (matching.length === 1 && normalize(matching[0]) !== anchorNorm) finalEvidence = matching[0].trim();
    }
    let evidenceKind = 'quote';
    // coherence under enforcement: when the verdict flips to missing, the
    // model's note — written to justify the original verdict — becomes a
    // contradiction ("missing" beside "resume shows 6 years in Go"). the
    // downgrade reason replaces it: that the cited line is absent IS the
    // trust story, and it is the only honest thing to say.
    const flipped = verdict !== 'missing' && !topicalGrounded;
    if (flipped) {
      verdict = 'missing';
      // the note must never lie about why: a quote can fail grounding two
      // ways — absent from the resume, or present but too short to verify
      // (the length floor rejects sub-8-char quotes before containment is
      // even checked). check actual containment so each case says the true
      // thing.
      if (!evidence) {
        note = 'No supporting line found in your resume.';
      } else if (grounded && !topical) {
        note = 'The AI cited a real resume line — but the checker could not verify that the line is about this requirement (it may use different wording), so the claim was voided rather than trusted';
      } else {
        // three distinct failure modes, three honest notes. a quote can fail
        // per-line grounding because it is absent entirely, because it exists
        // but only split across separate lines (the citation contract is one
        // continuous line — a composite of adjacent lines is not a citation),
        // or because it is too short to verify. blame length only when length
        // is actually the cause.
        const inLine = linesNorm.some((ln) => (` ${ln} `).includes(` ${evNorm} `));
        const inCorpus = corpusHasVerbatim(corpus.normalized, evNorm);
        note = inLine
          ? 'The AI cited a line too short to verify — evidence must be a substantial verbatim resume line.'
          : inCorpus
            ? 'The cited words exist in your resume, but not as one continuous line — the claim was voided.'
            : 'The AI cited a line for this — but that line is not in your resume, so the claim was voided.';
      }
    }
    // deterministic rescue: small models miss skills that are literally listed.
    // if the requirement names a skill the user has in their skills list, the
    // verdict is at least partly-met — the list is verbatim user data, no model
    // judgment needed. mirrors the scan scorer's deterministic philosophy.
    if (verdict === 'missing') {
      const reqNorm = normalize(r.requirement ?? '');
      const hit = skillsList.find((skill) => {
        const sk = normalize(skill);
        // boundary-aware: substring matching finds テスト inside コンテスト
        // (cjk has no spaces, so false negatives are possible — but a rescue
        // that doesn't fire is safe; a rescue that fires wrongly is not).
        if (sk.length <= 2) return false;
        if (corpusHasVerbatim(reqNorm, sk)) return true;
        // version-glued forms exist only because normalization glues version
        // digits onto the canonicalized language tokens: requirement 'c++17'
        // becomes 'cplusplus17'. a versioned dialect of the language IS the
        // language — but the suffix rule must stay scoped to those two tokens:
        // generalizing it rescues soc2 audits for a soc skill, which is wrong.
        if (sk !== 'cplusplus' && sk !== 'csharp') return false;
        return new RegExp(`(?:^| )${sk}\\d+(?: |$)`).test(` ${reqNorm} `);
      });
      if (hit) {
        verdict = 'partly-met';
        finalEvidence = `Listed in skills: ${hit}`;
        evidenceKind = 'skills-list';
        // the model's note was written for a missing verdict — it contradicts
        // the rescue evidence ("resume does not mention kubernetes" beside a
        // skills-list citation). replace, don't append.
        note = `${hit} appears in your skills list but not in experience bullets — consider evidencing it.`;
      }
    }
    return {
      requirement: String(r.requirement ?? '').slice(0, 200),
      importance: r.importance === 'must-have' ? 'must-have' : 'nice-to-have',
      verdict,
      evidence: finalEvidence,
      evidenceKind,
      note,
    };
  });
}

export async function deepCheckJob(job, profile, { timeoutMs = 180000 } = {}) {
  const corpus = resumeCorpus(profile);
  const jdText = stripModelDirectives(stripHtmlTags(decodeHtmlEntities(`${job.title ?? ''} at ${job.company ?? ''}\n${job.description ?? ''}`))).text.slice(0, 3500);
  const key = cacheKey(jdText, corpus.raw);
  const hit = checkCache.get(key);
  if (hit) return { ...hit, cached: true };
  const system = `You compare a resume against a job description. Output ONLY valid json, no commentary.
The json shape is exactly like this example:
${EXEMPLAR}
Rules: verdict is one of met, partly-met, missing. importance is one of must-have, nice-to-have. For each requirement: FIRST find the single resume line that best matches it and copy a short distinctive phrase of 3 to 8 consecutive words from that line verbatim into evidence (the whole line when the line itself is short) — the phrase must actually mention the requirement topic; if no resume line mentions it, evidence is empty string and verdict is missing. THEN decide the verdict from that evidence alone. Keep each note under 12 words. Extract 4 to 8 requirements from the actual job description, most important first. Do not copy the example requirements — analyze the real inputs.`;
  const resumeText = corpus.raw.slice(0, 8000);
  const inputTruncated = corpus.raw.length > 8000 || `${job.title ?? ''} at ${job.company ?? ''}\n${job.description ?? ''}`.length > 3500;
  const user = `JOB DESCRIPTION:\n${jdText}\n\nRESUME TEXT:\n${resumeText}`;
  const out = await chatCompletion(
    [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    { jsonMode: true, maxTokens: 800, timeoutMs, temperature: 0.1 },
  );
  if (!out?.ok) {
    return { ok: false, error: out?.error ?? 'inference unavailable', requirements: [] };
  }
  let parsed;
  try {
    // small models drift shape in three observed ways: markdown fences, a bare
    // array instead of the object, trailing prose after the json. normalize all.
    let raw = typeof out.content === 'string' ? out.content : '';
    raw = raw.replace(/```(?:json)?/g, '');
    const objStart = raw.indexOf('{');
    const arrStart = raw.indexOf('[');
    const start = objStart >= 0 && (arrStart < 0 || objStart < arrStart) ? objStart : arrStart;
    if (start < 0) return { ok: false, error: 'model returned no json', requirements: [] };
    raw = raw.slice(start);
    // trim trailing prose after the final closing bracket of the payload
    const lastClose = Math.max(raw.lastIndexOf('}'), raw.lastIndexOf(']'));
    parsed = JSON.parse(raw.slice(0, lastClose + 1));
  } catch {
    return { ok: false, error: 'model returned malformed json', requirements: [] };
  }
  const rawReqsAll = Array.isArray(parsed) ? parsed : Array.isArray(parsed.requirements) ? parsed.requirements : [];
  // salvaged rows may lack a verdict entirely (truncated mid-row) — a row
  // without a verdict is UNJUDGED, and must never enter enforcement where it
  // would default to missing and get cached as one. incomplete batches stay
  // uncached exactly as the existing invariant requires.
  const rawReqs = rawReqsAll.filter((r) => ['met', 'partly-met', 'missing'].includes(r?.verdict));
  // rows dropped by the verdict filter are requirements the user asked about
  // and the model never judged — silent disappearance is how 'all 3 unchecked
  // were must-haves' happens invisibly (#389). disclose the count; the client
  // can then say 'N requirements unjudged — re-run' instead of presenting a
  // deceptively complete-looking partial verdict.
  const unjudgedCount = rawReqsAll.length - rawReqs.length;
  const skillsList = (profile.skills ?? []).map((s) => String(s)).filter(Boolean);
  const requirements = enforceVerdicts(rawReqs, corpus, skillsList);

  const met = requirements.filter((r) => r.verdict === 'met').length;
  const partly = requirements.filter((r) => r.verdict === 'partly-met').length;
  const mustMissing = requirements.filter((r) => r.importance === 'must-have' && r.verdict === 'missing').length;
  const result = {
    ok: true,
    requirements,
    summary: typeof parsed.overallFit === 'string' ? parsed.overallFit.slice(0, 300) : '',
    counts: { met, partly, missing: requirements.length - met - partly, mustMissing, total: requirements.length },
    // truncation is disclosed, never silent: evidence past the input cap can
    // produce false 'missing' verdicts, and the user deserves to know the
    // check saw only part of their resume.
    inputTruncated,
    unjudgedCount,
  };
  // partial batches must not cache: a cached truncated verdict would serve
  // the same incomplete judgment on every re-run, making recovery impossible
  // — the user could never get their must-haves judged. unjudged rows mean
  // the next run should retry the model, not read cache.
  if (result.counts.total > 0 && unjudgedCount === 0) {
    if (checkCache.size >= CACHE_MAX) {
      // evict oldest-inserted — Map iterates in insertion order
      checkCache.delete(checkCache.keys().next().value);
    }
    checkCache.set(key, result);
    persistVerdictCache();
  }
  return result;
}

export { quoteIsGrounded, corpusHasVerbatim, normalize as normalizeForCheck };

// ——— two-phase batched check (#245) ———
// the single-shot path carries the whole job in one inference: extraction +
// judgment + evidence quotes in one output, on CPU inference that is the
// timeout wall for real-size profiles. the batched path splits it:
//   phase 1 — extraction: JD only (no resume), small output, fast even on
//             the 0.5b model. the requirement skeleton renders immediately.
//   phase 2 — judgment: batches of 2-3 requirements at a time against the
//             resume. each batch inference is small enough to finish well
//             inside the budget, and rows fill in progressively.
// same enforcement layer, same verdicts — the batching changes WHEN results
// arrive, never WHAT they mean.


// ——— heuristic extraction — the decisive fix from three rounds of browser
// e2e evidence: extraction-as-an-LLM-call costs 43-150s+ on CPU inference
// (generation-length-dominated) for output that is nearly verbatim JD
// sentences. deterministic extraction of requirement-shaped lines costs
// milliseconds and never times out. the LLM remains the fallback for JDs
// too unstructured for the heuristic — the feature now lives everywhere,
// with model quality as a bonus rather than a lifeline.

const REQUIREMENT_SECTION = /^\s*(requirements|required qualifications|qualifications|what (we're|we’re|we are) looking for|must[- ]haves?|required skills|minimum qualifications|preferred qualifications|nice[- ]to[- ]haves?|the ideal candidate|you (have|bring|are))\s*:?\s*$/i;
const NONREQ_SECTION = /^\s*(responsibilities|what you'll do|what you’ll do|your impact|about (us|the role|the company)|benefits|perks|compensation|what we offer|the role|the team|equal opportunity)\s*:?\s*$/i;
const REQUIREMENT_PATTERNS = [
  /\b\d+\+?\s*(years?|yrs?)\b/i,
  /\b(experience|experienced)\s+(with|in|of|building|designing|working)\b/i,
  /\b(proficien[ct]|expertise|deep|strong|solid)\b.{0,30}\b(knowledge|understanding|experience|skills?|with|in)\b/i,
  /\b(knowledge|familiarity|understanding)\s+of\b/i,
  /\b(bachelor|master|phd|degree|certification|certified)\b/i,
  /\b(fluent|fluency|native)\s+in\b/i,
  /\b(must|required|nice[- ]to[- ]have|preferred|plus)\s*:/i,
  /\btrack record\b/i,
  /\bproven (ability|experience|track)\b/i,
];
const FILLER_PATTERNS = [
  /team player|fast[- ]paced|passionate|dynamic (team|environment)|exciting opportunity/i,
  /competitive salary|we offer|benefits package|equal opportunity|diversity/i,
  /apply now|join us|why (us|join)/i,
];
const NICE_HINT = /\b(nice[- ]to[- ]have|preferred|plus|bonus|ideally|a plus)\b/i;

export function heuristicExtractRequirements(jdText) {
  // scan-pipeline descriptions arrive flattened (normalizeJob strips newlines)
  // — without sentence segmentation the whole JD is one over-length line and
  // the heuristic finds nothing, silently re-exposing scanned jobs to the LLM
  // wall. split on sentence boundaries and bullet-like separators when lines
  // run long.
  const rawLines = String(jdText ?? '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0);
  const lines = [];
  for (const rl of rawLines) {
    if (rl.length <= 300) { lines.push(rl); continue; }
    const segments = rl.split(/(?<![A-Z])(?<=[.!?])\s+(?=[A-Z0-9•\-*])|\s+[•▪·]\s+|\s+-\s+(?=[A-Z0-9])/).map((s) => s.trim()).filter((s) => s.length > 0);
    lines.push(...segments);
  }
  const out = [];
  const seen = new Set();
  let inReqSection = false;
  let sectionNice = false;
  let inNonReqSection = false;
  for (const rawLine of lines) {
    if (REQUIREMENT_SECTION.test(rawLine)) {
      inReqSection = true;
      inNonReqSection = false;
      sectionNice = /nice|preferred/i.test(rawLine);
      continue;
    }
    if (NONREQ_SECTION.test(rawLine)) {
      inReqSection = false;
      inNonReqSection = true;
      continue;
    }
    // strip bullet markers and leading enumeration
    const line = rawLine.replace(/^[-*•▪·○►▸‣⁃]\s*/, '').replace(/^\d+[.)]\s*/, '').trim();
    const minLen = inReqSection ? 2 : 15;
    if (line.length < minLen || line.length > 300) continue;
    if (FILLER_PATTERNS.some((p) => p.test(line))) continue;
    const requirementShaped = REQUIREMENT_PATTERNS.some((p) => p.test(line));
    // inside a requirements section every bullet is a candidate; outside one,
    // the line must look requirement-shaped on its own — and never inside
    // responsibilities/about sections where the same shapes describe the job
    // rather than the candidate.
    if (inNonReqSection) continue;
    if (/^[-—–_*=#\s.]+$/.test(line)) continue;
    if (!inReqSection && !requirementShaped) continue;
    // requirement-shaped lines inside requirement sections always count;
    // unshaped bullets in requirement sections count too (they are the list)
    const nice = sectionNice || NICE_HINT.test(line);
    const cleaned = line.replace(/\s*\(?(nice[- ]to[- ]have|preferred|a plus|bonus)\)?\s*$/i, '').trim();
    if (cleaned.length < minLen) continue;
    const key = normalize(cleaned);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ requirement: cleaned.slice(0, 200), importance: nice ? 'nice-to-have' : 'must-have' });
    if (out.length >= 8) break;
  }
  return out;
}

const EXTRACT_SYSTEM = `You extract requirements from a job description. Output ONLY valid json, no commentary.
The json shape is exactly: {"requirements":[{"requirement":"5+ years of Go experience","importance":"must-have"},{"requirement":"Kubernetes in production","importance":"nice-to-have"}]}
Rules: importance is one of must-have, nice-to-have. Extract 4 to 8 concrete, checkable requirements from the actual job description, most important first — skills, experience, qualifications. Skip generic filler (team player, fast-paced environment). Do not copy the examples — analyze the real input.`;

export async function extractJobRequirements(job, { timeoutMs = 150000 } = {}) {
  const jdText = stripModelDirectives(stripHtmlTags(decodeHtmlEntities(`${job.title ?? ''} at ${job.company ?? ''}\n${job.description ?? ''}`))).text.slice(0, 3500);
  // heuristic-first: requirement lines are usually literal JD sentences, and
  // the deterministic pass costs milliseconds. the LLM is the fallback for
  // unstructured JDs — three rounds of browser e2e proved extraction-as-an-
  // LLM-call is the feature's single point of death on CPU inference.
  const heuristic = heuristicExtractRequirements(jdText);
  if (heuristic.length >= 3) {
    return { ok: true, requirements: heuristic, extractionPartial: false, extractionMethod: 'heuristic' };
  }
  const out = await chatCompletion(
    [
      { role: 'system', content: EXTRACT_SYSTEM },
      { role: 'user', content: `JOB DESCRIPTION:\n${jdText}` },
    ],
    { jsonMode: true, maxTokens: 350, timeoutMs, temperature: 0.1 },
  );
  if (!out?.ok) {
    // the model being down must never kill requirements the heuristic DID
    // find — partial deterministic truth beats total failure
    if (heuristic.length > 0) {
      return { ok: true, requirements: heuristic, extractionPartial: true, extractionMethod: 'heuristic-partial' };
    }
    return { ok: false, error: out?.error ?? 'inference unavailable', requirements: [] };
  }
  const parsed = parseModelJson(out.content);
  if (!parsed) return { ok: false, error: 'model returned malformed json', requirements: [] };
  const rawReqs = Array.isArray(parsed) ? parsed : Array.isArray(parsed.requirements) ? parsed.requirements : [];
  const requirements = rawReqs.slice(0, 10)
    .map((r) => ({
      requirement: String(r.requirement ?? '').slice(0, 200).trim(),
      importance: r.importance === 'must-have' ? 'must-have' : 'nice-to-have',
    }))
    .filter((r) => r.requirement.length > 3);
  // salvaged extractions are recovered, never complete — the client must be
  // able to say so honestly rather than implying the omitted requirements
  // don't exist.
  return { ok: true, requirements, extractionPartial: parsed.salvagedPartial === true, extractionMethod: 'llm' };
}

function parseModelJson(content) {
  try {
    let raw = typeof content === 'string' ? content : '';
    raw = raw.replace(/```(?:json)?/g, '');
    const objStart = raw.indexOf('{');
    const arrStart = raw.indexOf('[');
    const start = objStart >= 0 && (arrStart < 0 || objStart < arrStart) ? objStart : arrStart;
    if (start < 0) return null;
    raw = raw.slice(start);
    const lastClose = Math.max(raw.lastIndexOf('}'), raw.lastIndexOf(']'));
    try {
      return JSON.parse(raw.slice(0, lastClose + 1));
    } catch {
      // token-capped output truncates mid-json — but every COMPLETE inner
      // object before the cut is real work the model already did. salvage
      // balanced requirement-shaped objects rather than rejecting the whole
      // list: partial extraction still feeds progressive rendering, and the
      // alternative is the feature dying on exactly the small models the
      // caps exist for.
      // wrapper-agnostic: bare-array output has no outer object, so depth
      // bookkeeping can't distinguish inner rows. scan EVERY balanced brace
      // object — the truncated wrapper never closes, so only complete rows
      // can ever parse. partial: the list is recovered, never complete.
      const salvaged = [];
      const seen = new Set();
      const stack = [];
      for (let i = 0; i < raw.length; i++) {
        const ch = raw[i];
        if (ch === '{') stack.push(i);
        else if (ch === '}' && stack.length > 0) {
          const start = stack.pop();
          // innermost-close-first: nested spans are attempted at their own
          // balance point, so complete rows parse wherever they sit — and the
          // truncated wrapper simply never closes.
          try {
            const obj = JSON.parse(raw.slice(start, i + 1));
            if (typeof obj?.requirement === 'string' && !seen.has(obj.requirement)) {
              seen.add(obj.requirement);
              salvaged.push(obj);
            }
          } catch { /* not a standalone object — skip */ }
        }
      }
      return salvaged.length > 0 ? { requirements: salvaged, salvagedPartial: true } : null;
    }
  } catch {
    return null;
  }
}

const JUDGE_SYSTEM = `You compare a resume against specific job requirements. Output ONLY valid json, no commentary.
The json shape is exactly like this example:
${EXEMPLAR}
Rules: verdict is one of met, partly-met, missing. Judge ONLY the requirements given below — no others, no reordering. For each requirement: FIRST find the single resume line that best matches it and copy a short distinctive phrase of 3 to 8 consecutive words from that line verbatim into evidence (the whole line when the line itself is short) — the phrase must actually mention the requirement topic; if no resume line mentions it, evidence is empty string and verdict is missing. THEN decide the verdict from that evidence alone. Keep each note under 12 words.`;

const batchCache = new Map();
const BATCH_CACHE_MAX = 200;

export async function judgeRequirementBatch(job, profile, batch, { timeoutMs = 120000 } = {}) {
  if (!Array.isArray(batch) || batch.length === 0) {
    return { ok: false, error: 'no requirements to judge', requirements: [] };
  }
  // caller-supplied requirement text is inference input — unbounded text is a
  // resource-amplification hole on the model service. cap each item at the
  // same scale extraction itself produces.
  const items = batch.slice(0, 3).map((r) => ({
    requirement: String(r.requirement ?? '').slice(0, 300).trim(),
    importance: r.importance === 'must-have' ? 'must-have' : 'nice-to-have',
  })).filter((r) => r.requirement.length > 0);
  if (items.length === 0) return { ok: false, error: 'no requirements to judge', requirements: [] };

  const corpus = resumeCorpus(profile);
  // cache identity = inference identity (provider+model+logic, same as the
  // single-shot path) + corpus + the requirement/importance PAIRS — a priority
  // change is a different judgment, and a provider switch must never inherit
  // the previous model's verdicts.
  const provider = activeLlmProvider();
  const inferenceId = `${provider?.id ?? 'unknown'}:${provider?.model ?? ''}:${LOGIC_VERSION}`;
  const batchKey = crypto.createHash('sha256')
    .update(inferenceId + '\u0000' + JSON.stringify(items) + '\u0000' + corpus.raw)
    .digest('hex');
  const hit = batchCache.get(batchKey);
  if (hit) return { ...hit, cached: true };

  const reqList = items.map((r, i) => `${i + 1}. [${r.importance}] ${r.requirement}`).join('\n');
  const resumeText = corpus.raw.slice(0, 8000);
  const inputTruncated = corpus.raw.length > 8000;
  const user = `REQUIREMENTS TO JUDGE:\n${reqList}\n\nRESUME TEXT:\n${resumeText}`;
  // #387: one retry on transient failure — the hosted free-tier fifo queue
  // produces exactly the 'batch failed' storm production dogfooding showed,
  // and every unchecked row was a must-have. a single retry absorbs queue
  // turbulence without masking persistent outages (the second failure still
  // surfaces honestly).
  const invoke = () => chatCompletion(
    [
      { role: 'system', content: JUDGE_SYSTEM },
      { role: 'user', content: user },
    ],
    { jsonMode: true, maxTokens: 400, timeoutMs, temperature: 0.1 },
  );
  let out = await invoke();
  if (!out?.ok) {
    await new Promise((r) => setTimeout(r, 2500));
    out = await invoke();
  }
  if (!out?.ok) return { ok: false, error: out?.error ?? 'inference unavailable', requirements: [] };
  let parsed = parseModelJson(out.content);
  if (!parsed) {
    // malformed json is the small-model truncation signature — one retry at
    // the same settings costs little and often lands cleaner
    await new Promise((r) => setTimeout(r, 1500));
    const retryOut = await invoke();
    if (retryOut?.ok) parsed = parseModelJson(retryOut.content);
  }
  if (!parsed) return { ok: false, error: 'model returned malformed json', requirements: [] };
  const rawReqs = Array.isArray(parsed) ? parsed : Array.isArray(parsed.requirements) ? parsed.requirements : [];
  const skillsList = (profile.skills ?? []).map((s) => String(s)).filter(Boolean);
  // THE SAME enforcement layer as the single-shot path — verdicts mean the
  // same thing however they were produced.
  const enforced = enforceVerdicts(rawReqs, corpus, skillsList, 3);

  // alignment is by REQUIREMENT TEXT, never position: small models skip and
  // reorder rows, and a positional read would pin a verified Go quote onto
  // the Kubernetes row. a batch item no verdict text-matches is UNJUDGED —
  // omitted from the response so the client keeps it pending, never recorded
  // as a false missing (and never cached as one: incomplete batches are not
  // cached at all).
  const used = new Set();
  const matchVerdict = (reqText) => {
    const want = normalize(reqText);
    let best = -1;
    let bestScore = 0;
    enforced.forEach((e, idx) => {
      if (used.has(idx)) return;
      const got = normalize(e.requirement ?? '');
      if (!got) return;
      let score = 0;
      if (got === want) score = 100;
      else if (want.includes(got) || got.includes(want)) score = 60 + Math.min(got.length, want.length) / 100;
      else {
        // token overlap as a weak last resort — small models lightly rephrase
        const wt = new Set(want.split(' ').filter((t) => t.length > 2));
        const gt = new Set(got.split(' ').filter((t) => t.length > 2));
        const overlap = [...wt].filter((t) => gt.has(t)).length;
        if (wt.size > 0 && overlap / wt.size >= 0.6) score = 30 + overlap;
      }
      if (score > bestScore) { bestScore = score; best = idx; }
    });
    if (best >= 0 && bestScore >= 30) { used.add(best); return enforced[best]; }
    return null;
  };

  const requirements = [];
  let unjudged = 0;
  for (const req of items) {
    const e = matchVerdict(req.requirement);
    if (!e) { unjudged += 1; continue; }
    requirements.push({ ...e, requirement: req.requirement, importance: req.importance });
  }
  const result = { ok: true, requirements, inputTruncated, unjudged };
  // only COMPLETE batches cache — a partial result cached would freeze the
  // unjudged rows out of every retry.
  if (unjudged === 0 && requirements.length > 0) {
    if (batchCache.size >= BATCH_CACHE_MAX) batchCache.delete(batchCache.keys().next().value);
    batchCache.set(batchKey, result);
  }
  return result;
}

// ——— interview prep (#273) ———
// the funnel's last uncovered rejection mode. input is the ENFORCED verdict
// set — every evidence line in it already survived verbatim grounding and
// topicality — so the synthesis only ever recombines proof the enforcement
// layer already trusts. the model's job is reframing, never inventing.

const PREP_SYSTEM = `You prepare a candidate for an interview using only verified evidence. Output ONLY valid json, no commentary.
The json shape is exactly: {"gaps":[{"requirement":"...","probe":"...","honestFraming":"..."}],"strengths":[{"requirement":"...","starMaterial":"..."}],"overallRead":"..."}
Rules: you receive the job's requirements with enforced verdicts. Copy the requirement text verbatim from the input into each row's requirement field. For each partly-met or missing requirement (at most 4): write the probe question the interviewer will most likely ask about it, and an honestFraming that pivots to adjacent verified evidence or a concrete ramp-up plan — NEVER script an answer claiming experience the evidence does not show; an honest adjacent answer outperforms a fabricated yes. For each met requirement that has evidence (at most 4): starMaterial turns the verbatim evidence line into STAR-story raw material the candidate can expand aloud. overallRead is one sentence on how the candidacy honestly shapes up. Keep every field under 40 words. NEVER use quotation marks anywhere except when citing a verified evidence line verbatim — sample answers and framings must be written as indirect guidance, not quoted scripts.`;

export async function generateInterviewPrep(job, profile, verdicts, { timeoutMs = 120000 } = {}) {
  if (!Array.isArray(verdicts) || verdicts.length === 0) {
    return { ok: false, error: 'no verdicts to build prep from', prep: null };
  }
  const items = verdicts.slice(0, 10).map((v) => ({
    requirement: String(v.requirement ?? '').slice(0, 300),
    verdict: ['met', 'partly-met', 'missing'].includes(v.verdict) ? v.verdict : 'missing',
    evidence: String(v.evidence ?? '').slice(0, 300),
    note: String(v.note ?? '').slice(0, 200),
  })).filter((v) => v.requirement.length > 0);
  if (items.length === 0) return { ok: false, error: 'no verdicts to build prep from', prep: null };

  const lines = items.map((v, i) =>
    `${i + 1}. [${v.verdict}] ${v.requirement}${v.evidence ? ` — verified evidence: "${v.evidence}"` : ' — no verified evidence'}${v.note ? ` (${v.note})` : ''}`,
  ).join('\n');
  const user = `ROLE: ${String(job.title ?? '').slice(0, 120)} at ${String(job.company ?? '').slice(0, 120)}\n\nENFORCED REQUIREMENT VERDICTS:\n${lines}`;
  const out = await chatCompletion(
    [
      { role: 'system', content: PREP_SYSTEM },
      { role: 'user', content: user },
    ],
    { jsonMode: true, maxTokens: 600, timeoutMs, temperature: 0.2 },
  );
  if (!out?.ok) return { ok: false, error: out?.error ?? 'inference unavailable', prep: null };
  const parsed = parseModelJson(out.content);
  if (!parsed || typeof parsed !== 'object') return { ok: false, error: 'model returned malformed json', prep: null };

  // enforcement does not end at the verdicts: a fabrication check on the
  // synthesis itself. framings and star material may only reference evidence
  // the enforcement layer already verified — any quoted string in the output
  // that matches NO enforced evidence line is stripped of its quoting so it
  // can never masquerade as a resume citation.
  const evidenceSet = new Set(items.map((v) => normalize(v.evidence)).filter((e) => e.length > 0));
  // grounding is asymmetric: a quote may be the evidence line or a fragment
  // of it (e.includes(n)) — but a quote that EXTENDS an evidence line
  // (n.includes(e)) is the fabrication shape: real citation plus invented
  // continuation. and stripping quote marks is cosmetic — the fabricated
  // talking point survives as plain text. the honest enforcement is row
  // deletion: output carrying an ungrounded citation violated the model's
  // instructions, so the whole row is untrustworthy.
  const quoteCheck = (text) => {
    let trustworthy = true;
    const scrubbed = String(text ?? '').replace(/"([^"]{8,200})"/g, (m, inner) => {
      const n = normalize(inner);
      const grounded = [...evidenceSet].some((e) => n.length > 0 && e.includes(n));
      if (!grounded) trustworthy = false;
      return grounded ? m : inner;
    });
    return { scrubbed, trustworthy };
  };
  const cleanRow = (row) => {
    const probe = quoteCheck(String(row?.probe ?? '').slice(0, 400));
    const framing = quoteCheck(String(row?.honestFraming ?? '').slice(0, 500));
    const star = quoteCheck(String(row?.starMaterial ?? '').slice(0, 500));
    // first-person scripting is the unquotable fabrication shape: 'Yes, I
    // deployed it in a microservices architecture' prescribes claims the
    // enforcement layer cannot verify. framings must be guidance-form —
    // rows opening with first-person scripted answers are dropped.
    const firstPersonScript = /^\s*(yes,?|absolutely,?|sure,?|of course,?)?\s*(i\s+(have|had|am|was|deployed|built|ran|led|managed|scaled|worked|used|designed|implemented|created)|i've|i'm)\b/i.test(framing.scrubbed);
    return {
      requirement: String(row?.requirement ?? '').slice(0, 300),
      probe: probe.scrubbed,
      honestFraming: framing.scrubbed,
      starMaterial: star.scrubbed,
      trustworthy: probe.trustworthy && framing.trustworthy && star.trustworthy && !firstPersonScript,
    };
  };

  // verdict coherence: the model classifies rows itself, and nothing stops
  // it listing a missing skill as a strength. enforcement cross-checks every
  // row against the input verdicts by requirement text — a row contradicting
  // its enforced verdict (or naming no known requirement) is dropped.
  // rows align to input requirements by TEXT with the same tolerance the
  // judge alignment uses — the model legitimately rephrases labels, and an
  // exact-match demand would drop coherent advice. the prompt additionally
  // asks for verbatim copying, so looseness here only ever absorbs wording
  // drift, never fabrication (the verdict coherence check still governs).
  const verdictFor = (reqText) => {
    const want = normalize(reqText);
    let best = null;
    let bestScore = 0;
    for (const v of items) {
      const have = normalize(v.requirement);
      let score = 0;
      if (have === want) score = 100;
      else if (have.length > 0 && (have.includes(want) || want.includes(have))) score = 60 + Math.min(have.length, want.length) / Math.max(have.length, want.length);
      else {
        const wt = new Set(want.split(' ').filter((x) => x.length > 2));
        const ht = new Set(have.split(' ').filter((x) => x.length > 2));
        const overlap = [...wt].filter((x) => ht.has(x)).length;
        if (wt.size > 0 && overlap / wt.size >= 0.6) score = 30 + overlap;
      }
      if (score > bestScore) { bestScore = score; best = v; }
    }
    return bestScore >= 30 ? best : null;
  };
  const coherent = (row, wantGap) => {
    const v = verdictFor(row.requirement);
    if (!v) return false;
    return wantGap ? (v.verdict !== 'met') : (v.verdict === 'met');
  };
  // the row label displayed to the user is ALWAYS the input requirement text,
  // never the model's rephrase: an expanded label ('Go and Kubernetes
  // experience') would display unverified content as a verified strength.
  const canonicalLabel = (row) => verdictFor(row.requirement)?.requirement ?? row.requirement;
  const gaps = (Array.isArray(parsed.gaps) ? parsed.gaps : []).slice(0, 4).map(cleanRow)
    .filter((g) => g.requirement && (g.probe || g.honestFraming) && g.trustworthy && coherent(g, true))
    .map((g) => ({ ...g, requirement: canonicalLabel(g) }));
  const strengths = (Array.isArray(parsed.strengths) ? parsed.strengths : []).slice(0, 4).map(cleanRow)
    .filter((s) => s.requirement && s.starMaterial && s.trustworthy && coherent(s, false))
    .map((s) => ({ ...s, requirement: canonicalLabel(s) }));
  const prep = {
    gaps: gaps.map(({ requirement, probe, honestFraming }) => ({ requirement, probe, honestFraming })),
    strengths: strengths.map(({ requirement, starMaterial }) => ({ requirement, starMaterial })),
    overallRead: quoteCheck(String(parsed.overallRead ?? '').slice(0, 300)).scrubbed,
  };
  if (prep.gaps.length === 0 && prep.strengths.length === 0 && !prep.overallRead) {
    // validation removed every row and the model gave no summary — reporting
    // success would render the prep heading over empty space. honest failure
    // with a retry affordance beats a hollow panel.
    return { ok: false, error: 'the prep output did not survive evidence validation — retry', prep: null };
  }
  return { ok: true, prep };
}

