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
export function analyzeOfferCtc(profile, message) {
  const numbers = String(message ?? '').match(/\d[\d,.]*\s*(lpa|lakh|k|per annum|pa)?/gi) ?? [];
  const lines = [];
  const expected = Number(profile?.minSalary ?? 0);
  const years = Number(profile?.yearsExperience ?? 0);
  if (numbers.length === 0) {
    lines.push('Paste the offer details (CTC, fixed/variable split, benefits) into the chat and I will compare them against your expectations.');
  } else {
    lines.push(`Numbers spotted in your message: ${numbers.slice(0, 6).join(', ')}.`);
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
 * Execute a read-only generation tool against the verified profile.
 * Returns the generated text, or null when the tool is not generative.
 */
export function runGenerationTool(tool, profile, message) {
  const jdText = extractAttachedJd(message);
  switch (tool) {
    case 'generate_cover_note': return generateCoverNote(profile, jdText);
    case 'draft_recruiter_outreach': return generateRecruiterOutreach(profile, jdText);
    case 'generate_interview_prep': return generateInterviewPrep(profile, jdText);
    case 'analyze_offer_ctc': return analyzeOfferCtc(profile, message);
    case 'draft_followup_note': return generateFollowupNote(profile);
    default: return null;
  }
}

export const GENERATION_TOOLS = new Set([
  'generate_cover_note', 'draft_recruiter_outreach', 'generate_interview_prep', 'analyze_offer_ctc', 'draft_followup_note',
]);
