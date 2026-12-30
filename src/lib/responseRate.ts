// response-rate learning (#214): the fit gate's warning is generic until the
// user's own outcome data can speak. once it can, the most honest possible
// anti-rejection evidence is their own history — "your applications below
// 40% fit: 0 responses in 6 resolved" — at the exact decision moment.
// small samples are labeled, never hidden: a bucket needs resolved outcomes
// before it may claim anything.

export interface FitBucketStats {
  bucket: 'low' | 'mid' | 'high';
  applied: number;
  responded: number; // interviewing or offer — the pipeline moved
  rejected: number;
  ghosted: number;
  pending: number; // applied, no outcome yet
}

export type FitBucket = 'low' | 'mid' | 'high';

export function fitBucket(score: number): FitBucket {
  if (score < 40) return 'low';
  if (score < 70) return 'mid';
  return 'high';
}

interface StageLike {
  stage: string;
  matchScore: number;
}

/** stats per fit bucket from pipeline cards. only applications that were
 * actually submitted count — queued/drafted cards never entered a funnel */
export function bucketStats(cards: StageLike[]): Map<FitBucket, FitBucketStats> {
  const stats = new Map<FitBucket, FitBucketStats>();
  for (const bucket of ['low', 'mid', 'high'] as const) {
    stats.set(bucket, { bucket, applied: 0, responded: 0, rejected: 0, ghosted: 0, pending: 0 });
  }
  for (const card of cards) {
    if (card.stage === 'queued') continue;
    if (typeof card.matchScore !== 'number' || card.matchScore <= 0) continue;
    const bucket = fitBucket(card.matchScore);
    const s = stats.get(bucket)!;
    s.applied += 1;
    if (card.stage === 'interviewing' || card.stage === 'offer') s.responded += 1;
    else if (card.stage === 'rejected') s.rejected += 1;
    else if (card.stage === 'ghosted') s.ghosted += 1;
    else s.pending += 1;
  }
  return stats;
}

/** the gate-ready sentence, or null when the data can't honestly speak.
 * a bucket needs at least 3 resolved outcomes (response/rejection/ghosting)
 * before a rate is worth saying — below that it's noise, not evidence */
export function gateEvidence(cards: StageLike[], score: number): string | null {
  const bucket = fitBucket(score);
  const s = bucketStats(cards).get(bucket);
  if (!s) return null;
  const resolved = s.responded + s.rejected + s.ghosted;
  if (resolved < 3) return null;
  const label = bucket === 'low' ? 'below 40% fit' : bucket === 'mid' ? '40–70% fit' : 'above 70% fit';
  if (s.responded === 0) {
    return `Your own history: applications ${label} — 0 responses in ${resolved} resolved outcome${resolved === 1 ? '' : 's'}.`;
  }
  const rate = Math.round((s.responded / resolved) * 100);
  return `Your own history: applications ${label} — ${s.responded} response${s.responded === 1 ? '' : 's'} in ${resolved} resolved (${rate}%).`;
}
