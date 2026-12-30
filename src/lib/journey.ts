import type { AccountItem, ApplicationRecord, JobListing, ResumeProfile } from '../types';

/* ---------- Step 4: role-cluster prediction ---------- */

const ROLE_PATTERNS: Array<{ re: RegExp; cluster: string }> = [
  // --- technology ---
  { re: /\b(full[\s-]?stack).*(ai|ml|machine learning)|\b(ai|ml|machine learning).*(full[\s-]?stack)/i, cluster: 'Senior Full-Stack AI Engineer' },
  { re: /\bfull[\s-]?stack\b/i, cluster: 'Full-Stack Engineer' },
  { re: /\bfront[\s-]?end\b|\breact\b.*\bengineer\b/i, cluster: 'Frontend Engineer' },
  { re: /\bback[\s-]?end\b/i, cluster: 'Backend Engineer' },
  { re: /\b(staff|principal|lead).*(cloud|platform|infra)|(cloud|platform|infra).*(architect)/i, cluster: 'Staff Cloud Architect' },
  { re: /\bdevops\b|\bsre\b|site reliability/i, cluster: 'DevOps / SRE Engineer' },

  { re: /\bdata\b.*\bengineer/i, cluster: 'Data Engineer' },
  { re: /\b(machine learning|ml|ai)\b.*\bengineer|\bengineer\b.*\b(machine learning|ml|ai)/i, cluster: 'Machine Learning Engineer' },
  { re: /\bmobile\b|\bios\b|\bandroid\b/i, cluster: 'Mobile Engineer' },
  { re: /\bsecurity\b/i, cluster: 'Security Engineer' },
  { re: /\bqa\b|quality assurance|test engineer/i, cluster: 'QA / Test Engineer' },
  // --- human resources & people ---
  { re: /\bhrbp\b|human resources business partner|hr business partner/i, cluster: 'HR Business Partner' },
  { re: /talent acquisition|\brecruiter\b|\brecruitment\b|\bstaffing\b/i, cluster: 'Talent Acquisition Specialist' },
  { re: /people operations|people ops|people & culture|people partner/i, cluster: 'People Operations Manager' },
  { re: /\bhr\b.*\b(generalist|operations|specialist|coordinator|admin|manager|lead|head|director)\b|human resources|\bhr\b/i, cluster: 'HR Generalist / HR Operations' },
  { re: /learning and development|\bl&d\b|training (manager|specialist|coordinator)/i, cluster: 'Learning & Development Specialist' },
  { re: /compensation|\bpayroll\b|benefits administrator|total rewards/i, cluster: 'Compensation & Benefits Specialist' },
  // --- business, finance & operations ---
  { re: /\baccountant\b|\baccounting\b|\baudit(or)?\b|\btax\b/i, cluster: 'Accountant / Auditor' },
  { re: /financial analyst|\bfinance\b|\bfp&a\b|\binvestment\b|\bbanker\b/i, cluster: 'Finance Analyst / Manager' },
  { re: /business analyst|\bba\b.*analyst/i, cluster: 'Business Analyst' },
  { re: /\bdata\b.*\banalyst|\banalytics\b/i, cluster: 'Data Analyst' },
  { re: /\boperations\b|\bops\b|supply chain|\blogistics\b|\bprocurement\b/i, cluster: 'Operations / Supply Chain' },
  { re: /project manager|program manager|\bpmo\b|delivery manager/i, cluster: 'Project / Program Manager' },
  // --- go-to-market ---
  { re: /\bmarketing\b|\bseo\b|\bsem\b|growth|brand manager|performance market/i, cluster: 'Marketing / Growth' },
  { re: /\bsales\b|account executive|\bsdr\b|\bbdr\b|business development/i, cluster: 'Sales / Business Development' },
  { re: /customer success|customer support|client service|\bsupport specialist\b/i, cluster: 'Customer Success / Support' },
  { re: /\bcontent\b.*\b(writer|strategist|creator)|\bcopywriter\b|technical writer/i, cluster: 'Content / Copywriting' },
  // --- product & design ---
  { re: /\bproduct\b.*\bmanager|\bpm\b/i, cluster: 'Product Manager' },
  { re: /\bdesigner\b|\bux\b|\bui\b/i, cluster: 'Product Designer' },
  // --- other professional domains ---
  { re: /\bnurse\b|\bphysician\b|\bdoctor\b|\bclinical\b|\bhealthcare\b|\bmedical\b/i, cluster: 'Healthcare / Clinical' },
  { re: /\blegal\b|\blawyer\b|\battorney\b|\bparalegal\b|\bcompliance officer\b/i, cluster: 'Legal / Compliance' },
  { re: /\bteacher\b|\beducator\b|\bprofessor\b|\bfaculty\b|\bacademic\b/i, cluster: 'Education / Teaching' },
  { re: /executive assistant|\badmin\b|office manager|\breceptionist\b/i, cluster: 'Administration / Office Management' },
  { re: /\bconsultant\b|\bconsulting\b/i, cluster: 'Consultant' },
];

// generic engineering catch-all, consulted only after specialty patterns had
// their chance on title AND description: 'Software Engineer, Growth' is an
// engineering job that mentions growth (not marketing), but a plain 'Software
// Engineer' posting describing backend infrastructure belongs in Backend.
const GENERIC_ENGINEERING_PATTERN = { re: /\bsoftware\b.*\b(?:engineer|developer)|\bswe\b|\bsdet\b/i, cluster: 'Software Engineer' };

export interface RoleCluster {
  title: string;
  jobs: JobListing[];
  verifiedOverlap: string[];
  honestGaps: string[];
  avgMatchScore: number;
}

/** Group scanned jobs into predicted target-role clusters with verified overlap vs honest gaps. */
export function clusterJobsByRole(jobs: JobListing[], profileSkills: string[]): RoleCluster[] {
  const owned = new Set(profileSkills.map((s) => s.toLowerCase()));
  const groups = new Map<string, JobListing[]>();
  for (const job of jobs) {
    // title-first matching: descriptions are full of cross-domain noise —
    // "growth opportunities" in a backend-engineer posting is not a marketing
    // role, yet description-inclusive matching filled the Marketing cluster
    // with exactly those false positives. Title carries the role's identity;
    // description only breaks a title miss.
    const title = job.title ?? '';
    // engineering titles are never domain roles: 'Software Engineer, Growth'
    // matches the marketing pattern's /growth/ but is an engineering job —
    // domain matches lose to the generic engineering cluster in that case
    // leading domain-role words win over later engineering mentions:
    // 'Technical Recruiter - Web Developer Hiring' is a recruiting job ABOUT
    // engineers, and 'BD Manager - Software Engineering Services' sells to
    // them — the engineering words are the object, not the subject
    // ...but a trailing engineering head-noun overrides the leading word:
    // 'Marketing Software Engineer' is an engineer embedded in the marketing
    // department — the head noun (the part before any dash) decides the role
    // parenthesized segments are qualifiers wherever they appear — strip them
    // wholesale: 'Technical Recruiter (for Software Engineers – Remote)'
    // reduces to the recruiting role, while 'Marketing (MarTech) Software
    // Engineer' keeps its engineering head
    const deparenthesized = title.replace(/\([^)]*\)/g, ' ');
    const headPart = deparenthesized.split(/[-–—|]/)[0].trim();
    // strip the trailing audience qualifier first, THEN read the head noun:
    // 'Technical Recruiter for Software Engineers' reduces to 'Technical
    // Recruiter' (domain role) while 'Marketing Software Engineer for Game
    // Developers' reduces to 'Marketing Software Engineer' (engineering)
    // the audience phrase can contain anything (C++, .NET, Node.js) — strip
    // greedily to end rather than enumerating characters
    const roleCore = headPart.replace(/\s+for\s+.+$/i, '').trim();
    // 'sales engineer' is a compound sales role, not an engineering one —
    // the head-noun heuristic alone can't tell it from a real engineer
    const isCompoundDomainRole = /\bsales\s+engineers?(?:\s+(?:[ivx0-9]+|senior|sr|junior|jr|staff|principal|lead)\.?)*$/i.test(roleCore);
    // level suffixes (II, L5, Senior, Principal…) trail the head noun without
    // changing the role
    const hasEngineeringHead = !isCompoundDomainRole && /(?:engineer|developer|programmer)s?(?:\s+(?:[ivx0-9]+|senior|sr|junior|jr|staff|principal|lead)\.?)*$/i.test(roleCore);
    const leadsWithDomainRole = !hasEngineeringHead && /^\s*(?:technical\s+)?(?:recruiter|talent\s+acquisition|sales|business\s+development|account\s+manager|marketing|hr\b)/i.test(title);
    const isEngineeringTitle = !leadsWithDomainRole && (
      GENERIC_ENGINEERING_PATTERN.re.test(title)
      || /\bprogrammer\b/i.test(title)
      || /\b(?:web|front[\s-]?end|back[\s-]?end|full[\s-]?stack|mobile|software)\b.{0,20}\bdeveloper\b/i.test(title));
    const titleMatch = ROLE_PATTERNS.find((p) => p.re.test(title))?.cluster;
    // structural rule, not a hand-maintained list: engineering clusters are
    // the ones whose names say so (Mobile Engineer, ML Engineer, Staff Cloud
    // Architect…); domain clusters (Marketing, HR, Finance…) never do — so
    // specialties survive and only domain mismatches yield to the guard
    const matchIsEngineering = /engineer|architect/i.test(titleMatch ?? '');
    const matched = (isEngineeringTitle && titleMatch && !matchIsEngineering)
      ? GENERIC_ENGINEERING_PATTERN.cluster
      : titleMatch
        ?? ROLE_PATTERNS.find((p) => p.re.test(`${title} ${(job.description ?? '').slice(0, 400)}`))?.cluster
        ?? (GENERIC_ENGINEERING_PATTERN.re.test(title) ? GENERIC_ENGINEERING_PATTERN.cluster : undefined);
    // honest fallback — bucket by the job's own title rather than a hardcoded
    // tech label, so non-tech profiles never see phantom 'Software Engineer' clusters
    const cluster = matched ?? (job.title?.trim().replace(/\s+/g, ' ').slice(0, 60) || 'Other Roles');
    const list = groups.get(cluster) ?? [];
    list.push(job);
    groups.set(cluster, list);
  }
  const clusters: RoleCluster[] = [];
  for (const [title, groupJobs] of groups) {
    const skillCounts = new Map<string, number>();
    const matchedCounts = new Map<string, number>();
    for (const j of groupJobs) {
      for (const s of j.requiredSkills ?? []) {
        const k = s.toLowerCase();
        skillCounts.set(k, (skillCounts.get(k) ?? 0) + 1);
        if (owned.has(k) || j.matchedSkills?.map((m) => m.toLowerCase()).includes(k)) {
          matchedCounts.set(k, (matchedCounts.get(k) ?? 0) + 1);
        }
      }
    }
    const allSkills = [...skillCounts.entries()].sort((a, b) => b[1] - a[1]).map(([s]) => s);
    const verifiedOverlap = allSkills.filter((s) => matchedCounts.has(s)).slice(0, 8);
    const honestGaps = allSkills.filter((s) => !matchedCounts.has(s)).slice(0, 8);
    clusters.push({
      title,
      jobs: groupJobs.sort((a, b) => b.matchScore - a.matchScore),
      verifiedOverlap,
      honestGaps,
      avgMatchScore: groupJobs.reduce((sum, j) => sum + j.matchScore, 0) / groupJobs.length,
    });
  }
  // relevance-first ordering: count-led sorting surfaced the biggest noise
  // bucket (13 marketing junk matches at 18% avg) above small high-fit
  // clusters for a senior engineer — the opposite of the product's promise.
  // Fit leads; count breaks ties. Sorting uses the unrounded average —
  // rounding collisions otherwise let a larger, weaker cluster steal slots.
  return clusters
    .sort((a, b) => b.avgMatchScore - a.avgMatchScore || b.jobs.length - a.jobs.length)
    .map((c) => ({ ...c, avgMatchScore: Math.round(c.avgMatchScore) }));
}

/* ---------- .hbs BYO-AI market import validator ---------- */

export interface HbsImportResult {
  valid: boolean;
  error?: string;
  jobs: Array<{ title: string; company: string; location: string; url: string; description: string }>;
}

/**
 * Validate + parse pasted BYO-AI (Google AI / Gemini) market research exports.
 * Accepts JSON arrays or markdown-ish bullet lists with "Title — Company (Location)" lines.
 */
export function validateHbsImport(raw: string): HbsImportResult {
  const text = raw.trim();
  if (!text) return { valid: false, error: 'Paste the AI export first — the input is empty', jobs: [] };
  if (/^#+\s*(hi|hello|help)/i.test(text) || text.length < 30) {
    return { valid: false, error: 'That does not look like a job market export — expected JSON or a list of roles', jobs: [] };
  }

  // JSON array form
  if (text.startsWith('[')) {
    try {
      const arr = JSON.parse(text) as Array<Record<string, unknown>>;
      if (!Array.isArray(arr) || arr.length === 0) return { valid: false, error: 'JSON parsed but contains no roles', jobs: [] };
      const jobs = arr
        .filter((j) => typeof j === 'object' && j !== null && (j.title || j.role))
        .map((j) => ({
          title: String(j.title ?? j.role ?? ''),
          company: String(j.company ?? 'Unknown company'),
          location: String(j.location ?? 'Remote'),
          url: String(j.url ?? j.link ?? ''),
          description: String(j.description ?? j.summary ?? ''),
        }));
      if (jobs.length === 0) return { valid: false, error: 'JSON array has no objects with a title/role field', jobs: [] };
      return { valid: true, jobs };
    } catch {
      return { valid: false, error: 'Invalid JSON — fix the paste or use the bullet-list format', jobs: [] };
    }
  }

  // Bullet/line form: "- Senior Engineer — Acme (Remote)" or "Title | Company | Location"
  const lines = text.split(/\r?\n/).map((l) => l.replace(/^\s*[-*•\d.)\]]+\s*/, '').trim()).filter((l) => l.length > 8);
  const jobs: HbsImportResult['jobs'] = [];
  for (const line of lines) {
    let m = line.match(/^(.+?)\s*[—–-]\s*(.+?)\s*\((.+?)\)\s*$/);
    if (m) {
      jobs.push({ title: m[1].trim(), company: m[2].trim(), location: m[3].trim(), url: '', description: '' });
      continue;
    }
    m = line.match(/^(.+?)\s*\|\s*(.+?)\s*\|\s*(.+?)\s*$/);
    if (m) {
      jobs.push({ title: m[1].trim(), company: m[2].trim(), location: m[3].trim(), url: '', description: '' });
    }
  }
  if (jobs.length === 0) {
    return { valid: false, error: 'No parseable roles found — use "Title — Company (Location)" lines or a JSON array', jobs: [] };
  }
  return { valid: true, jobs };
}

/* ---------- Step 5: pre-flight readiness ---------- */

export interface PreflightCheck {
  key: string;
  label: string;
  ok: boolean;
  detail: string;
}

const EMAIL_PROVIDERS = new Set(['google', 'hotmail', 'outlook', 'gmail', 'email']);

export function preflightChecks(accounts: AccountItem[], profile: ResumeProfile): PreflightCheck[] {
  const emailAcct = accounts.find((a) => EMAIL_PROVIDERS.has(a.provider) && a.status === 'connected' && a.email);
  const phoneOk = /^\+\d[\d\s().-]{6,}\d$/.test(profile.phone.trim());
  const locationOk = Boolean(profile.location.trim());
  return [
    {
      key: 'email-session',
      label: 'Connected email session',
      ok: Boolean(emailAcct),
      detail: emailAcct
        ? `${emailAcct.label} connected — OTP codes will be fetched automatically`
        : 'Connect Gmail or Outlook so OTP verification codes can be fetched automatically (the sandbox inbox is for testing only)',
    },
    {
      key: 'phone',
      label: 'Phone number with country code',
      ok: phoneOk,
      detail: phoneOk ? `${profile.phone.trim()} — valid for Workday/Greenhouse/Taleo forms` : 'Required by Workday/Greenhouse/Taleo forms — include country code (e.g. +1 / +91)',
    },
    {
      key: 'location',
      label: 'Location present in profile',
      ok: locationOk,
      detail: locationOk ? profile.location.trim() : 'ATS forms require a city/region — add it to your profile',
    },
  ];
}

export function preflightReady(checks: PreflightCheck[]): boolean {
  return checks.every((c) => c.ok);
}

/* ---------- Step 7: analytics funnel metrics ---------- */

export type AnalyticsStatus = 'applied' | 'awaiting' | 'interviewing' | 'failed';

export interface FunnelMetrics {
  scanned: number;
  matched: number;
  applied: number;
  scanToMatchRatio: number;
  matchToApplyRatio: number;
  interviewRatio: number;
  avgAtsLift: number | null;
  byStatus: Record<AnalyticsStatus, number>;
  dailyVelocity: number;
}

const STATUS_OVERRIDE_KEY = 'orbit-pipeline-stages';

export function readStageOverrides(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(STATUS_OVERRIDE_KEY) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

export function classifyApplication(app: ApplicationRecord, overrides: Record<string, string>): AnalyticsStatus {
  const override = overrides[app.id]?.toLowerCase() ?? '';
  if (override.includes('interview')) return 'interviewing';
  // an offer is post-interview by definition: the pipeline has no offer
  // analytics state, but collapsing it to 'applied' erases the interview
  // from every rate that feeds on this classification — including the
  // zero-interview claims source-insight makes.
  if (override.includes('offer') || override.includes('hired') || override.includes('closed')) return 'interviewing';
  if (app.status === 'failed' || override.includes('reject')) return 'failed';
  if (override.includes('otp') || override.includes('input') || app.status === 'queued') return 'awaiting';
  return 'applied';
}

export function computeFunnelMetrics(
  scannedCount: number,
  matchedCount: number,
  applications: ApplicationRecord[],
  overrides: Record<string, string> = {},
  atsBefore?: number,
  atsAfter?: number,
  now: number = Date.now(),
  funnelApplied?: number
): FunnelMetrics {
  const byStatus: Record<AnalyticsStatus, number> = { applied: 0, awaiting: 0, interviewing: 0, failed: 0 };
  let appliedToday = 0;
  const dayStart = new Date(now).setHours(0, 0, 0, 0);
  for (const app of applications) {
    byStatus[classifyApplication(app, overrides)] += 1;
    const t = Date.parse(app.appliedAt);
    if (!Number.isNaN(t) && t >= dayStart) appliedToday += 1;
  }
  const applied = byStatus.applied;
  const total = applications.length;
  // the funnel's apply-stage count is scan-scoped when the caller passes it:
  // applications from older scans or manual entries must not inflate a ratio
  // whose denominator is the current corpus — that is how the funnel printed
  // impossible math (62 matched > 60 scanned) in production validation.
  const funnelAppliedCount = funnelApplied ?? applied;
  return {
    scanned: scannedCount,
    matched: matchedCount,
    applied,
    scanToMatchRatio: scannedCount > 0 ? Math.min(100, Math.round((matchedCount / scannedCount) * 100)) : 0,
    matchToApplyRatio: matchedCount > 0 ? Math.min(100, Math.round((funnelAppliedCount / matchedCount) * 100)) : 0,
    interviewRatio: total > 0 ? Math.round((byStatus.interviewing / total) * 100) : 0,
    avgAtsLift: atsBefore != null && atsAfter != null ? Math.round((atsAfter - atsBefore) * 10) / 10 : null,
    byStatus,
    dailyVelocity: appliedToday,
  };
}
