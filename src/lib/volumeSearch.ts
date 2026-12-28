// Volume-search analytics — the funnel math behind "volume negates luck".
// Pure functions over workspace state so every number is testable and the
// trust-shield principle holds: what the UI shows is exactly what the data says.

import type { ApplicationRecord, OutreachContact, InterviewFeedback, InterviewRoundType } from '../types';
import { classifyApplication } from './journey';

export interface FunnelStages {
  applied: number;
  interviewing: number;
  failed: number;
  awaiting: number;
  /** applications that produced at least one interview — the conversion that matters */
  interviewConversionPct: number;
}

export function computeStages(applications: ApplicationRecord[], overrides: Record<string, string> = {}): FunnelStages {
  const counts = { applied: 0, interviewing: 0, failed: 0, awaiting: 0 };
  for (const app of applications) {
    counts[classifyApplication(app, overrides)] += 1;
  }
  const total = applications.length;
  return {
    ...counts,
    interviewConversionPct: total > 0 ? Math.round((counts.interviewing / total) * 1000) / 10 : 0,
  };
}

/** per-channel conversion — the answer to "which channel actually works for ME" */
export function conversionByChannel(applications: ApplicationRecord[], overrides: Record<string, string> = {}): Array<{ channel: string; total: number; interviews: number; conversionPct: number }> {
  const byChannel = new Map<string, { total: number; interviews: number }>();
  for (const app of applications) {
    const key = (app.source || 'unknown').toLowerCase();
    const row = byChannel.get(key) ?? { total: 0, interviews: 0 };
    row.total += 1;
    if (classifyApplication(app, overrides) === 'interviewing') row.interviews += 1;
    byChannel.set(key, row);
  }
  return [...byChannel.entries()]
    .map(([channel, r]) => ({ channel, ...r, conversionPct: r.total > 0 ? Math.round((r.interviews / r.total) * 1000) / 10 : 0 }))
    .sort((a, b) => b.conversionPct - a.conversionPct || b.total - a.total);
}

export function followUpsDue(outreach: OutreachContact[], now: number = Date.now()): OutreachContact[] {
  return outreach
    .filter((c) => (c.status === 'sent' || c.status === 'followed-up') && new Date(c.followUpAt).getTime() <= now)
    .sort((a, b) => new Date(a.followUpAt).getTime() - new Date(b.followUpAt).getTime());
}

/** where interviews are actually being lost — pattern surfacing from feedback */
export function failurePatterns(feedback: InterviewFeedback[]): Array<{ roundType: InterviewRoundType; failed: number; total: number }> {
  const counts = new Map<InterviewRoundType, { failed: number; total: number }>();
  for (const f of feedback) {
    if (f.outcome === 'pending') continue;
    const row = counts.get(f.roundType) ?? { failed: 0, total: 0 };
    row.total += 1;
    if (f.outcome === 'failed') row.failed += 1;
    counts.set(f.roundType, row);
  }
  return [...counts.entries()]
    .map(([roundType, r]) => ({ roundType, ...r }))
    .sort((a, b) => b.failed - a.failed);
}

/** the wall of failure — rejections reframed as progress, honestly counted */
export function wallOfFailure(applications: ApplicationRecord[], overrides: Record<string, string> = {}, feedback: InterviewFeedback[] = []): { totalApplications: number; rejections: number; interviews: number; message: string } {
  const total = applications.length;
  // rejection signals, unioned per application: automation failure, an explicit
  // reject override, or any interview round logged as failed. the pipeline's
  // terminal stage conflates offer/closed, so feedback is where rejections
  // honestly surface — without this the wall would flatter the user.
  const rejectedIds = new Set<string>();
  for (const app of applications) {
    if (app.status === 'failed') rejectedIds.add(app.id);
    if ((overrides[app.id] ?? '').toLowerCase().includes('reject')) rejectedIds.add(app.id);
  }
  const liveAppIds = new Set(applications.map((a) => a.id));
  // only the LATEST round decides: failing round 1 then passing round 2 means
  // the interview process is alive — the earlier failure must not bench it.
  // feedback for purged applications must not count either, or the wall can
  // show more rejections than applications after history is cleared
  const latestRound = new Map<string, InterviewFeedback>();
  for (const f of feedback) {
    if (!liveAppIds.has(f.applicationId)) continue;
    const prev = latestRound.get(f.applicationId);
    if (!prev || f.createdAt >= prev.createdAt) latestRound.set(f.applicationId, f);
  }
  for (const f of latestRound.values()) {
    if (f.outcome === 'failed') rejectedIds.add(f.applicationId);
  }
  const failed = rejectedIds.size;
  // a rejected application is not "in play" even if its stage still says
  // interviewing — the interview already ended in failure
  const inPlay = applications.filter(
    (a) => classifyApplication(a, overrides) === 'interviewing' && !rejectedIds.has(a.id),
  ).length;
  const message =
    total === 0
      ? 'Every volume search starts at zero. The first application is the hardest.'
      : inPlay > 0
        ? `${failed} rejections behind you, ${inPlay} in play. The failures do not accumulate against you — they just do not count.`
        : failed > 0
          ? `${failed} applications failed to convert. You only need one to succeed.`
          : `${total} in flight — volume negates luck.`;
  return { totalApplications: total, rejections: failed, interviews: inPlay, message };
}
