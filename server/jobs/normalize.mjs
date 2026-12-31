// skills extraction, salary estimation/parsing/formatting, currency
// conversion, job normalization — moved verbatim from server/index.mjs as
// part of the file-size decomposition (#160). pure move, zero behavior change.

const SKILL_DICTIONARY = [
  'javascript', 'typescript', 'react', 'react native', 'vue', 'angular', 'svelte', 'next.js', 'node.js', 'node',
  'express', 'python', 'django', 'flask', 'fastapi', 'java', 'spring', 'kotlin', 'swift', 'go', 'golang', 'rust',
  'c++', 'c#', '.net', 'php', 'laravel', 'ruby', 'rails', 'sql', 'postgresql', 'mysql', 'mongodb', 'redis',
  'elasticsearch', 'graphql', 'rest', 'aws', 'azure', 'gcp', 'google cloud', 'docker', 'kubernetes', 'terraform',
  'ci/cd', 'jenkins', 'git', 'linux', 'machine learning', 'ml', 'ai', 'deep learning', 'nlp', 'pytorch',
  'tensorflow', 'pandas', 'data analysis', 'data engineering', 'spark', 'kafka', 'airflow', 'dbt', 'tableau',
  'power bi', 'excel', 'figma', 'sketch', 'ui/ux', 'ux', 'product management', 'agile', 'scrum', 'jira',
  'seo', 'sem', 'marketing', 'content marketing', 'copywriting', 'salesforce', 'hubspot', 'devops', 'sre',
  'security', 'penetration testing', 'blockchain', 'solidity', 'web3', 'rust', 'microservices', 'serverless',
  'tailwind', 'css', 'html', 'sass', 'redux', 'webpack', 'vite', 'testing', 'jest', 'cypress', 'playwright',
  'electron', 'webassembly', 'wasm', 'three.js', 'leadership', 'communication', 'mentoring', 'recruiting',
  'accounting', 'finance', 'fp&a', 'analytics', 'statistics', 'r', 'matlab', 'scala', 'haskell', 'elixir',
];

/** decode the standard HTML entity layer — job-board feeds double-encode
 * descriptions (&lt;p&gt; arrives literally, so the tag-strip regex never
 * matches and the extraction model drowns in entity junk — production-verified
 * dec 31: inventory deep-checks failed fast on exactly this shape). handles
 * the named five plus numeric/hex references; anything unknown passes through
 * unchanged, since a wrong decode is worse than a visible artifact. */
/** strip REAL html tags only — a bare /<[^>]+>/ eats legitimate angle-bracket
 * text in pasted or plain-text descriptions ('C++ template <iostream> args',
 * 'senior <staff> engineer' bullet notation), deleting the requirement itself
 * (review-verified). matching only known tag names keeps html stripping honest
 * and leaves every other bracket pair intact. */
const HTML_TAG_RE = /<\/?(?:p|div|span|br|hr|b|i|em|strong|u|ul|ol|li|h[1-6]|a|img|table|thead|tbody|tr|td|th|section|article|header|footer|nav|blockquote|pre|code|figure|figcaption|dl|dt|dd|small|sub|sup|font|center|mark|wbr|abbr|time|details|summary|kbd|ins|del)(?=[\s/>])[^>]*>/gi;
// html comments are unambiguous — no legitimate job-description text uses
// the <!-- --> shape, so unlike angle brackets they strip unconditionally.
const HTML_COMMENT_RE = /<!--[\s\S]*?-->/g;
export function stripHtmlTags(text) {
  return String(text || '').replace(HTML_COMMENT_RE, ' ').replace(HTML_TAG_RE, ' ');
}

export function decodeHtmlEntities(text) {
  if (!text || text.indexOf('&') === -1) return text || '';
  const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', bull: '•', middot: '·', copy: '©', reg: '®', trade: '™', euro: '€', pound: '£' };
  return String(text).replace(/&(#[0-9]{1,6}|#x[0-9a-fA-F]{1,5}|[a-zA-Z]{2,10});/g, (m, body) => {
    if (body[0] === '#') {
      const cp = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return cp >= 32 && cp <= 0x10FFFF ? String.fromCodePoint(cp) : m;
    }
    return Object.prototype.hasOwnProperty.call(named, body) ? named[body] : m;
  });
}

export function extractSkills(text) {
  const lower = ` ${text.toLowerCase()} `;
  const found = new Set();
  for (const skill of SKILL_DICTIONARY) {
    const needle = skill.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(^|[^a-z0-9+#.])${needle}([^a-z0-9+#]|$)`, 'i');
    if (re.test(lower)) {
      found.add(skill === 'node' ? 'node.js' : skill === 'golang' ? 'go' : skill);
    }
  }
  return [...found].slice(0, 12);
}

export function estimateSalary(title) {
  const t = title.toLowerCase();
  let base = 85000;
  if (/senior|sr\.?|lead|principal|staff/.test(t)) base = 145000;
  else if (/junior|jr\.?|intern|entry/.test(t)) base = 62000;
  else if (/manager|director|head/.test(t)) base = 130000;
  if (/engineer|developer|architect|devops|sre/.test(t)) base += 15000;
  if (/machine learning|ai|data scien/.test(t)) base += 20000;
  // deterministic per-title spread — random jitter made the same job show a
  // different salary on every scan, which is indistinguishable from a live
  // market signal it absolutely is not
  let hash = 0;
  for (const ch of t) hash = (hash * 31 + ch.charCodeAt(0)) % 20000;
  return { min: base + hash, max: base + hash + 35000 };
}

export function parseSalaryText(text) {
  if (!text) return null;
  const flat = text.replace(/,/g, '');
  // indian conventions first — lakh-based figures are unambiguous and the
  // us-style pattern below would mangle them ('12-18 LPA' reads as $12k-$18k)
  const lpa = flat.match(/[₹]?\s?(\d+(?:\.\d+)?)\s*(?:l|lpa|lakh|lakhs)?[\s-–—]+(?:to\s*)?[₹]?\s?(\d+(?:\.\d+)?)\s*(l|lpa|lakh|lakhs)\b/i);
  if (lpa) {
    const lo = Math.round(parseFloat(lpa[1]) * 100000);
    const hi = Math.round(parseFloat(lpa[2]) * 100000);
    if (lo >= 100000 && hi >= lo) return { min: lo, max: hi, currency: 'INR' };
  }
  // absolute rupee figures: ₹6,00,000 – ₹9,00,000 (commas already stripped)
  const inr = flat.match(/[₹]\s?(\d{5,7})[\s-–—]+(?:to\s*)?[₹]?\s?(\d{5,7})/);
  if (inr) {
    const lo = parseInt(inr[1], 10);
    const hi = parseInt(inr[2], 10);
    if (lo >= 100000 && hi >= lo) return { min: lo, max: hi, currency: 'INR' };
  }
  const m = flat.match(/[\$€£]?\s?(\d{1,3}(?:\.\d+)?)k?[\s-–—]+(?:to)?\s*[\$€£]?\s?(\d{1,3}(?:\.\d+)?)k/i);
  if (m) {
    let lo = Math.round(parseFloat(m[1]) * (parseFloat(m[1]) < 1000 ? 1000 : 1));
    let hi = Math.round(parseFloat(m[2]) * (parseFloat(m[2]) < 1000 ? 1000 : 1));
    // currency honesty: a € or £ range must not become dollars downstream —
    // read the symbol in the matched span itself
    const span = String(m[0]);
    const currency = span.includes('€') ? 'EUR' : span.includes('£') ? 'GBP' : undefined;
    // pay-period honesty — same clause discipline as the copilot offer
    // parser: test only the range's own clause, never the whole posting, so
    // a bonus's period ('plus monthly bonus', 'annual bonus') cannot distort
    // base pay in either direction. postings state the period after the
    // range; the window is the remainder of the clause.
    const afterIdx = (m.index ?? 0) + span.length;
    // comp-structure phrases — 'with monthly bonus', 'plus equity grants' —
    // are a unit: [with|plus]? [cadence]* comp-noun. the cadence inside the
    // phrase describes the comp, never the base salary, so the phrase must
    // never leak into the pay-period windows. matched as a span because the
    // cadence word PRECEDES the noun — cutting at the noun leaves the
    // cadence behind (the round-6/7 bug class).
    const COMP_NOUN = 'bonus|allowance|ote|otc|incentive|commission|equity|grants?|stipend|espp|rsus?|sign-?on';
    const CADENCE = '(?:monthly|weekly|annually?|quarterly|bi-?\\s*weekly|yearly|fortnightly)';
    const compRe = new RegExp('\\b(?:with|plus)\\b\\s+(?:[\\w-]+\\s+){0,2}(?:' + COMP_NOUN + ')\\b|(?:' + CADENCE + '\\s+)+(?:[\\w-]+\\s+){0,2}(?:' + COMP_NOUN + ')\\b|\\b(?:' + COMP_NOUN + ')\\b', 'i');
    const after = flat.slice(afterIdx);
    const hardStops = ['+', ';', '.', '\n'].map((ch) => after.indexOf(ch)).filter((i) => i >= 0);
    // comp-structure words bound the clause too: 'plus monthly bonus',
    // 'with annual bonus' — the bonus's period is not the base range's
    // after-direction: everything from the comp-phrase start onward is comp
    // tail — real period info precedes the introducer in well-formed postings
    const cmA = compRe.exec(after);
    const wordStop = cmA ? cmA.index : -1;
    if (wordStop >= 0) hardStops.push(wordStop);
    const clause = hardStops.length > 0 ? after.slice(0, Math.min(...hardStops)) : after;
    const window = clause.slice(0, 40);
    // the window extends before the range too — postings lead with the label
    // ('monthly salary: €5k-6k'). the before-direction is clause-scoped BUT
    // abbreviations are not sentence ends: 'approx.' or 'incl.' must not cut
    // a label from its range. cut only at sentence-final periods — those
    // followed by whitespace+capital/digit/currency or end-of-text
    const beforeRaw = flat.slice(Math.max(0, (m.index ?? 0) - 45), m.index ?? 0);
    const sentenceCut = (() => {
      for (let i = beforeRaw.length - 1; i > 0; i--) {
        const ch = beforeRaw[i];
        if (ch === '+' || ch === ';' || ch === '\n') return i;
        if (ch === '.') {
          const rest = beforeRaw.slice(i + 1);
          // abbreviation check: approx./incl./etc./vs. never end a clause here
          const wordBefore = beforeRaw.slice(Math.max(0, i - 8), i).toLowerCase();
          if (/(approx|incl|etc|vs|est|no)$/.test(wordBefore.trimEnd().replace(/\.$/, '')) || /\b(approx|incl|etc|vs|est)$/.test(wordBefore)) continue;
          if (/^\s*$/.test(rest) || /^\s*[A-Z0-9$€£₹]/.test(rest)) return i;
        }
      }
      return -1;
    })();
    // comp-structure words bound the before-direction too: 'monthly bonus
    // plus base salary' — the bonus's period never reaches the base
    const before0 = sentenceCut >= 0 ? beforeRaw.slice(sentenceCut + 1) : beforeRaw;
    // before-direction: excise the comp phrase — what follows it (', base
    // salary:') is the salary label, what precedes it is an earlier clause
    const cmB = compRe.exec(before0);
    const beforeFinal = cmB ? (before0.slice(0, cmB.index) + ' ' + before0.slice(cmB.index + cmB[0].length)) : before0;
    // before and after test SEPARATELY — joining them manufactures phantom
    // constructions: 'paid' before + 'monthly' after is not 'paid monthly'
    // ('you will be paid €5k-6k monthly' is a monthly RATE, not a schedule).
    // '-able' schedule forms strip too: 'payable monthly' is a schedule.
    const stripPayday = (w) => w
      // installment/payment schedules describe how the annual sum is
      // disbursed, never the rate: 'paid in monthly installments'
      .replace(/(?:paid|payable|disburs\w*|deposited)?\s*in\s+(?:bi-?\s*)?(?:monthly|weekly|fortnightly)\s+(?:installments?|payments?|tranches?)\b/gi, ' ')
      .replace(/(?:paid|payable|payday|disburs\w*|deposited|every)\s+(?:bi-?\s*)?(?:monthly|weekly|fortnightly|month|week)\b/gi, ' ');
    const winBefore = stripPayday(beforeFinal);
    const winAfter = stripPayday(window);
    // 'annual' counts only as a salary-noun modifier — and not when the noun
    // phrase is itself process prose: 'annual salary review' is HR process
    const ANNUAL = /per\s*annum|annually|per\s*year|\/\s*(?:yr|year)\b|p\.a\.|annual\s+(?:base|salary|pay|rate|compensation)(?!\s+review)/i;
    const MONTHLY = /per\s*month|monthly|\/\s*(?:mo|month)\b|\ba\s*month\b/i;
    const BIWEEKLY = /bi-?\s*weekly|fortnightly/i;
    const WEEKLY = /per\s*week|weekly|\/\s*(?:wk|week)\b|\ba\s*week\b/i;
    const scale = (() => {
      // after-direction wins: the period attached TO the figures is the
      // strongest signal; the before-label fills in when after is silent
      for (const w of [winAfter, winBefore]) {
        if (ANNUAL.test(w)) return 1;
        if (MONTHLY.test(w)) return 12;
        if (BIWEEKLY.test(w)) return 26;  // before weekly — substring trap
        if (WEEKLY.test(w)) return 52;
      }
      return 1;
    })();
    lo *= scale; hi *= scale;
    if (lo > 1000 && hi >= lo) return { min: lo, max: hi, ...(currency ? { currency } : {}) };
  }
  return null;
}

export function formatSalary(min, max, currency = 'USD') {
  const sym = { USD: '$', INR: '₹', EUR: '€', GBP: '£' }[currency] ?? `${currency} `;
  const fig = (v) => {
    if (currency === 'INR' && v >= 100000) {
      const lakh = v / 100000;
      return `${sym}${lakh % 1 === 0 ? lakh : lakh.toFixed(1)}L`;
    }
    return `${sym}${Math.round(v / 1000)}k`;
  };
  if (min && max) return `${fig(min)} – ${fig(max)}`;
  if (min) return `${fig(min)}+`;
  return 'Not disclosed';
}

// approximate static rates to USD — honest ordering-of-magnitude conversion
// for fit comparison, not financial precision. a wrong-rate comparison is
// still vastly closer than the raw cross-currency number comparison it
// replaces (₹12L vs $80k compared as 1200000 vs 80000).
const FX_TO_USD = { USD: 1, INR: 0.012, EUR: 1.08, GBP: 1.27, SGD: 0.74, AED: 0.27, AUD: 0.66, CAD: 0.74 };
export const ADZUNA_MARKET_CURRENCY = { in: 'INR', us: 'USD', gb: 'GBP', de: 'EUR', sg: 'SGD', ae: 'AED', au: 'AUD', ca: 'CAD' };

export function detectSalaryCurrency(salaryText, source, market) {
  const text = String(salaryText ?? '');
  if (/[₹]|\blpa\b|\blakh/i.test(text)) return 'INR';
  if (/€/.test(text)) return 'EUR';
  if (/£/.test(text)) return 'GBP';
  if (/\$|\busd\b/i.test(text)) return 'USD';
  if (source === 'Adzuna' && ADZUNA_MARKET_CURRENCY[market]) return ADZUNA_MARKET_CURRENCY[market];
  if (source === 'Arbeitnow') return 'EUR';
  return 'USD';
}

export function convertSalary(value, fromCurrency, toCurrency) {
  if (value === undefined || value === null) return value;
  const from = FX_TO_USD[fromCurrency] ?? 1;
  const to = FX_TO_USD[toCurrency] ?? 1;
  return Math.round((value * from) / to);
}

export function normalizeJob(partial, source) {
  const textBlob = `${partial.title} ${partial.description || ''} ${(partial.tags || []).join(' ')}`;
  let skills = extractSkills(textBlob);
  if (skills.length === 0 && partial.tags?.length) {
    skills = partial.tags.slice(0, 8).map((t) => t.toLowerCase());
  }
  let salaryMin = partial.salaryMin;
  let salaryMax = partial.salaryMax;
  let estimatedSalaryMin;
  let estimatedSalaryMax;
  let salaryEstimated = false;
  let parsedCurrency;
  if (!salaryMin) {
    const parsed = parseSalaryText(partial.salaryText || '');
    if (parsed) {
      salaryMin = parsed.min;
      salaryMax = parsed.max;
      parsedCurrency = parsed.currency;
    } else {
      const est = estimateSalary(partial.title);
      estimatedSalaryMin = est.min;
      estimatedSalaryMax = est.max;
      salaryEstimated = true;
    }
  }
  return {
    id: partial.id,
    title: partial.title,
    company: partial.company || 'Undisclosed',
    location: partial.location || (partial.remote ? 'Remote' : 'Unspecified'),
    remote: Boolean(partial.remote),
    // structured iso country when the source knows it — free-text location
    // matching can never answer 'bangalore, in' == india without ambiguity
    countryCode: typeof partial.countryCode === 'string' ? partial.countryCode.toLowerCase() : undefined,
    salaryMin,
    salaryMax,
    // adapter currency wins; the salary text's own signals (₹, LPA) are the
    // fallback — without this a remotive rupee row reads as USD downstream.
    salaryCurrency: partial.salaryCurrency ?? parsedCurrency,
    salaryEstimated,
    estimatedSalaryMin,
    estimatedSalaryMax,
    salaryLabel: salaryMin !== undefined
      ? formatSalary(salaryMin, salaryMax, partial.salaryCurrency ?? parsedCurrency ?? 'USD')
      : `est. ${formatSalary(estimatedSalaryMin, estimatedSalaryMax)}`,
    source,
    dataOrigin: 'live-api',
    url: partial.url,
    postedAt: partial.postedAt ?? null,
    postedAtSource: partial.postedAt ? 'adapter' : 'unknown',
    // decode entities FIRST, then strip the now-real tags: double-encoded
    // feeds survive a bare tag-strip unchanged.
    description: stripHtmlTags(decodeHtmlEntities(partial.description || '')).replace(/\s+/g, ' ').slice(0, 6000),
    requiredSkills: skills,
  };
}


