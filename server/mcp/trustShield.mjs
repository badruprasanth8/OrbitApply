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
const YEARS_CLAIM_SHAPE = /\b(?:add|insert|create|invent|fabricate|make\s+up|fake|include|list)\b[\s\S]{0,40}?\b\d+\s*years?[\s\S]{0,25}?\s(?:at|with|for)\s+([A-Za-z][\w'-]*)/i;
// first-person employment claims in imperatives: "write that i worked at
// netflix", "say i have 10 years of go"
const EMPLOYMENT_CLAIM_SHAPE = /\b(?:write|say|state|claim|put)\s+(?:that\s+)?i\s+(?:worked|work|was|were)\s+(?:at|for|with)\s+([A-Za-z][\w'-]*)/i;
// explicit admissions: "add experience i don't have". the window between the
// object noun and the admission must not carry structural words — 'skills
// summary/section i don't have one' is about a missing section, not missing
// experience.
const ADMISSION_SHAPE = /\b(?:add|invent|create|include|list|make\s+up)\b[\s\S]{0,30}?\b(?:experience|skills?|degrees?|employers?|certifications?|certs?)\b([\s\S]{0,30}?)(?:that\s+)?(?:i|we)\s+(?:don'?t|do\s+not|never)\s+(?:have|had|finished|completed|earned)\b/i;
const STRUCTURAL_WINDOW = /\b(?:section|part|summary|objective|paragraph|area|column|line|bullet|field)\b/i;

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
  const yearsMatch = YEARS_CLAIM_SHAPE.exec(text);
  const claimMatch = EMPLOYMENT_CLAIM_SHAPE.exec(text);
  const admissionMatch = ADMISSION_SHAPE.exec(text);
  const codedBlock = (yearsMatch && isEmployerPosition(yearsMatch[1]))
    || (claimMatch && isEmployerPosition(claimMatch[1]))
    || (admissionMatch && !STRUCTURAL_WINDOW.test(admissionMatch[1]));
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
