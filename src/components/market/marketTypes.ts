import type { JobListing, ResumeProfile, ApplicationRecord } from '../../types';

export type MarketSubTab = 'discover' | 'queue' | 'tracker';

export interface SavedSearch {
  id: string;
  label: string;
  query: string;
  minMatch: number;
  workMode: 'remote' | 'hybrid' | 'onsite' | 'any';
  portal: string | null;
}

export type PipelineStage = 'queued' | 'applied' | 'interviewing' | 'offer' | 'rejected' | 'ghosted';

export const PIPELINE_STAGES: Array<{ key: PipelineStage; label: string }> = [
  { key: 'queued', label: 'Queued / Drafted' },
  { key: 'applied', label: 'Applied' },
  { key: 'interviewing', label: 'Interviewing' },
  { key: 'offer', label: 'Offer / Closed' },
];

// terminal outcome stages — deliberately outside the forward-advance chain:
// outcomes are recorded, not advanced into. rejection and ghosting data is
// the raw material rejection-pattern learning (#214) will mine — capture
// comes first, honestly labeled.
export const OUTCOME_STAGES: Array<{ key: PipelineStage; label: string }> = [
  { key: 'rejected', label: 'Rejected' },
  { key: 'ghosted', label: 'Ghosted' },
];

export interface PipelineCard {
  id: string;
  jobId: string;
  title: string;
  company: string;
  source: string;
  matchScore: number;
  timestamp: string;
  profileVersion: string;
  stage: PipelineStage;
  application?: ApplicationRecord;
  job?: JobListing;
}

const SEARCHES_KEY = 'orbit-saved-searches';
const STAGES_KEY = 'orbit-pipeline-stages';

export function loadSavedSearches(): SavedSearch[] {
  try {
    const raw = localStorage.getItem(SEARCHES_KEY);
    return raw ? (JSON.parse(raw) as SavedSearch[]) : [];
  } catch {
    return [];
  }
}

export function persistSavedSearches(searches: SavedSearch[]): void {
  try {
    localStorage.setItem(SEARCHES_KEY, JSON.stringify(searches));
  } catch {
    /* ignore */
  }
}

export function loadStageOverrides(): Record<string, PipelineStage> {
  try {
    const raw = localStorage.getItem(STAGES_KEY);
    return raw ? (JSON.parse(raw) as Record<string, PipelineStage>) : {};
  } catch {
    return {};
  }
}

/**
 * Merge-write, never blind-replace: two tabs holding pre-write snapshots must
 * not erase each other's outcomes. Returns false when storage rejects the
 * write — swallowing that failure reports success for data that evaporates.
 */
const SCORES_KEY = 'orbit-pipeline-scores';

/** the fit score AT THE TIME the outcome was recorded — inventory lookups
 * mutate history (a rescan reprices the posting), so evidence must persist
 * its own truth. written when a stage is set; never overwritten blindly. */
export function loadScoreSnapshots(): Record<string, number> {
  try {
    const raw = localStorage.getItem(SCORES_KEY);
    return raw ? (JSON.parse(raw) as Record<string, number>) : {};
  } catch {
    return {};
  }
}

export function persistScoreSnapshot(key: string, matchScore: number): boolean {
  if (!(matchScore > 0)) return true; // no score to preserve — nothing lost
  try {
    const map = loadScoreSnapshots();
    if (map[key] !== undefined) return true; // first-recorded truth stands — later rescans must not rewrite history
    map[key] = matchScore;
    localStorage.setItem(SCORES_KEY, JSON.stringify(map));
    return true;
  } catch {
    return false;
  }
}

export function persistStageOverrides(map: Record<string, PipelineStage>): boolean {
  try {
    const merged = { ...loadStageOverrides(), ...map };
    localStorage.setItem(STAGES_KEY, JSON.stringify(merged));
    return true;
  } catch {
    return false;
  }
}

/** Map a job source onto the portal-pill taxonomy. */
export function portalKeyForJob(job: JobListing): string {
  if (job.dataOrigin === 'live-api') {
    if (job.source === 'LinkedIn Index') return 'LinkedIn';
    return 'Live APIs';
  }
  const s = `${job.source} ${job.url}`.toLowerCase();
  if (s.includes('workday')) return 'Workday';
  if (s.includes('servicenow')) return 'ServiceNow';
  if (s.includes('taleo')) return 'Taleo';
  if (s.includes('greenhouse')) return 'Greenhouse';
  if (s.includes('lever')) return 'Lever';
  if (s.includes('linkedin')) return 'LinkedIn';
  if (s.includes('wellfound') || s.includes('angel')) return 'Wellfound';
  if (job.source === 'Direct ATS') return 'Greenhouse';
  return 'Live APIs';
}

export const PORTAL_PILLS = ['All', 'Workday', 'ServiceNow', 'Taleo', 'Greenhouse', 'Lever', 'LinkedIn', 'Wellfound', 'Live APIs'];

/** Generate a grounded 3-paragraph cover letter client-side. */
export function generateCoverLetter(profile: ResumeProfile, job: JobListing): string {
  const name = profile.fullName || 'Candidate';
  const topMatched = job.matchedSkills.slice(0, 5);
  const recentRole = profile.experience[0];
  const yrs = profile.yearsExperience;

  const p1 = `Dear ${job.company} Hiring Team,\n\nI am excited to apply for the ${job.title} position at ${job.company}. With ${yrs > 0 ? `${yrs}+ years of experience` : 'a strong background'} in ${topMatched.slice(0, 3).join(', ') || 'software engineering'}, I am confident in my ability to contribute meaningfully to your team from day one.`;

  const evidence = recentRole
    ? `In my recent role as ${recentRole.role} at ${recentRole.company}, I ${recentRole.highlights[0] ? recentRole.highlights[0].replace(/\.$/, '').toLowerCase() : 'delivered impactful work across the stack'}.`
    : `My work has consistently centered on ${topMatched.slice(0, 2).join(' and ') || 'building reliable systems'}.`;
  const p2 = `${evidence} This maps directly onto what ${job.company} is looking for — particularly ${topMatched.join(', ') || 'the core requirements'} — and I have a track record of ramping quickly on adjacent technologies where gaps exist.`;

  const p3 = `I would welcome the opportunity to discuss how my experience with ${topMatched[0] ?? 'modern engineering practices'} can help ${job.company} reach its goals. Thank you for your time and consideration.\n\nWarm regards,\n${name}`;

  return `${p1}\n\n${p2}\n\n${p3}`;
}

/** Generate a ≤300-char recruiter note. */
export function generateRecruiterNote(profile: ResumeProfile, job: JobListing): string {
  const name = profile.fullName || 'Candidate';
  const skills = job.matchedSkills.slice(0, 4).join(', ');
  const yrs = profile.yearsExperience;
  const base = `Hi — I'm ${name}, ${profile.headline || 'engineer'} with ${yrs > 0 ? `${yrs} yrs` : 'deep experience'} in ${skills}. Strong match for ${job.title}: ${Math.round(job.matchScore)}% skill overlap. Available immediately, open to ${job.remote ? 'remote' : job.location}. Would love 15 min to discuss.`;
  return base.length <= 300 ? base : `${base.slice(0, 297)}…`;
}
