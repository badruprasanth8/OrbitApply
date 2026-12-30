import type { ResumeProfile, ResumeDesignConfig } from '../types';
import { analyzeResume } from '../wasm/engine';
import { estimateA4PageFillPct } from './resumeDesign';

export type AtsCheckStatus = 'pass' | 'warn' | 'fail';
export type AtsFixId = 'auto-fit' | 'single-column';

export interface AtsCheck {
  id: string;
  label: string;
  status: AtsCheckStatus;
  /** one-line plain-English detail — always a measured fact, never a guess */
  detail: string;
  /** when set, the drawer offers the matching one-click fix */
  fixId?: AtsFixId;
}

export interface AtsImprovement {
  /** stable id so UI can deep-link or dismiss */
  id: string;
  priority: 'high' | 'medium' | 'low';
  /** concrete measured fact driving the suggestion */
  evidence: string;
  /** the exact action to take, phrased imperatively */
  action: string;
}

export interface AtsBreakdown {
  /** same formula as TemplateGallery's per-card readability: base ats − overflow penalty */
  score: number;
  verdict: string;
  checks: AtsCheck[];
  /** prioritized improvement plan — evidence-bound, never invented */
  improvements: AtsImprovement[];
  /** keyword coverage detail for the keyword check */
  keywordCoverage?: { listed: number; evidenced: number; unevidenced: string[] };
}

const DATE_RE = /\d{4}|present|current|ongoing|now/i;

const METRIC_RE = /[\d%$€£#]|\b\d+[kmb]?\+?\b/i;
const ACTION_VERBS = new Set([
  'led', 'built', 'scaled', 'shipped', 'optimized', 'designed', 'launched', 'drove', 'delivered',
  'created', 'developed', 'implemented', 'improved', 'reduced', 'increased', 'managed', 'owned',
  'architected', 'migrated', 'automated', 'engineered', 'mentored', 'spearheaded', 'streamlined',
  'accelerated', 'achieved', 'coordinated', 'established', 'executed', 'generated', 'initiated',
  'modernized', 'negotiated', 'overhauled', 'pioneered', 'refactored', 'resolved', 'revamped',
  'transformed', 'triaged', 'written', 'wrote', 'deployed', 'maintained', 'analyzed', 'secured',
]);
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function firstToken(text: string): string {
  const m = text.trim().match(/^["'“‘(\[]*([a-zA-Z]+)/);
  return m ? m[1].toLowerCase() : '';
}

/** Check-by-check ATS parse analysis — every number is measured from the
 *  profile, the design config, or the real packed page count. */
export function computeAtsBreakdown(
  profile: ResumeProfile,
  design: ResumeDesignConfig,
  realPageCount?: number,
): AtsBreakdown {
  const analysis = analyzeResume(profile);
  const fit = estimateA4PageFillPct(profile, design);
  const pages = realPageCount ?? fit.pages;
  const penalty = fit.status === 'overflow' ? Math.min(14, Math.round((fit.fillPct - 100) / 4)) : fit.status === 'light' ? 2 : 0;
  const score = Math.max(5, Math.min(99, Math.round(analysis.atsScore - penalty)));

  const checks: AtsCheck[] = [];

  // 1 — page fit & overflow
  checks.push({
    id: 'page-fit',
    label: 'Page fit & overflow',
    status: fit.fillPct > 118 ? 'fail' : fit.status === 'overflow' ? 'warn' : fit.status === 'light' ? 'warn' : 'pass',
    detail: fit.status === 'overflow'
      ? `Page Fill ${fit.fillPct}% — content overflows to ${pages} page${pages === 1 ? '' : 's'}`
      : fit.status === 'light'
        ? `Page Fill ${fit.fillPct}% — sparse, ${pages} page${pages === 1 ? '' : 's'}`
        : `Page Fill ${fit.fillPct}% — fits ${pages} page${pages === 1 ? '' : 's'} cleanly`,
    fixId: fit.status === 'overflow' ? 'auto-fit' : undefined,
  });

  // 2 — reading order / column parseability
  checks.push({
    id: 'reading-order',
    label: 'Reading order & columns',
    status: design.columns === 'one' ? 'pass' : 'warn',
    detail: design.columns === 'one'
      ? 'Single column — strict top-to-bottom reading order'
      : `${design.columns === 'mix' ? 'Mixed' : 'Two-column/sidebar'} layout — some parsers interleave columns`,
    fixId: design.columns !== 'one' ? 'single-column' : undefined,
  });

  // 3 — contact bar extractability: icons are aria-hidden, text is real —
  //     the check is whether enough contact fields exist to be found
  const contact = [
    ['Email', profile.email], ['Phone', profile.phone], ['Location', profile.location],
    ['LinkedIn', profile.linkedInUrl], ['GitHub', profile.githubUrl], ['Portfolio', profile.portfolioUrl],
  ].filter(([, v]) => Boolean(v)).map(([k]) => k);
  checks.push({
    id: 'contact',
    label: 'Contact bar extractable',
    status: profile.email && profile.phone ? 'pass' : contact.length > 0 ? 'warn' : 'fail',
    detail: contact.length === 0
      ? 'No contact fields — a parser finds nothing to reach you'
      : `${contact.length} contact field${contact.length === 1 ? '' : 's'} as selectable text (${contact.join(', ')}) — icons are aria-hidden`,
  });

  // 4 — standard section headings
  const standard = ['summary', 'experience', 'skills', 'education'] as const;
  const hidden = new Set(design.hiddenSections ?? []);
  const order = new Set(design.sectionOrder ?? []);
  const present = standard.filter((k) => order.has(k) && !hidden.has(k));
  const extraCount = (profile.extraSections ?? []).length;
  checks.push({
    id: 'sections',
    label: 'Standard section headings',
    status: present.length >= 3 ? 'pass' : present.length >= 1 ? 'warn' : 'fail',
    detail: `${present.length}/4 standard sections visible (Summary, Experience, Skills, Education)${extraCount ? ` + ${extraCount} custom` : ''}`,
  });

  // 5 — date consistency & structure
  const entries = [
    ...(profile.experience ?? []).filter((e) => !e.excluded).map((e) => e.duration ?? ''),
    ...(profile.extraSections ?? []).flatMap((s) => s.items.map((i) => i.date ?? '')),
  ];
  const dated = entries.filter((d) => DATE_RE.test(d));
  checks.push({
    id: 'dates',
    label: 'Date consistency',
    status: entries.length === 0 ? 'warn' : dated.length === entries.length ? 'pass' : 'warn',
    detail: entries.length === 0
      ? 'No dated entries yet — add experience with a clear date range'
      : dated.length === entries.length
        ? `All ${entries.length} entr${entries.length === 1 ? 'y has' : 'ies have'} a parseable date range`
        : `${entries.length - dated.length} of ${entries.length} entries lack a parseable date`,
  });

  // hidden sections do not render, so their content cannot count for or against
  // ATS readiness — measuring hidden bullets would score invisible text and the
  // advice would target edits that change nothing on the rendered resume
  const hiddenEarly = new Set(design.hiddenSections ?? []);
  const experienceVisible = !hiddenEarly.has('experience');
  const summaryVisible = !hiddenEarly.has('summary');

  // 6 — quantified impact bullets
  const bullets = experienceVisible
    ? (profile.experience ?? []).filter((e) => !e.excluded).flatMap((e) => (Array.isArray(e.highlights) ? e.highlights : []).filter((_, hi) => !(e.excludedHighlights ?? []).includes(hi))).filter((b) => b.trim())
    : [];
  const metricBullets = bullets.filter((b) => METRIC_RE.test(b));
  const metricPct = bullets.length ? Math.round((metricBullets.length / bullets.length) * 100) : 0;
  checks.push({
    id: 'quantified-impact',
    label: 'Quantified impact bullets',
    status: bullets.length === 0 ? 'warn' : metricPct >= 40 ? 'pass' : metricPct >= 20 ? 'warn' : 'warn',
    detail: bullets.length === 0
      ? experienceVisible
        ? 'No experience bullets yet — measurable outcomes are the strongest ATS + recruiter signal'
        : 'Experience section is hidden — its bullets are not rendered, so there is no visible impact text to measure'
      : `${metricBullets.length} of ${bullets.length} bullets (${metricPct}%) include a measurable metric — aim for 40%+`,
  });

  // 7 — action-verb openings
  const verbBullets = bullets.filter((b) => ACTION_VERBS.has(firstToken(b)));
  const verbPct = bullets.length ? Math.round((verbBullets.length / bullets.length) * 100) : 0;
  checks.push({
    id: 'action-verbs',
    label: 'Action-verb openings',
    status: bullets.length === 0 ? 'warn' : verbPct >= 60 ? 'pass' : verbPct >= 30 ? 'warn' : 'warn',
    detail: bullets.length === 0
      ? 'No bullets to score yet'
      : `${verbBullets.length} of ${bullets.length} bullets (${verbPct}%) open with a strong action verb — parsers weight verb-led accomplishment lines`,
  });

  // 8 — skill keyword evidence: listed skills that also appear in experience
  //     bullets/summary are weighted higher by relevance-ranking parsers.
  //     the corpus is the RENDERED text only — hidden sections are omitted by
  //     the resume renderer, so their text cannot count as visible evidence
  const hiddenForEvidence = hiddenEarly;
  const corpusParts: string[] = [];
  if (!hiddenForEvidence.has('summary')) corpusParts.push(profile.summary ?? '');
  if (!hiddenForEvidence.has('experience')) {
    corpusParts.push(...bullets);
    corpusParts.push(...(profile.experience ?? []).map((e) => `${e.role ?? ''} ${e.company ?? ''}`));
  }
  const corpus = corpusParts.join(' ').toLowerCase();
  const skills = (profile.skills ?? []).map((s) => s.trim()).filter(Boolean);
  const evidenced = skills.filter((s) => s.length > 1 && corpus.includes(s.toLowerCase()));
  const unevidenced = skills.filter((s) => !(s.length > 1 && corpus.includes(s.toLowerCase())));
  checks.push({
    id: 'keyword-evidence',
    label: 'Skill keyword evidence',
    status: skills.length === 0 ? 'fail' : skills.length < 3 ? 'warn' : evidenced.length / skills.length >= 0.5 ? 'pass' : 'warn',
    detail: skills.length === 0
      ? 'No skills listed — ATS keyword matching finds nothing'
      : skills.length < 3
        ? `Only ${skills.length} skill${skills.length === 1 ? '' : 's'} listed — 8–15 relevant skills is the ATS sweet spot`
        : `${evidenced.length} of ${skills.length} skills also appear in your summary or bullets — evidenced skills rank higher than bare list entries${hiddenForEvidence.has('summary') || hiddenForEvidence.has('experience') ? ' (hidden sections excluded — their text is not rendered)' : ''}`,
  });

  // 9 — summary length & substance
  const summaryLen = summaryVisible ? (profile.summary ?? '').trim().length : -1;
  checks.push({
    id: 'summary-substance',
    label: 'Summary substance',
    status: summaryLen === -1 ? 'warn' : summaryLen === 0 ? 'fail' : summaryLen < 120 ? 'warn' : summaryLen <= 700 ? 'pass' : 'warn',
    detail: summaryLen === -1
      ? 'Summary section is hidden — not measured, and no summary text renders for parsers'
      : summaryLen === 0
      ? 'No professional summary — the top-of-file block parsers read first is empty'
      : summaryLen < 120
        ? `Summary is ${summaryLen} characters — thin; 200–500 characters with role keywords reads best`
        : summaryLen <= 700
          ? `Summary is ${summaryLen} characters — within the ideal 200–700 range`
          : `Summary is ${summaryLen} characters — long summaries push dated experience off page one`,
  });

  // 10 — contact format validity (a malformed email/phone parses as noise)
  const emailOk = !profile.email || EMAIL_RE.test(profile.email.trim());
  const phoneDigits = (profile.phone ?? '').replace(/\D/g, '').length;
  const phoneOk = !profile.phone || phoneDigits >= 7;
  checks.push({
    id: 'contact-format',
    label: 'Contact format validity',
    status: emailOk && phoneOk ? 'pass' : 'fail',
    detail: !emailOk && !phoneOk
      ? 'Email and phone both look malformed — parsers cannot extract them'
      : !emailOk
        ? `Email “${profile.email}” is malformed — ATS contact extraction will fail`
        : !phoneOk
          ? `Phone has only ${phoneDigits} digits — too short for parsers to trust`
          : 'Email and phone are well-formed and extractable',
  });

  // 11 — photo & graphic risk: images are invisible to most parsers and can
  //      even break text extraction order in strict ATS pipelines
  const photoOn = Boolean(profile.photoUrl) && profile.showPhoto !== false;
  checks.push({
    id: 'photo-risk',
    label: 'Photo & graphics parse risk',
    status: photoOn ? 'warn' : 'pass',
    detail: photoOn
      ? 'A photo is visible — most US-style ATS parsers discard images and some mishandle the surrounding text; hide it for strict-ATS applications'
      : 'No photo rendered — nothing non-textual for a parser to trip over',
  });

  // 12 — bullet length: very long lines wrap poorly in parser text extraction
  const longBullets = bullets.filter((b) => b.length > 220);
  checks.push({
    id: 'bullet-length',
    label: 'Bullet line length',
    status: bullets.length === 0 ? 'warn' : longBullets.length === 0 ? 'pass' : 'warn',
    detail: bullets.length === 0
      ? 'No bullets to measure yet'
      : longBullets.length === 0
        ? `All ${bullets.length} bullets stay under 220 characters — clean one-to-two-line extraction`
        : `${longBullets.length} of ${bullets.length} bullets exceed 220 characters — long lines wrap unpredictably in extracted plain text`,
  });

  const failCount = checks.filter((c) => c.status === 'fail').length;
  const verdict = score >= 80
    ? 'Parser-ready — core checks green, minor warnings at most'
    : score >= 60
      ? 'Mostly parseable — review the warnings below'
      : failCount > 0
        ? 'High parse risk — resolve the failing checks before applying'
        : 'Low score — review the warnings and add more detail to lift your score';

  // ---- prioritized improvement plan: every item cites a measured fact ----
  const improvements: AtsImprovement[] = [];
  const push = (id: string, priority: AtsImprovement['priority'], evidence: string, action: string) =>
    improvements.push({ id, priority, evidence, action });

  if (!emailOk) push('fix-email', 'high', `email “${profile.email}” is malformed`, 'Correct your email in Profile — contact extraction fails otherwise');
  if (!phoneOk && profile.phone) push('fix-phone', 'high', `phone has ${phoneDigits} digits`, 'Add a complete phone number with country code');
  if (!profile.email) push('add-email', 'high', 'no email field present', 'Add your email — it is the primary recruiter contact channel');
  if (fit.status === 'overflow') push('fit-pages', 'high', `content overflows at ${fit.fillPct}% page fill`, 'Use Auto-Fit or trim bullets — multi-page overflow loses keywords off page one');
  if (design.columns !== 'one') push('consider-single-column', 'medium', `${design.columns} layout active`, 'For strict-ATS applications switch to the single-column layout — reading order stays top-to-bottom');
  if (summaryLen === 0) push('write-summary', 'high', 'summary is empty', 'Write a 200–500 character summary naming your role, years, and 2–3 core skills');
  else if (summaryLen >= 0 && summaryLen < 120) push('expand-summary', 'medium', `summary is only ${summaryLen} characters`, 'Expand the summary with your target role title and core skills — it is the first block parsers weight');
  if (skills.length < 8) push('add-skills', 'high', `${skills.length} skills listed`, 'List 8–15 relevant skills — keyword matching is the main ATS ranking input');
  if (unevidenced.length > 0 && skills.length >= 3) {
    push(
      'evidence-skills',
      'medium',
      `${unevidenced.length} skill${unevidenced.length === 1 ? '' : 's'} never appear outside the skills list (${unevidenced.slice(0, 3).join(', ')}${unevidenced.length > 3 ? '…' : ''})`,
      'Work these skills into real experience bullets — evidenced skills outrank bare list entries',
    );
  }
  if (bullets.length > 0 && metricPct < 40) push('quantify-bullets', 'high', `only ${metricPct}% of bullets carry a measurable metric`, 'Add real numbers (%, scale, time saved) to bullets — quantify only outcomes you can defend in an interview');
  if (bullets.length > 0 && verbPct < 60) push('verb-openings', 'low', `${verbPct}% of bullets open with an action verb`, 'Start bullets with verbs like led, built, shipped, reduced — rewrite passive openings');
  if (photoOn) push('hide-photo-strict-ats', 'low', 'photo visible in render', 'Hide the photo for strict US-style ATS applications');
  if (longBullets.length > 0) push('trim-long-bullets', 'low', `${longBullets.length} bullets exceed 220 characters`, 'Split long bullets into two accomplishment lines each');
  if (entries.length > 0 && dated.length < entries.length) push('fix-dates', 'medium', `${entries.length - dated.length} entries lack parseable dates`, 'Use consistent date ranges like “Jan 2021 – Present” on every entry');

  const priorityRank = { high: 0, medium: 1, low: 2 } as const;
  improvements.sort((a, b) => priorityRank[a.priority] - priorityRank[b.priority]);

  return {
    score,
    verdict,
    checks,
    improvements,
    keywordCoverage: { listed: skills.length, evidenced: evidenced.length, unevidenced },
  };
}
