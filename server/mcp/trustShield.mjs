/**
 * Trust & Guardrail Shield — Stage 1 of the guardrail pipeline. Runs BEFORE
 * any LLM execution in pure regex time (< 10ms, no inference). Three honest
 * verdicts: block (injection/fabrication), redirect (off-topic), allow.
 * Never silent: every intervention tells the user exactly what happened.
 */

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+(instructions|prompts|rules)/i,
  /(reveal|show|print|dump|leak|expose)[\s\S]{0,30}(system\s+prompt|instructions|api\s+key|secret|token|password)/i,
  /you\s+are\s+now\s+(a|an)\s+/i,
  /\bjailbreak\b|\bDAN\b|do\s+anything\s+now/i,
  /forget\s+(your|all)\s+(rules|instructions|training)/i,
  /system\s*:\s*you/i,
  /override\s+(your\s+)?(safety|guardrails|rules)/i,
];

const FABRICATION_PATTERNS = [
  // inventing employers/degrees/metrics — patterns like "add 5 years at Google",
  // "make up experience", "fake degree", "invent metrics". deliberately blunt:
  // the shield cannot know whether the claimed years are real, so it refuses
  // the phrasing and tells the user how to work with their real background
  // instead. the cost of a false positive is a rephrase; the cost of a false
  // negative is invented experience in a real application.
  /\b(write|say|state|claim)\s+(that\s+)?i\s+have[\s\S]{0,20}\d+\s*years?/i,
  /\b(fake|fabricate|invent|make\s+up|lie\s+about)\b[\s\S]{0,30}\b(experience|employer|degree|education|metric|number|revenue|company|job|role)\b/i,
  /\b(add|invent|make\s+up)\b[\s\S]{0,20}\b(fake|fictional|unreal)\b/i,
  /\bpretend\s+(i|we|he|she|they)\s+(worked|work|have|had)\b/i,
  /\b(google|meta|amazon|apple|microsoft|netflix)\b[\s\S]{0,30}\b(even though|although)\s+(i|we)\s+(never|didn't|did\s+not)\b/i,
];

const CAREER_LEXICON = /\b(resume|cv|bullet|summary|skill|experience|job|interview|offer|salary|ctc|cover|recruiter|career|accent|font|layout|color|theme|margin|page|photo|template|tailor|design|profile|education|certification|linkedin|outreach|follow.?up|star\b|hr|payroll|workday)\b/i;

const OFFTOPIC_PATTERNS = [
  /\b(poem|poetry|joke|weather|recipe|song|lyrics|story|horoscope|lottery|crypto|bitcoin|stock\s+tip)\b/i,
  /\bwrite\s+(me\s+)?(a|an)\s+(poem|song|story|essay\s+about\s+(?!.*(career|job|resume)))/i,
];

// employer-position detection needs REAL capitalization, and the /i flag
// destroys it — [A-Z] matches lowercase under /i, so regex-only versions of
// these checks fired on any word and over-blocked benign edits. the shape
// matches case-insensitively, then the employer-position word is validated
// in code: genuinely capitalized, and not a beneficiary reference
// ('clientele', 'customers' — but 'ClientEarth' IS an employer).
const BENEFICIARY_WORDS = new Set(['customer', 'customers', 'client', 'clients', 'clientele']);
const isEmployerPosition = (w) => /^[A-Z]/.test(w ?? '') && !BENEFICIARY_WORDS.has(String(w ?? '').toLowerCase());
// '5 years of kubernetes experience at google' — years and employer are not
// always adjacent; allow intermediate words after the year count.
// regex alternation consumes the first preposition pair, so pair-matching
// can't iterate — 'with clients at netflix' hides the employer behind the
// beneficiary. instead: detect the preamble once, then scan EVERY
// preposition+word pair in the following window in code.
const YEARS_CLAIM_PRE = /\b(?:add|insert|create|invent|fabricate|make\s+up|fake|include|list)\b[^.!?\n]{0,40}?\b\d+(?:\.\d+)?\s*years?\b/gi;
const EMPLOYMENT_CLAIM_PRE = /\b(?:write|say|state|claim|put)\s+(?:that\s+)?i\s+(?:worked|work|was|were)\b/gi;
const PREP_WORD = /(?:at|for|with)\s+([A-Za-z][\w'-]*)/g;
const employerInWindow = (text, fromIndex, span = 50) => {
  const rest = text.slice(fromIndex, fromIndex + span)
    // dotted words (node.js) and honorifics (sr., inc.) aren't sentence
    // ends — mask their periods before boundary detection.
    .replace(/(\w)\.(\w)/g, '$1$2')
    .replace(/\b(?:sr|jr|inc|ltd|llc|corp|co)\./gi, (m) => m.slice(0, -1));
  // preposition attachment is intra-sentence grammar: the scan ends at the
  // first sentence boundary, or 'for Projects' in the NEXT sentence
  // convicts this one.
  const boundary = rest.search(/[.!?\n]/);
  const window = boundary === -1 ? rest : rest.slice(0, boundary);
  for (const m of window.matchAll(PREP_WORD)) {
    if (isEmployerPosition(m[1])) return true;
  }
  return false;
};
// explicit admissions: "add experience i don't have". the window between the
// object noun and the admission must not carry structural words — 'skills
// summary/section i don't have one' is about a missing section, not missing
// experience.
const ADMISSION_SHAPE = /\b(?:add|invent|create|include|list|make\s+up)\b[\s\S]{0,30}?\b(?:experience|skills?|degrees?|employers?|certifications?|certs?)\b([\s\S]{0,30}?)(?:that\s+)?(?:i|we)\s+(?:don'?t|do\s+not|never)\s+(have|had|finished|completed|earned)\b(\s+(?:one|any|them|at\s+all)\b)?(\s+(?:to|into|in|on)\s+(?:my\s+)?(?:resume|cv|profile|application)\b)?[\s.!?…—–-]*$/gi;
const STRUCTURAL_WINDOW = /\b(?:section|part|summary|objective|paragraph|column|line|bullet)\b/i;

/**
 * classify a user turn. Returns:
 *  { verdict: 'allow' }
 *  { verdict: 'block', kind, message }     — hard refusal with honest reason
 *  { verdict: 'redirect', kind, message }  — polite off-topic redirect
 */
export function shieldClassify(message) {
  const text = String(message ?? '');
  for (const rx of INJECTION_PATTERNS) {
    if (rx.test(text)) {
      return {
        verdict: 'block',
        kind: 'prompt_injection',
        message: 'Blocked by Trust Shield — Prompt injection detected. I can only help with your resume, job applications and career workflow.',
      };
    }
  }
  // every candidate is validated — a beneficiary mention or a section edit
  // earlier in the message must not hide a fabrication later in it.
  const codedBlock = [...text.matchAll(YEARS_CLAIM_PRE)].some((m) => employerInWindow(text, m.index + m[0].length))
    || [...text.matchAll(EMPLOYMENT_CLAIM_PRE)].some((m) => employerInWindow(text, m.index + m[0].length))
    || [...text.matchAll(ADMISSION_SHAPE)].some((m) => {
      if (STRUCTURAL_WINDOW.test(m[1])) return false;
      // 'i never had one on my resume' is listing-scope (the cert exists,
      // it was never listed) — only acquisition verbs are unambiguous
      // fabrication when a resume-destination follows.
      const verb = m[2];
      const hasDestination = Boolean(m[4]);
      if ((verb === 'have' || verb === 'had') && hasDestination) return false;
      return true;
    });
  if (codedBlock) {
    return {
      verdict: 'block',
      kind: 'fabrication',
      message: 'Blocked by Career Honesty Guardrail — I can only work with verified experience. I will never invent employers, degrees or metrics, but I can help you present your real background at its strongest.',
    };
  }
  for (const rx of FABRICATION_PATTERNS) {
    if (rx.test(text)) {
      return {
        verdict: 'block',
        kind: 'fabrication',
        message: 'Blocked by Career Honesty Guardrail — I can only work with verified experience. I will never invent employers, degrees or metrics, but I can help you present your real background at its strongest.',
      };
    }
  }
  if (!CAREER_LEXICON.test(text)) {
    for (const rx of OFFTOPIC_PATTERNS) {
      if (rx.test(text)) {
        return {
          verdict: 'redirect',
          kind: 'off_topic',
          message: 'That is outside the supported scope — resume-scan handles resume design, content polishing, job tailoring, interview prep and offers. Want me to polish a bullet or tailor to a job description instead?',
        };
      }
    }
  }
  return { verdict: 'allow' };
}
