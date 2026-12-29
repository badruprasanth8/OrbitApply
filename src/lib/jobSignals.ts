/**
 * Candidate-first job quality signals.
 *
 * Ghost-job protection: postings older than 45 days, or reposted repeatedly,
 * are statistically likely to be phantom listings (companies keeping pipelines
 * warm with no intent to hire). We never hide them — we badge them honestly
 * and let the user decide.
 */

export type JobSignalInput = {
  postedAt?: string | null;      // ISO date the role was first posted
  firstSeenAt?: string | null;   // when resume-scan first saw it
  repostCount?: number;          // how many times it has been reposted/refreshed
  alignmentPct?: number | null;  // verified resume alignment score
};

export type JobSignals = {
  ageDays: number | null;
  isGhostSuspect: boolean;
  ghostReasons: string[];
  isLowFit: boolean;
  badges: Array<{ kind: 'amber' | 'rose' | 'blue'; label: string }>;
};

export const GHOST_AGE_DAYS = 45;
export const GHOST_REPOST_COUNT = 3;
// 75 labeled a 72% match with every required skill verified as "Low Fit — Skip
// Recommended" (caught in the v1.1.18 user sweep) — match scores in this system
// cluster high, so the skip line must sit well below the strong-match band
export const LOW_FIT_THRESHOLD = 50;

function daysSince(iso: string | null | undefined, now: Date): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return Math.floor((now.getTime() - t) / 86_400_000);
}

export function analyzeJobSignals(job: JobSignalInput, now: Date = new Date()): JobSignals {
  // earliest evidence of the posting's true age wins — reposts refresh postedAt,
  // so firstSeenAt is often the more honest signal
  const ages = [daysSince(job.postedAt, now), daysSince(job.firstSeenAt, now)].filter((x): x is number => x !== null);
  const ageDays = ages.length ? Math.max(...ages) : null;

  const ghostReasons: string[] = [];
  if (ageDays !== null && ageDays >= GHOST_AGE_DAYS) {
    ghostReasons.push(`posted ${ageDays} days ago`);
  }
  if ((job.repostCount ?? 0) >= GHOST_REPOST_COUNT) {
    ghostReasons.push(`reposted ${job.repostCount} times`);
  }
  const isGhostSuspect = ghostReasons.length > 0;

  const isLowFit = job.alignmentPct !== null && job.alignmentPct !== undefined && job.alignmentPct < LOW_FIT_THRESHOLD;

  const badges: JobSignals['badges'] = [];
  if (isGhostSuspect) badges.push({ kind: 'amber', label: 'Possible Ghost / Repost' });
  if (isLowFit) badges.push({ kind: 'rose', label: 'Low Fit — Skip Recommended' });

  return { ageDays, isGhostSuspect, ghostReasons, isLowFit, badges };
}
