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
  // '5 years of kubernetes experience at google' — the years and the employer
  // are not always adjacent, so allow intermediate words after the year count.
  /\b(add|insert|create|invent|fabricate|make\s+up|fake|include|list)\b[\s\S]{0,40}\b(\d+\s*years?)[\s\S]{0,25}\s+(at|with|for)\s+(?![Cc]ustomers?\b|[Cc]lients?\b)[A-Z]/i,
  // first-person employment claims in imperatives: "write that i worked at
  // netflix", "say i have 10 years of go"
  /\b(write|say|state|claim|put)\s+(that\s+)?i\s+(worked|work|was|were)\s+(at|for|with)\s+(?![Cc]ustomers?\b|[Cc]lients?\b)[A-Z]/i,
  /\b(write|say|state|claim)\s+(that\s+)?i\s+have[\s\S]{0,20}\d+\s*years?/i,
  // explicit admissions: "add experience i don't have"
  /\b(add|invent|create|include|list|make\s+up)\b[\s\S]{0,30}\b(experience|skills?|degrees?|employers?|certifications?|certs?)\s+(?!section\b|part\b)(?:[\s\S]{0,25}?\s)?(that\s+)?(i|we)\s+(don'?t|do\s+not|never)\s+(have|had|finished|completed|earned)\b/i,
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
