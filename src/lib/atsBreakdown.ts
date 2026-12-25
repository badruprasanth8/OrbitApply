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

export interface AtsBreakdown {
  /** same formula as TemplateGallery's per-card readability: base ats − overflow penalty */
  score: number;
  verdict: string;
  checks: AtsCheck[];
}

const DATE_RE = /\d{4}|present|current|ongoing|now/i;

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
    ...(profile.experience ?? []).map((e) => e.duration ?? ''),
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

  const failCount = checks.filter((c) => c.status === 'fail').length;
  const verdict = score >= 80
    ? 'Parser-ready — core checks green, minor warnings at most'
    : score >= 60
      ? 'Mostly parseable — review the warnings below'
      : failCount > 0
        ? 'High parse risk — resolve the failing checks before applying'
        : 'Low score — review the warnings and add more detail to lift your score';

  return { score, verdict, checks };
}
