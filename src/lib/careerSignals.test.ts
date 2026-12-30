import { describe, it, expect } from 'vitest';
import { analyzeJobSignals, GHOST_AGE_DAYS, LOW_FIT_THRESHOLD } from './jobSignals';
import { computeFollowUpNudges, draftFollowUpNote } from './followUpNudges';

const NOW = new Date('2026-12-22T12:00:00Z');
const isoDaysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();

describe('ghost-job & low-fit signals', () => {
  it('flags postings older than 45 days as ghost suspects', () => {
    const s = analyzeJobSignals({ postedAt: isoDaysAgo(60), alignmentPct: 88 }, NOW);
    expect(s.isGhostSuspect).toBe(true);
    expect(s.ghostReasons[0]).toContain('60 days');
    expect(s.badges.some((b) => b.label === 'Possible Ghost / Repost')).toBe(true);
  });

  it('does not flag fresh postings', () => {
    const s = analyzeJobSignals({ postedAt: isoDaysAgo(10), alignmentPct: 88 }, NOW);
    expect(s.isGhostSuspect).toBe(false);
    expect(s.badges).toHaveLength(0);
  });

  it('flags repeated reposting even when postedAt looks fresh', () => {
    const s = analyzeJobSignals({ postedAt: isoDaysAgo(3), repostCount: 4, alignmentPct: 90 }, NOW);
    expect(s.isGhostSuspect).toBe(true);
    expect(s.ghostReasons[0]).toContain('reposted 4 times');
  });

  it('uses firstSeenAt when postedAt is refreshed by a repost', () => {
    const s = analyzeJobSignals({ postedAt: isoDaysAgo(2), firstSeenAt: isoDaysAgo(80), alignmentPct: 90 }, NOW);
    expect(s.ageDays).toBe(80);
    expect(s.isGhostSuspect).toBe(true);
  });

  it(`flags alignment below ${LOW_FIT_THRESHOLD}% as low-fit with skip recommendation`, () => {
    const s = analyzeJobSignals({ postedAt: isoDaysAgo(5), alignmentPct: LOW_FIT_THRESHOLD - 1 }, NOW);
    expect(s.isLowFit).toBe(true);
    expect(s.badges.some((b) => b.label === 'Low Fit — Skip Recommended')).toBe(true);
  });

  it('does not low-fit at exactly the threshold', () => {
    const s = analyzeJobSignals({ postedAt: isoDaysAgo(5), alignmentPct: LOW_FIT_THRESHOLD }, NOW);
    expect(s.isLowFit).toBe(false);
  });

  it('handles missing dates gracefully', () => {
    const s = analyzeJobSignals({ alignmentPct: null }, NOW);
    expect(s.ageDays).toBeNull();
    expect(s.isGhostSuspect).toBe(false);
    expect(s.isLowFit).toBe(false);
  });

  it(`boundary: exactly ${GHOST_AGE_DAYS} days is a suspect`, () => {
    expect(analyzeJobSignals({ postedAt: isoDaysAgo(GHOST_AGE_DAYS) }, NOW).isGhostSuspect).toBe(true);
    expect(analyzeJobSignals({ postedAt: isoDaysAgo(GHOST_AGE_DAYS - 1) }, NOW).isGhostSuspect).toBe(false);
  });
});

describe('7-day follow-up nudges', () => {
  const base = { id: 'a1', company: 'PhonePe', role: 'HR Specialist', status: 'submitted', submittedAt: isoDaysAgo(9) };

  it('nudges quiet applications submitted >= 7 days ago', () => {
    const n = computeFollowUpNudges([base], NOW);
    expect(n).toHaveLength(1);
    expect(n[0].daysWaiting).toBe(9);
    expect(n[0].company).toBe('PhonePe');
  });

  it('never nudges fresh applications', () => {
    expect(computeFollowUpNudges([{ ...base, submittedAt: isoDaysAgo(5) }], NOW)).toHaveLength(0);
  });

  it('never nudges terminal or active statuses', () => {
    for (const status of ['interviewing', 'offer', 'rejected', 'withdrawn']) {
      expect(computeFollowUpNudges([{ ...base, status }], NOW)).toHaveLength(0);
    }
  });

  it('never nudges when the employer has replied', () => {
    expect(computeFollowUpNudges([{ ...base, hasReply: true }], NOW)).toHaveLength(0);
  });

  it('never nudges when there is post-submission activity', () => {
    expect(computeFollowUpNudges([{ ...base, lastActivityAt: isoDaysAgo(2) }], NOW)).toHaveLength(0);
  });

  it('sorts longest-waiting first', () => {
    const nudges = computeFollowUpNudges([
      { ...base, id: 'a', submittedAt: isoDaysAgo(8) },
      { ...base, id: 'b', submittedAt: isoDaysAgo(20) },
      { ...base, id: 'c', submittedAt: isoDaysAgo(12) },
    ], NOW);
    expect(nudges.map((n) => n.id)).toEqual(['b', 'c', 'a']);
  });

  it('boundary: exactly 7 days nudges, 6 does not', () => {
    expect(computeFollowUpNudges([{ ...base, submittedAt: isoDaysAgo(7) }], NOW)).toHaveLength(1);
    expect(computeFollowUpNudges([{ ...base, submittedAt: isoDaysAgo(6) }], NOW)).toHaveLength(0);
  });

  it('drafts honest plain-English follow-up notes', () => {
    const note = draftFollowUpNote({ id: 'a1', company: 'PhonePe', role: 'HR Specialist', daysWaiting: 9, submittedAt: '' }, 'Shanmathi Murali');
    expect(note).toContain('PhonePe');
    expect(note).toContain('HR Specialist');
    expect(note).toContain('9 days ago');
    expect(note).toContain('Shanmathi Murali');
    expect(note).not.toContain('[Add metric]');
  });

  it('badges fresh postings — the cheapest anti-ghosting signal', () => {
    const now = new Date('2026-01-15T12:00:00Z');
    const fresh = analyzeJobSignals({ postedAt: '2026-01-14T12:00:00Z', firstSeenAt: null, repostCount: 0, alignmentPct: 80, postedAtSource: 'adapter' }, now);
    expect(fresh.isFresh).toBe(true);
    expect(fresh.badges.some((b) => b.kind === 'green')).toBe(true);
  });

  it('staleness past 72h loses the fresh badge', () => {
    const now = new Date('2026-01-15T12:00:00Z');
    const stale = analyzeJobSignals({ postedAt: '2026-01-10T12:00:00Z', firstSeenAt: null, repostCount: 0, alignmentPct: 80, postedAtSource: 'adapter' }, now);
    expect(stale.isFresh).toBe(false);
    expect(stale.badges.some((b) => b.kind === 'green')).toBe(false);
  });

  it('ghost suspects never carry the fresh badge even when young', () => {
    const now = new Date('2026-01-15T12:00:00Z');
    const ghost = analyzeJobSignals({ postedAt: '2026-01-14T12:00:00Z', firstSeenAt: '2025-11-01T12:00:00Z', repostCount: 5, alignmentPct: 80 }, now);
    expect(ghost.isGhostSuspect).toBe(true);
    expect(ghost.isFresh).toBe(false);
  });

  it('a legitimate repost refresh resets freshness — the queue really is new', () => {
    const now = new Date('2026-01-15T12:00:00Z');
    const reposted = analyzeJobSignals({ postedAt: '2026-01-14T12:00:00Z', firstSeenAt: '2025-12-20T12:00:00Z', repostCount: 1, alignmentPct: 80, postedAtSource: 'adapter' }, now);
    expect(reposted.isFresh).toBe(true);
  });

  it('import-time postedAt never reads as fresh — provenance is required', () => {
    const now = new Date('2026-01-15T12:00:00Z');
    // an AI-imported job: postedAt is the import moment, postedAtSource absent/fallback
    const imported = analyzeJobSignals({ postedAt: '2026-01-15T11:59:00Z', firstSeenAt: null, repostCount: 0, alignmentPct: 80 }, now);
    expect(imported.isFresh).toBe(false);
    expect(imported.badges.some((b) => b.kind === 'green')).toBe(false);
  });

  it('scan-system firstSeenAt can establish freshness on its own', () => {
    const now = new Date('2026-01-15T12:00:00Z');
    const scanned = analyzeJobSignals({ postedAt: null, firstSeenAt: '2026-01-14T12:00:00Z', repostCount: 0, alignmentPct: 80 }, now);
    expect(scanned.isFresh).toBe(true);
  });
});
