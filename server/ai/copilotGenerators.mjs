/**
 * Deterministic grounded content generators for the AI Editor copilot.
 *
 * Every generator builds its output exclusively from facts already present in
 * the user's own profile — names, roles, companies, bullets, and skills are
 * lifted verbatim. Nothing is invented: templates interpolate verified data,
 * keyword extraction is pure frequency analysis, and gap reports are honest
 * set differences. This keeps the generation workflows truthful even with no
 * LLM connected, and fabrication-free by construction when one is.
 */

const STOPWORDS = new Set((
  'the a an and or of to in for with on at by from as is are was were be been being will would can could should may might must ' +
  'you your we our they their this that these those it its he she his her not no but if then than so such more most other some any ' +
  'job role work working team teams experience years year skills skill ability strong plus including include within across using use used ' +
  'requirements requirement preferred qualifications qualification responsibilities responsibility about into over after before between ' +
  'company companies candidate ideal looking join help drive ensure support build create development management business'
).split(' '));

/** Extract top content keywords from a job description — pure frequency analysis. */
export function extractJdKeywords(jdText, limit = 12) {
  if (!jdText || typeof jdText !== 'string') return [];
  const tokens = jdText.toLowerCase().replace(/[^a-z0-9+#.\s/-]/g, ' ').split(/\s+/)
    .map((t) => t.replace(/^[./-]+|[./-]+$/g, ''))
    .filter((t) => t.length > 2 && !STOPWORDS.has(t) && !/^\d+$/.test(t));
  const freq = new Map();
  for (const t of tokens) freq.set(t, (freq.get(t) ?? 0) + 1);
  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, limit)
    .map(([word]) => word);
}

/** Pull the job description out of a copilot message, if one is attached. */
export function extractAttachedJd(message) {
  const m = String(message ?? '').match(/\[Attached Job Description\]\s*([\s\S]+)$/);
  return m ? m[1].trim() : '';
}

function norm(s) {
  return String(s ?? '').toLowerCase().trim();
}

/**
 * Align profile skills to JD keywords: matching skills (the user's REAL
 * skills only) move to the front; keywords with no matching skill are the
 * honest gap list. Returns null when nothing can be computed.
 */
export function computeTailorAlignment(profile, jdText) {
  const keywords = extractJdKeywords(jdText);
  const skills = Array.isArray(profile?.skills) ? profile.skills.filter(Boolean) : [];
  if (keywords.length === 0 || skills.length === 0) return null;
  const skillNorms = skills.map((s) => norm(s));
  const matchedSkills = [];
  const rest = [];
  skills.forEach((skill, i) => {
    const hit = keywords.some((k) => skillNorms[i].includes(k) || k.includes(skillNorms[i]));
    (hit ? matchedSkills : rest).push(skill);
  });
  const matchedNorms = new Set(matchedSkills.map(norm));
  const missing = keywords.filter((k) => ![...matchedNorms].some((s) => s.includes(k) || k.includes(s))).slice(0, 8);
  if (matchedSkills.length === 0 && missing.length === 0) return null;
  return {
    orderedSkills: [...matchedSkills, ...rest],
    emphasized: matchedSkills,
    missing,
    keywords,
  };
}

/**
 * Structured insight payloads for interactive chat cards — the SAME verified
 * facts the text renderers use, shaped for the UI: section headers, evidence
 * lines and metric badges, plus a copy-ready talking-points serialization.
 */
export function interviewPrepInsight(profile, jdText) {
  const experiences = Array.isArray(profile?.experience) ? profile.experience : [];
  const stories = [];
  for (const exp of experiences) {
    for (const bullet of (exp.highlights ?? [])) {
      if (stories.length >= 3) break;
      if (ACTION_VERBS.test(bullet.trim()) || /\d/.test(bullet)) {
        const metrics = (bullet.match(/\d[\d,.%xk+]*/g) ?? []).slice(0, 3);
        stories.push({
          title: `${exp.role}${exp.company ? ' · ' + exp.company : ''}`,
          situation: `During your time as ${exp.role}${exp.company ? ' at ' + exp.company : ''}`,
          action: bullet.trim().replace(/\.$/, ''),
          result: 'Speak to the outcome stated in your bullet — do not claim numbers beyond what is written',
          evidence: bullet.trim(),
          metrics,
        });
      }
    }
    if (stories.length >= 3) break;
  }
  let gapDefense = null;
  if (jdText) {
    const aligned = computeTailorAlignment(profile, jdText);
    if (aligned && aligned.missing.length > 0) {
      gapDefense = {
        gaps: aligned.missing.slice(0, 3),
        script: 'Acknowledge the gap directly, then pivot to adjacent verified experience and your ability to ramp quickly. Never claim experience you do not have.',
      };
    }
  }
  if (stories.length === 0 && !gapDefense) return null;
  return { kind: 'interview-prep', title: 'Interview Prep — Verified STAR Stories', stories, gapDefense };
}

export function tailorGapInsight(alignment) {
  if (!alignment) return null;
  const missing = (alignment.missing ?? []).slice(0, 8);
  const emphasized = (alignment.emphasized ?? []).slice(0, 8);
  if (missing.length === 0 && emphasized.length === 0) return null;
  return {
    kind: 'skill-gap',
    title: 'Skill-Gap Diff — Honest Alignment',
    emphasized,
    missing,
    script: missing.length > 0
      ? 'Your verified skills were moved forward in the resume. The missing keywords are honest gaps — prepare a ramp-up narrative rather than claiming them.'
      : 'Full keyword coverage from verified skills — no gaps to defend.',
  };
}

const firstName = (profile) => (norm(profile?.fullName).split(' ')[0] || '').replace(/^./, (c) => c.toUpperCase()) || 'there';

function currentRole(profile) {
  const exp = Array.isArray(profile?.experience) ? profile.experience[0] : null;
  if (!exp) return null;
  return { role: exp.role ?? '', company: exp.company ?? '', highlights: Array.isArray(exp.highlights) ? exp.highlights : [] };
}

/** Cover note — every fact interpolated verbatim from the profile. */
export function generateCoverNote(profile, jdText) {
  const cur = currentRole(profile);
  const name = profile?.fullName?.trim() || 'Candidate';
  const skills = Array.isArray(profile?.skills) ? profile.skills.slice(0, 5) : [];
  const lines = [];
  lines.push(`Dear Hiring Team,`);
  lines.push('');
  if (cur) {
    lines.push(`I am ${name}, currently ${cur.role}${cur.company ? ` at ${cur.company}` : ''}.`);
  } else {
    lines.push(`I am ${name}.`);
  }
  const evidence = (cur?.highlights ?? []).slice(0, 2);
  if (evidence.length > 0) {
    lines.push(`In my current role, I ${evidence[0].replace(/^[A-Z]/, (c) => c.toLowerCase()).replace(/\.$/, '')}.`);
  }
  if (skills.length > 0) {
    lines.push(`My core strengths include ${skills.slice(0, 4).join(', ')}.`);
  }
  if (jdText) {
    const aligned = computeTailorAlignment(profile, jdText);
    if (aligned && aligned.emphasized.length > 0) {
      lines.push(`Your requirements align directly with my experience in ${aligned.emphasized.slice(0, 3).join(', ')}.`);
    }
  }
  lines.push('');
  lines.push(`I would welcome the chance to discuss how my background fits this role.`);
  lines.push('');
  lines.push(`Regards,`);
  lines.push(name);
  return lines.join('\n');
}

/** Recruiter outreach note — hard-capped at 300 characters, facts only. */
export function generateRecruiterOutreach(profile, jdText) {
  const cur = currentRole(profile);
  const name = firstName(profile);
  const skills = Array.isArray(profile?.skills) ? profile.skills.slice(0, 3) : [];
  let note = `Hi, I'm ${name}`;
  if (cur) note += ` — ${cur.role}${cur.company ? ` at ${cur.company}` : ''}`;
  if (skills.length > 0) note += `. I work across ${skills.join(', ')}`;
  if (jdText) {
    const aligned = computeTailorAlignment(profile, jdText);
    if (aligned && aligned.emphasized.length > 0) note += `, and your role maps directly to my ${aligned.emphasized[0]} background`;
  }
  note += `. Would you be open to a short conversation this week?`;
  if (note.length > 300) note = `${note.slice(0, 297)}…`;
  return note;
}

const ACTION_VERBS = /^(led|spearheaded|managed|built|launched|drove|delivered|improved|reduced|increased|streamlined|implemented|designed|created|developed|coordinated|owned|orchestrated|automated|negotiated|mentored|hired|recruited|onboarded|optimized|executed|administered|processed)/i;

/** STAR interview prep — stories anchored to the user's own verbatim bullets. */
export function generateInterviewPrep(profile, jdText) {
  const experiences = Array.isArray(profile?.experience) ? profile.experience : [];
  const stories = [];
  for (const exp of experiences) {
    for (const bullet of (exp.highlights ?? [])) {
      if (stories.length >= 3) break;
      if (ACTION_VERBS.test(bullet.trim()) || /\d/.test(bullet)) {
        stories.push({
          title: `${exp.role}${exp.company ? ` · ${exp.company}` : ''}`,
          star: [
            `Situation/Task: during your time as ${exp.role}${exp.company ? ` at ${exp.company}` : ''}`,
            `Action: ${bullet.trim().replace(/\.$/, '')}`,
            `Result: speak to the outcome stated in your bullet — do not claim numbers beyond what is written`,
          ],
          evidence: bullet.trim(),
        });
      }
    }
    if (stories.length >= 3) break;
  }
  const lines = [];
  if (stories.length === 0) {
    lines.push('No quantified or action-led bullets found yet — strengthen your experience section first (try @quantify-impact), then interview prep can anchor STAR stories to them.');
  } else {
    lines.push(`Prepared ${stories.length} STAR ${stories.length === 1 ? 'story' : 'stories'} from your verified bullets:`);
    for (const s of stories) {
      lines.push('');
      lines.push(`▸ ${s.title}`);
      for (const part of s.star) lines.push(`  ${part}`);
    }
  }
  if (jdText) {
    const aligned = computeTailorAlignment(profile, jdText);
    if (aligned && aligned.missing.length > 0) {
      lines.push('');
      lines.push(`Honest gap defense — if asked about ${aligned.missing.slice(0, 3).join(', ')}: acknowledge the gap directly, then pivot to adjacent verified experience and your ability to ramp quickly. Never claim experience you do not have.`);
    }
  }
  return lines.join('\n');
}

/** Offer/CTC analysis — honest comparison against the user's own expectations. */
// market salary signals arrive from the client — unchecked input must never
// become negotiation gospel. validate structure, ordering sanity, and currency
// shape; anything malformed degrades to no-signal rather than bad benchmarks.
export function sanitizeMarketSalary(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const count = Number(raw.count);
  const median = Number(raw.median);
  const low = Number(raw.low);
  const high = Number(raw.high);
  const currency = typeof raw.currency === 'string' ? raw.currency.trim().toUpperCase() : '';
  if (!Number.isFinite(count) || count < 1) return null;
  if (![median, low, high].every((n) => Number.isFinite(n) && n >= 0)) return null;
  if (!(low <= median && median <= high)) return null;
  if (currency && !/^[A-Z]{3}$/.test(currency)) return null;
  return { count, median, low, high, currency };
}

// parse offer amounts with unit awareness: '18 LPA'/'18 lakh' -> 1800000 INR,
// '$120k'/'120k USD' -> 120000 USD. returns the best single figure or null.
function parseOfferAmount(message) {
  const text = String(message ?? '');
  const candidates = [];
  const scan = (rx, currency, multiplier) => {
    for (const m of text.matchAll(rx)) {
      const n = Number(String(m[1]).replace(/,/g, ''));
      if (Number.isFinite(n) && n > 0) candidates.push({ amount: n * multiplier, currency, at: m.index + String(m[0]).length, from: m.index });
    }
  };
  scan(/(\d[\d,.]*)\s*(?:lpa|lakh(?:s)?\s*(?:per\s*annum)?)/gi, 'INR', 100000);
  scan(/(?:inr|rs\.?|₹)\s*(\d[\d,.]*)(?!\s*(?:lpa|lakh))/gi, 'INR', 1);
  scan(/\$\s*(\d[\d,.]*)\s*k\b/gi, 'USD', 1000);
  scan(/(\d[\d,.]*)\s*k\s*(?:usd|dollars?)/gi, 'USD', 1000);
  scan(/(?:usd)\s*(\d[\d,.]{4,})/gi, 'USD', 1);
  scan(/(\d[\d,.]*)\s*(?:eur|euros?)\b/gi, 'EUR', 1);
  scan(/€\s*(\d[\d,.]*)\s*k\b/gi, 'EUR', 1000);
  scan(/(\d[\d,.]*)\s*(?:gbp|pounds?)\b/gi, 'GBP', 1);
  // pay-period normalization (#239 review): '€5k per month' is €60k annual —
  // comparing the raw figure against annual postings is off by 12x. annualize
  // monthly/weekly figures; annual/per-annum and unmarked figures pass through
  // (unmarked large figures in offer context are conventionally annual).
  // period words only count in the rate's own clause — the 40 chars after the
  // amount. 'paid biweekly' later in the sentence is payday prose, not the
  // rate's period: '60k per annum, paid biweekly' is already annual.
  const annualize = (amount, rawWindow) => {
    // payday prose is not the rate's period: 'paid monthly', 'pay every
    // friday', 'disbursed weekly' describe the schedule. strip those
    // constructions before testing — position alone cannot separate
    // '€8k/month' (rate) from 'paid monthly' (payday).
    const windowText = rawWindow.replace(/(?:paid|payday|disburs\w*|deposited|every)\s+(?:bi-?\s*)?(?:monthly|weekly|fortnightly|month|week|friday|monday)\b/gi, ' ').replace(/(?:we|they|you)\s+(?:pay|pay you|'ll be paid|are paid)\s+(?:bi-?\s*)?(?:monthly|weekly|fortnightly|month|week)\b(?!\s+(?:salary|salaries|compensation|wages|pay))/gi, ' ');
    // an explicit annual marker in the rate's clause ends the question — the
    // figure is already yearly no matter what payday prose follows
    if (/per\s*annum|annually|per\s*year|\/\s*(?:yr|year)\b|p\.a\.|(?<!for\s)a\s*year\b(?!-)/i.test(windowText)) return amount;
    if (/per\s*month|monthly|\/\s*(?:mo|month)\b/i.test(windowText)) return amount * 12;
    // biweekly must test BEFORE weekly — 'weekly' is a substring of it
    if (/bi-?\s*weekly|every\s*(?:two|2)\s*weeks|fortnightly/i.test(windowText)) return amount * 26;
    if (/per\s*week|weekly|\/\s*wk\b/i.test(windowText)) return amount * 52;
    if (/per\s*hour|hourly|\/\s*hr\b/i.test(windowText)) {
      // 2080 assumes full-time; a stated workweek is the honest multiplier
      const hrs = windowText.match(/(\d{1,2})(?:\.5)?\s*(?:-\s*hour\s*workweek|hours?\s*(?:a|per)\s*week)/i)
        ?? text.match(/(\d{1,2})(?:\.5)?\s*(?:-\s*hour\s*workweek|hours?\s*(?:a|per)\s*week)/i);
      return amount * (hrs ? Number(hrs[1]) * 52 : 2080);
    }
    return amount;
  };
  for (const c of candidates) {
    // clause scoping: '€2k per year bonus + €8k/month base' — the bonus's
    // yearly period must never reach the base. comp items separate on
    // + , ; . newlines; the amount's own clause is the honest window.
    const clauseStart = Math.max(
      text.lastIndexOf('+', c.from), text.lastIndexOf(',', c.from),
      text.lastIndexOf(';', c.from), text.lastIndexOf('.', c.from), -1,
    ) + 1;
    const afterEnd = text.slice(c.at);
    const clauseEnds = ['+', ';', '.', '\n'].map((ch) => afterEnd.indexOf(ch)).filter((i) => i >= 0);
    const clauseEnd = clauseEnds.length > 0 ? c.at + Math.min(...clauseEnds) : text.length;
    // a comma inside the clause is soft (thousands separators already
    // consumed); still bound the window generously within the hard clause
    const windowText = text.slice(Math.max(clauseStart, c.from - 30), Math.min(clauseEnd, c.at + 40));
    c.amount = annualize(c.amount, windowText);
  }
  const seen = new Set();
  const unique = candidates.filter((c) => { const k = `${c.currency}:${c.amount}`; if (seen.has(k)) return false; seen.add(k); return true; });
  if (unique.length === 0) return null;
  // the largest figure is almost always the headline CTC, not a component
  unique.sort((a, b) => b.amount - a.amount);
  return unique[0];
}

export function analyzeOfferCtc(profile, message, marketSalary = null) {
  const numbers = String(message ?? '').match(/\d[\d,.]*\s*(lpa|lakh|k|per annum|pa)?/gi) ?? [];
  const lines = [];
  const expected = Number(profile?.minSalary ?? 0);
  const years = Number(profile?.yearsExperience ?? 0);
  if (numbers.length === 0) {
    lines.push('Paste the offer details (CTC, fixed/variable split, benefits) into the chat and I will compare them against your expectations.');
  } else {
    lines.push(`Numbers spotted in your message: ${numbers.slice(0, 6).join(', ')}.`);
  }
  // the market signal is the honest anchor (#238): the user's own scan
  // inventory, currency-grouped, labeled as what it is — a self-selected
  // sample. negotiation without a market reference is guessing; inventing
  // one would be fabrication.
  const ms = sanitizeMarketSalary(marketSalary);
  const offer = parseOfferAmount(message);
  if (ms && ms.count >= 3 && ms.median > 0) {
    lines.push(`Market signal from YOUR scan inventory (n=${ms.count} salary-carrying postings — a self-selected sample, not a survey): median ${fmtSalary(ms.median, ms.currency)}, middle half ${fmtSalary(ms.low, ms.currency)}–${fmtSalary(ms.high, ms.currency)}.`);
    if (offer && offer.currency && ms.currency && offer.currency !== ms.currency) {
      // never benchmark across currencies — exchange-rate guesses are not evidence
      lines.push(`Your offer is in ${offer.currency} but your scan market is ${ms.currency} — I will not compare across currencies. Benchmark the ${offer.currency} figure against ${offer.currency}-market data.`);
    } else if (offer) {
      lines.push(`Reading your offer as ${fmtSalary(offer.amount, offer.currency || ms.currency)}/year${offer.currency ? ` ${offer.currency}` : ''} — if I misread the pay period, correct me and the benchmark shifts accordingly.`);
      if (offer.amount < ms.low) {
        lines.push(`${fmtSalary(offer.amount, offer.currency || ms.currency)} sits BELOW your market's lower quartile (${fmtSalary(ms.low, ms.currency)}) — objectively weak for your market. A counter anchored at the median (${fmtSalary(ms.median, ms.currency)}) is evidence-backed, not greedy.`);
      } else if (offer.amount <= ms.high) {
        lines.push(`${fmtSalary(offer.amount, offer.currency || ms.currency)} sits inside your market's middle half (${fmtSalary(ms.low, ms.currency)}–${fmtSalary(ms.high, ms.currency)})${offer.amount < ms.median ? `, below the median ${fmtSalary(ms.median, ms.currency)}` : ''} — fair ground. Negotiate toward the median with your verified impact bullets, and never invent competing offers you do not hold.`);
      } else {
        lines.push(`${fmtSalary(offer.amount, offer.currency || ms.currency)} sits ABOVE your market's upper quartile (${fmtSalary(ms.high, ms.currency)}) — strong for your market. Push further only with real leverage, and never invent competing offers you do not hold.`);
      }
    }
  }
  if (expected > 0) {
    lines.push(`Your stated minimum expectation is ${expected} — compare any fixed component against that floor, and weigh variable pay at a discount (typically 70–80% realization).`);
  } else {
    lines.push('You have not set a minimum salary expectation in your profile — add one in Profiles so offers can be benchmarked against it.');
  }
  if (years > 0) {
    lines.push(`With ${years} year${years === 1 ? '' : 's'} of experience, negotiate from your verified impact bullets, not just tenure.`);
  }
  lines.push('Honest guidance: evaluate fixed pay first, then variable, then benefits — and never inflate your current CTC in negotiation; background checks verify it.');
  return lines.join('\n');
}

/** Post-interview follow-up note — grounded in verified facts. */
export function generateFollowupNote(profile) {
  const cur = currentRole(profile);
  const name = profile?.fullName?.trim() || 'Candidate';
  const lines = [];
  lines.push('Hi,');
  lines.push('');
  lines.push(`Thank you for the conversation today — I enjoyed discussing the role and how my experience${cur ? ` as ${cur.role}${cur.company ? ` at ${cur.company}` : ''}` : ''} connects to what your team needs.`);
  const evidence = (cur?.highlights ?? [])[0];
  if (evidence) {
    lines.push(`The point we covered about my work (${evidence.replace(/\.$/, '').slice(0, 120)}) is exactly the kind of impact I would aim to repeat with you.`);
  }
  lines.push('I look forward to the next steps.');
  lines.push('');
  lines.push(`Best regards,`);
  lines.push(name);
  return lines.join('\n');
}

/**
 * Anti-ghosting nudge — a status check for an application that never got a
 * response. Deliberately distinct from the post-interview thank-you: there
 * was no conversation, so the note must not reference one.
 */
export function generateApplicationFollowup(profile) {
  const cur = currentRole(profile);
  const name = profile?.fullName?.trim() || 'Candidate';
  const lines = [];
  lines.push('Hi,');
  lines.push('');
  lines.push(`I applied for the role recently and wanted to confirm it reached you — I remain very interested${cur ? `, particularly given my experience as ${cur.role}${cur.company ? ` at ${cur.company}` : ''}` : ''}.`);
  const evidence = (cur?.highlights ?? [])[0];
  if (evidence) {
    lines.push(`One concrete point from my background: ${evidence.replace(/\.$/, '').slice(0, 120)}.`);
  }
  lines.push('If the position is still open, I would welcome the chance to discuss it — and if the team has moved forward, a quick note either way is genuinely appreciated.');
  lines.push('');
  lines.push('Best regards,');
  lines.push(name);
  return lines.join('\n');
}

/**
 * Execute a read-only generation tool against the verified profile.
 * Returns the generated text, or null when the tool is not generative.
 */
export function runGenerationTool(tool, profile, message, marketSalary = null) {
  const jdText = extractAttachedJd(message);
  switch (tool) {
    case 'generate_cover_note': return generateCoverNote(profile, jdText);
    case 'draft_recruiter_outreach': return generateRecruiterOutreach(profile, jdText);
    case 'generate_interview_prep': return generateInterviewPrep(profile, jdText);
    case 'analyze_offer_ctc': return analyzeOfferCtc(profile, message, marketSalary);
    case 'draft_screening_reply': return draftScreeningReply(profile, message, marketSalary);
    case 'draft_followup_note': return generateFollowupNote(profile);
    case 'draft_application_followup': return generateApplicationFollowup(profile);
    default: return null;
  }
}

/* ---------------- recruiter-inbound screening replies (#213) ----------------
 * the highest-signal job-search moment is a recruiter already interested —
 * and a slow or fabricated answer kills it. screening questions are a closed
 * universe; answers must come from profile facts or be honestly flagged.
 * nothing here invents: a gap is a gap, stated as one. */

const SCREENING_PROBES = [
  { type: 'location', rx: /(?:based in|located in|current location|are you (?:currently )?in|relocation|relocate|onsite|on-site|hybrid|office \d+ days|work from (?:the )?office)/i },
  { type: 'salary', rx: /(?:salary|ctc|compensation|pay)\s+(?:expectation|range)s?|expectation(?:s)?\s+(?:for|around)|(?:current|expected)\s+(?:ctc|salary|compensation)/i },
  { type: 'notice', rx: /notice period|how soon can you (?:join|start)|joining (?:date|time)|when can you start/i },
  { type: 'workauth', rx: /work authori[sz]ation|authori[sz]ed to work|visa (?:status|sponsorship)|sponsorship|right to work/i },
  { type: 'availability', rx: /(?:brief|quick|introductory)?\s*call|time slots?|your availability|when are you (?:free|available)|connect (?:this|next) week/i },
];

// experience questions carry their domain with them: 'experience supporting
// HR operations across APAC', 'have you worked with kubernetes'. extract the
// domain phrase and ground the answer in verbatim resume lines.
const EXPERIENCE_PROBE = /(?:experience|expertise|background)\s+(?:in|with|supporting|across|of)\s+([a-z0-9+# .&'-]{3,60}?)(?:\?|\.|,|\s+(?:markets?|regions?|teams?|domains?)\??|$)/gi;

function evidenceForDomain(profile, domain) {
  const STOP = new Set(['the', 'and', 'for', 'with', 'across', 'supporting', 'working', 'experience', 'expertise', 'background', 'over', 'into', 'their', 'markets', 'market', 'regions', 'region', 'teams', 'team', 'domains', 'domain', 'previous', 'have', 'you', 'any']);
  const needles = domain.toLowerCase().split(/[^a-z0-9+#]+/).filter((w) => w.length > 2 && !STOP.has(w));
  if (needles.length === 0) return null;
  const lines = (profile?.experience ?? []).flatMap((e) =>
    (e.highlights ?? []).map((h) => ({ line: h, role: e.role, company: e.company })));
  for (const { line, role, company } of lines) {
    const hay = String(line).toLowerCase();
    if (needles.some((n) => hay.includes(n))) return { line, role, company };
  }
  // skills list is weaker evidence — honest but thinner
  const skill = (profile?.skills ?? []).find((s) => needles.some((n) => String(s).toLowerCase().includes(n)));
  if (skill) return { line: null, skill };
  return null;
}

function fmtSalary(n, currency = '') {
  const v = Number(n ?? 0);
  if (!(v > 0)) return '';
  // LPA is india-market vocabulary — correct ONLY for INR-denominated
  // figures. anything else carries its currency code so the applicant
  // never benchmarks themselves against an unlabeled number.
  if (currency === 'INR' && v >= 100000) return `${(v / 100000).toFixed(v % 100000 === 0 ? 0 : 1)} LPA`;
  return `${currency ? currency + ' ' : ''}${v.toLocaleString()}`;
}

export function draftScreeningReply(profile, message, marketSalary = null) {
  const text = String(message ?? '');
  const name = String(profile?.fullName ?? profile?.name ?? '').trim();
  const answers = [];
  const gaps = [];
  const asked = [];

  // declarative sponsorship statements are not questions: 'we cannot offer
  // sponsorship' informs — it does not ask. stripped before probe matching so
  // the drafter never volunteers an answer to a question nobody posed.
  const probeText = text.replace(/(?:we|the company|the organization|this role|this position|they)\s+(?:\w+\s+){0,2}(?:cannot|can'?t|are unable|do not|don't|won't|will not)\s+(?:offer|provide)\w*\s+(?:visa\s+)?sponsor\w*[^.!?,\n]*/gi, ' ');
  for (const probe of SCREENING_PROBES) {
    if (!probe.rx.test(probeText)) continue;
    asked.push(probe.type);
    if (probe.type === 'location') {
      const loc = String(profile?.location ?? '').trim();
      const willingnessAsked = /relocation|relocate|onsite|on-site|hybrid|office \d+ days|work from (?:the )?office/i.test(text);
      if (loc && willingnessAsked) {
        // a saved city establishes where you ARE — never willingness to
        // relocate or work onsite. the honest answer separates the two.
        answers.push({ type: probe.type, answer: `I'm currently based in ${loc} — [your call: confirm whether the hybrid/onsite expectation works for you]`, groundedIn: 'profile location — willingness bracketed, never assumed', status: 'grounded' });
      } else if (loc) {
        answers.push({ type: probe.type, answer: `Yes — I'm currently based in ${loc}.`, groundedIn: 'profile location', status: 'grounded' });
      } else gaps.push({ type: probe.type, note: 'your profile has no location set — add it in Profiles so this answer drafts itself' });
    } else if (probe.type === 'salary') {
      const min = Number(profile?.minSalary ?? 0);
      if (min > 0) {
        const currency = String(profile?.currency ?? '').toUpperCase();
        // lpa is india-market vocabulary — correct only for inr-scale
        // expectations. and the ceiling was invented: state the floor.
        const isInrScale = currency === 'INR' || (currency === '' && min >= 100000);
        const pretty = isInrScale && min >= 100000
          ? `${(min / 100000).toFixed(min % 100000 === 0 ? 0 : 1)} LPA`
          : `${currency ? currency + ' ' : ''}${min.toLocaleString()}`;
        answers.push({ type: probe.type, answer: `I'm expecting around ${pretty} or above, though I'm open to discussing this based on the overall scope and compensation package.`, groundedIn: 'your stated minimum expectation', status: 'grounded' });
      } else {
        // every field validated: the object is client-computed and could
        // carry anything — an inconsistent range (low > median > high) or
        // non-numeric junk must suppress the whole signal rather than
        // present invented numbers as scan data.
        const ms = marketSalary ?? {};
        const nums = ['count', 'median', 'low', 'high'].map((k) => Number(ms[k]));
        const market = (
          Number.isFinite(nums[0]) && nums[0] >= 3 &&
          nums.slice(1).every((v) => Number.isFinite(v) && v > 0) &&
          nums[2] <= nums[1] && nums[1] <= nums[3]
        ) ? { count: nums[0], median: nums[1], low: nums[2], high: nums[3], currency: String(ms.currency ?? '').toUpperCase() } : null;
        const marketNote = market
          ? ` Market signal from YOUR scan inventory (n=${market.count} salary-carrying postings — a self-selected sample, not a survey): median ${fmtSalary(market.median, market.currency)}, middle half ${fmtSalary(market.low, market.currency)}–${fmtSalary(market.high, market.currency)}. Use it as one input, not gospel.`
          : '';
        gaps.push({ type: probe.type, note: 'no salary expectation in your profile — set one in Profiles, and never inflate your current CTC: background checks verify it.' + marketNote });
      }
    } else if (probe.type === 'notice' || probe.type === 'workauth' || probe.type === 'availability') {
      // ground in the profile when the user has told us — these are exactly
      // the screening questions recruiters ask first. availability stays a
      // bracketed fill-in always: no profile field can know your calendar.
      const field = { notice: 'noticePeriod', workauth: 'workAuthorization' }[probe.type];
      const saved = field ? String(profile?.[field] ?? '').trim() : '';
      if (saved) {
        // a country named in the ask that the saved authorization doesn't
        // mention is a partial answer at best — 'authorized in the US?' is
        // not answered by 'indian citizen'. the draft carries both the fact
        // and the explicit open question rather than implying coverage.
        const COUNTRIES = ['united states', 'usa', 'us', 'uk', 'united kingdom', 'germany', 'canada', 'india', 'singapore', 'australia', 'france', 'netherlands', 'ireland', 'uae', 'japan'];
        const askedCountry = probe.type === 'workauth'
          ? COUNTRIES.find((c) => new RegExp(`\\b${c}\\b`, 'i').test(text) && !new RegExp(`\\b${c}\\b`, 'i').test(saved))
          : null;
        if (askedCountry) {
          answers.push({ type: probe.type, answer: `${saved} — [confirm explicitly whether this covers ${askedCountry}]`, placeholder: null, status: 'fill-in', note: `the ask names ${askedCountry} and your saved authorization doesn't mention it` });
        } else {
          const sentence = probe.type === 'notice'
            ? `My notice period is ${saved}.`
            : `My work authorization: ${saved}.`;
          answers.push({ type: probe.type, answer: sentence, groundedIn: `profile ${field}`, status: 'grounded' });
        }
      } else {
        const ph = { notice: '[your notice period — e.g. 30 days]', workauth: '[your work-authorization status]', availability: '[2-3 time slots this week]' }[probe.type];
        answers.push({ type: probe.type, answer: null, placeholder: ph, status: 'fill-in' });
        if (probe.type !== 'availability') {
          gaps.push({ type: probe.type, note: `set your ${probe.type === 'notice' ? 'notice period' : 'work authorization'} in Profiles — this answer then drafts itself` });
        }
      }
    }
  }

  // experience questions — the dangerous ones, where fabrication tempts
  for (const m of text.matchAll(EXPERIENCE_PROBE)) {
    const domain = m[1].trim();
    if (domain.length < 3) continue;
    asked.push(`experience: ${domain}`);
    const ev = evidenceForDomain(profile, domain);
    if (ev?.line) {
      const cited = ev.line.charAt(0).toUpperCase() + ev.line.slice(1);
      answers.push({ type: 'experience', domain, answer: `Yes — at ${ev.company} as ${ev.role}: "${cited}".`, groundedIn: 'verbatim resume line', status: 'grounded' });
    } else if (ev?.skill) {
      answers.push({ type: 'experience', domain, answer: `I have ${ev.skill} in my skills profile, though my experience bullets don't detail it yet — I'd be happy to walk you through my work with it.`, groundedIn: 'skills list only — consider evidencing it in your bullets', status: 'thin' });
    } else {
      gaps.push({ type: 'experience', domain, note: `your profile shows NO evidence of '${domain}' — do not claim it. if you genuinely have this experience, add it to your resume first; if not, an honest adjacent-experience answer outperforms a fabricated yes` });
    }
  }

  if (asked.length === 0) {
    return 'Paste the recruiter\'s message and I will extract their screening questions — then draft answers grounded strictly in your profile facts, flagging anything you cannot honestly claim.';
  }

  const groundedAnswers = answers.filter((a) => a.status === 'grounded' || a.status === 'thin');
  const fillIns = answers.filter((a) => a.status === 'fill-in');
  const lines = [];
  lines.push(`Screening analysis — ${asked.length} question${asked.length === 1 ? '' : 's'} detected in the recruiter's message.`);
  lines.push('');
  lines.push('DRAFT REPLY (grounded parts only — fill the brackets):');
  lines.push('');
  lines.push('Hi, thank you for reaching out — this opportunity sounds interesting.');
  for (const a of groundedAnswers) lines.push(a.answer);
  for (const a of fillIns) lines.push(a.answer ?? a.placeholder);
  lines.push('Looking forward to hearing more.');
  if (gaps.length > 0) {
    lines.push('');
    lines.push('HONEST GAPS — do not improvise these:');
    for (const g of gaps) lines.push(`• ${g.note}`);
  }
  lines.push('');
  lines.push('Every grounded answer cites your real profile data. Anything invented here would surface in interviews or background checks — the honest version is also the stronger one.');
  return lines.join('\n');
}

export const GENERATION_TOOLS = new Set([
  'generate_cover_note', 'draft_recruiter_outreach', 'generate_interview_prep', 'analyze_offer_ctc', 'draft_followup_note', 'draft_screening_reply', 'draft_application_followup',
]);
