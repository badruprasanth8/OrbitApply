// extraction window: the first-N-chars slice silently dropped trailing
// sections — education and certifications sit at the END of senior resumes,
// so profiles lost degrees wholesale (#304). the window keeps the head
// budget for the career narrative and additionally appends the education/
// certification tail whenever it falls beyond the cut, bounded so prompts
// stay small. model cost delta is trivial; the alternative is verdicts
// computed against credentials the user actually has.
const HEAD_BUDGET = 6000;
const TAIL_BUDGET = 2500;
// heading-shaped: the keyword must open a line and close it (or carry a
// colon/dash) — otherwise prose like 'customer education' spends the tail
// budget and the real section is never reached.
const TAIL_SECTION = /(?:^|\n)\s*(education|academic\s+background|qualifications|certifications?|licenses?)\s*[:\n\-—]/i;

export function extractionWindow(text) {
  const safe = String(text ?? '');
  if (safe.length <= HEAD_BUDGET) return safe;
  const head = safe.slice(0, HEAD_BUDGET);
  const rest = safe.slice(HEAD_BUDGET);
  const m = rest.match(TAIL_SECTION);
  if (!m || m.index == null) return head;
  const tail = rest.slice(m.index, m.index + TAIL_BUDGET);
  return `${head}\n...\n${tail}`;
}
