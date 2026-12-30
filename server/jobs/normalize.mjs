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
  const m = flat.match(/\$?\s?(\d{1,3})k?[\s-–—]+(?:to)?\s*\$?\s?(\d{1,3})k/i);
  if (m) {
    let lo = parseInt(m[1], 10);
    let hi = parseInt(m[2], 10);
    if (lo < 1000) lo *= 1000;
    if (hi < 1000) hi *= 1000;
    // pay-period honesty: '€5k–6k per month' is a 60k–72k ANNUAL range — read
    // raw it poisons the market salary signal 12x low. annualize by explicit
    // period markers; annual markers suppress scaling; unmarked k-figures in
    // postings are conventionally annual and pass through.
    const scale = (() => {
      if (/per\s*annum|annual(?:ly)?|per\s*year|\/\s*(?:yr|year)\b|p\.a\./i.test(text)) return 1;
      if (/per\s*month|monthly|\/\s*(?:mo|month)\b/i.test(text)) return 12;
      if (/bi-?\s*weekly|fortnightly/i.test(text)) return 26;  // before weekly — substring trap
      if (/per\s*week|weekly|\/\s*wk\b/i.test(text)) return 52;
      return 1;
    })();
    lo *= scale; hi *= scale;
    if (lo > 1000 && hi >= lo) return { min: lo, max: hi };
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
const ADZUNA_MARKET_CURRENCY = { in: 'INR', us: 'USD', gb: 'GBP', de: 'EUR', sg: 'SGD', ae: 'AED', au: 'AUD', ca: 'CAD' };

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
    salaryMin,
    salaryMax,
    // adapter currency wins; the salary text's own signals (₹, LPA) are the
    // fallback — without this a remotive rupee row reads as USD downstream.
    salaryCurrency: partial.salaryCurrency ?? parsedCurrency,
    salaryEstimated,
    estimatedSalaryMin,
    estimatedSalaryMax,
    salaryLabel: salaryMin !== undefined
      ? formatSalary(salaryMin, salaryMax)
      : `est. ${formatSalary(estimatedSalaryMin, estimatedSalaryMax)}`,
    source,
    dataOrigin: 'live-api',
    url: partial.url,
    postedAt: partial.postedAt || new Date().toISOString(),
    description: (partial.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 6000),
    requiredSkills: skills,
  };
}


