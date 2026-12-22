/**
 * Zero-Hallucination Bullet Polisher.
 *
 * STRICT CONTRACT: the polisher may only rephrase, reorder, tighten grammar,
 * and normalize punctuation of EXISTING facts. It is forbidden from inventing
 * numbers, tools, employers, dates, or outcomes. Where a bullet describes
 * quantifiable work but carries no metric, it appends an explicit
 * `[Add metric]` placeholder for the USER to fill — never a guessed value.
 */

export type PolishResult = {
  original: string;
  enhanced: string;
  changed: boolean;
  metricPlaceholderAdded: boolean;
  edits: string[];
};

const WEAK_OPENERS: Array<[RegExp, string]> = [
  [/^responsible for\s+/i, ''],
  [/^duties included\s+/i, ''],
  [/^worked on\s+/i, ''],
  [/^helped (?:with|in|to)\s+/i, 'Supported '],
  [/^was responsible for\s+/i, ''],
  [/^involved in\s+/i, ''],
];

const FILLER = /\b(various|several|multiple|etc\.?|and so on)\b/gi;

function normalizeWhitespace(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

function stripBulletGlyphs(s: string): string {
  return s.replace(/^[•\-\*\u2022\u25CF\u00B7]\s*/, '').trim();
}

function capitalizeFirst(s: string): string {
  return s.length ? s[0].toUpperCase() + s.slice(1) : s;
}

function ensureTerminalPeriod(s: string): string {
  return /[.!?]$/.test(s) ? s : s + '.';
}

/** Does the bullet carry any quantified evidence? */
export function hasMetric(s: string): boolean {
  return /\d/.test(s) || /\b(percent|half|doubled|tripled|thousand|lakh|crore|million|billion)\b/i.test(s);
}

/** Does the bullet describe quantifiable work (volume/scale/ownership)? */
function describesQuantifiableWork(s: string): boolean {
  return /\b(managed|handled|processed|recruited|screened|onboarded|coordinated|led|drove|reduced|increased|improved|resolved|conducted|administered|maintained|supported)\b/i.test(s);
}

/** Strong verb upgrades — only when the same verb-family already exists in the text. */
const VERB_UPGRADES: Array<[RegExp, string]> = [
  [/^made\s+/i, 'Delivered '],
  [/^did\s+/i, 'Executed '],
  [/^used\s+/i, 'Applied '],
];

export function polishBullet(input: string): PolishResult {
  const original = input;
  const edits: string[] = [];
  let text = normalizeWhitespace(stripBulletGlyphs(input));

  if (!text) {
    return { original, enhanced: original, changed: false, metricPlaceholderAdded: false, edits };
  }

  for (const [re, replacement] of WEAK_OPENERS) {
    if (re.test(text)) {
      text = text.replace(re, replacement);
      edits.push('Removed weak opener');
      break;
    }
  }
  for (const [re, replacement] of VERB_UPGRADES) {
    if (re.test(text)) {
      text = text.replace(re, replacement);
      edits.push('Strengthened opening verb');
      break;
    }
  }

  const fillerStripped = text.replace(FILLER, (m) => {
    edits.push(`Removed filler "${m}"`);
    return '';
  });
  text = normalizeWhitespace(fillerStripped);

  // dedupe repeated spaces left by filler removal, fix stray commas
  text = text.replace(/\s+,/g, ',').replace(/,\s*,/g, ',').replace(/\s+\./g, '.');
  text = normalizeWhitespace(text);

  text = capitalizeFirst(text);

  let metricPlaceholderAdded = false;
  if (!hasMetric(text) && describesQuantifiableWork(text)) {
    text += ' [Add metric]';
    metricPlaceholderAdded = true;
    edits.push('Flagged missing metric with [Add metric] placeholder');
  }

  text = ensureTerminalPeriod(text).replace(/\.\[Add metric\]\.$/, ' [Add metric].');
  // keep placeholder inside sentence: "[Add metric]." not "..[Add metric]"
  text = text.replace(/\.\s*\[Add metric\]\.$/, ' [Add metric].');

  return {
    original,
    enhanced: text,
    changed: text !== original,
    metricPlaceholderAdded,
    edits,
  };
}

export function polishBullets(inputs: string[]): PolishResult[] {
  return inputs.map(polishBullet);
}

/** Zero-hallucination invariant checker — used in tests AND as a runtime guard. */
export function preservesFacts(original: string, enhanced: string): boolean {
  const nums = (s: string): string[] => (s.match(/\d[\d,.%+]*/g) ?? []).sort();
  const a = nums(original);
  const b = nums(enhanced.replace(/\[Add metric\]/g, ''));
  // every number in the enhanced text must exist in the original — nothing invented
  return b.every((n) => a.includes(n));
}
