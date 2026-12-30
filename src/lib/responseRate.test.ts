import { describe, it, expect } from 'vitest';
import { bucketStats, gateEvidence, fitBucket } from './responseRate';

describe('response-rate learning', () => {
  it('buckets fit boundaries correctly', () => {
    expect(fitBucket(39)).toBe('low');
    expect(fitBucket(40)).toBe('mid');
    expect(fitBucket(69)).toBe('mid');
    expect(fitBucket(70)).toBe('high');
  });

  it('counts outcomes per bucket, excluding queued cards', () => {
    const cards = [
      { stage: 'ghosted', matchScore: 30 },
      { stage: 'rejected', matchScore: 35 },
      { stage: 'interviewing', matchScore: 75 },
      { stage: 'queued', matchScore: 30 }, // never entered a funnel
      { stage: 'applied', matchScore: 32 }, // pending
    ];
    const low = bucketStats(cards).get('low')!;
    expect(low.ghosted).toBe(1);
    expect(low.rejected).toBe(1);
    expect(low.pending).toBe(1);
    expect(low.applied).toBe(3);
    expect(bucketStats(cards).get('high')!.responded).toBe(1);
  });

  it('stays silent below 3 resolved outcomes — noise is not evidence', () => {
    const cards = [
      { stage: 'ghosted', matchScore: 30 },
      { stage: 'rejected', matchScore: 35 },
    ];
    expect(gateEvidence(cards, 25)).toBeNull();
  });

  it('zero responses in a resolved bucket says exactly that', () => {
    const cards = [
      { stage: 'ghosted', matchScore: 30 },
      { stage: 'rejected', matchScore: 35 },
      { stage: 'ghosted', matchScore: 20 },
    ];
    expect(gateEvidence(cards, 25)).toBe('Your own history: applications below 40% fit — 0 responses in 3 resolved outcomes.');
  });

  it('response rates read honestly when responses exist', () => {
    const cards = [
      { stage: 'interviewing', matchScore: 80 },
      { stage: 'rejected', matchScore: 75 },
      { stage: 'ghosted', matchScore: 90 },
      { stage: 'offer', matchScore: 85 },
    ];
    expect(gateEvidence(cards, 78)).toBe('Your own history: applications above 70% fit — 2 responses in 4 resolved (50%).');
  });
});
