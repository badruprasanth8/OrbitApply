import { describe, it, expect } from 'vitest';
import { computeStages, conversionByChannel, followUpsDue, failurePatterns, wallOfFailure } from './volumeSearch';
import type { ApplicationRecord, OutreachContact, InterviewFeedback } from '../types';

const app = (over: Partial<ApplicationRecord>): ApplicationRecord => ({
  id: 'a1', jobId: 'j1', jobTitle: 't', company: 'c', source: 'linkedin', applyUrl: '', matchScore: 80,
  accountId: 'x', accountLabel: 'x', mode: 'auto', status: 'submitted', appliedAt: new Date().toISOString(),
  confirmationCode: '', tailoredCoverNote: '', ...over,
});

describe('computeStages', () => {
  it('counts interviewing via stage overrides and computes conversion', () => {
    const apps = [app({ id: 'a' }), app({ id: 'b' }), app({ id: 'c', status: 'failed' })];
    const stages = computeStages(apps, { b: 'interview scheduled' });
    expect(stages.interviewing).toBe(1);
    expect(stages.failed).toBe(1);
    expect(stages.interviewConversionPct).toBeCloseTo(33.3, 1);
  });

  it('zero applications yields zero conversion, never NaN', () => {
    expect(computeStages([]).interviewConversionPct).toBe(0);
  });
});

describe('conversionByChannel', () => {
  it('ranks channels by conversion and normalizes case', () => {
    const apps = [
      app({ id: '1', source: 'LinkedIn' }),
      app({ id: '2', source: 'linkedin' }),
      app({ id: '3', source: 'cold-outreach' }),
    ];
    const rows = conversionByChannel(apps, { '3': 'interviewing' });
    expect(rows[0].channel).toBe('cold-outreach');
    expect(rows[0].conversionPct).toBe(100);
    const linkedin = rows.find((r) => r.channel === 'linkedin');
    expect(linkedin?.total).toBe(2);
  });
});

describe('followUpsDue', () => {
  it('returns only actionable contacts past their follow-up date, soonest first', () => {
    const past = new Date(Date.now() - 86400_000).toISOString();
    const future = new Date(Date.now() + 86400_000).toISOString();
    const contacts = [
      { id: 'due', followUpAt: past, status: 'sent' },
      { id: 'notyet', followUpAt: future, status: 'sent' },
      { id: 'replied', followUpAt: past, status: 'replied' },
    ] as OutreachContact[];
    const due = followUpsDue(contacts);
    expect(due.map((c) => c.id)).toEqual(['due']);
  });
});

describe('failurePatterns', () => {
  it('aggregates failures by round type, skipping pending', () => {
    const fb = [
      { roundType: 'dsa', outcome: 'failed' },
      { roundType: 'dsa', outcome: 'passed' },
      { roundType: 'system-design', outcome: 'failed' },
      { roundType: 'culture', outcome: 'pending' },
    ] as InterviewFeedback[];
    const rows = failurePatterns(fb);
    expect(rows[0]).toMatchObject({ roundType: 'dsa', failed: 1, total: 2 });
    expect(rows.find((r) => r.roundType === 'culture')).toBeUndefined();
  });
});

describe('wallOfFailure', () => {
  it('never frames rejection as failure of the person', () => {
    const wall = wallOfFailure([app({ id: 'x', status: 'failed' }), app({ id: 'y', status: 'failed' })]);
    expect(wall.rejections).toBe(2);
    expect(wall.message).not.toMatch(/you failed/i);
    expect(wall.message.length).toBeGreaterThan(10);
  });
});

describe('wallOfFailure edge cases (review regressions)', () => {
  it('a rejected application is not counted in play', () => {
    const apps = [app({ id: 'x' })];
    const fb = [{ applicationId: 'x', outcome: 'failed', roundType: 'dsa' }] as InterviewFeedback[];
    const wall = wallOfFailure(apps, { x: 'interviewing' }, fb);
    expect(wall.rejections).toBe(1);
    expect(wall.interviews).toBe(0);
  });

  it('feedback for purged applications does not inflate rejections', () => {
    const fb = [{ applicationId: 'ghost', outcome: 'failed', roundType: 'dsa' }] as InterviewFeedback[];
    const wall = wallOfFailure([], {}, fb);
    expect(wall.rejections).toBe(0);
    expect(wall.totalApplications).toBe(0);
  });
});

it('a passed round after a failed round keeps the application in play', () => {
  const apps = [app({ id: 'y' })];
  const fb = [
    { applicationId: 'y', outcome: 'failed', roundType: 'dsa', createdAt: '2026-01-01T00:00:00Z' },
    { applicationId: 'y', outcome: 'passed', roundType: 'system_design', createdAt: '2026-01-05T00:00:00Z' },
  ] as InterviewFeedback[];
  const wall = wallOfFailure(apps, { y: 'interviewing' }, fb);
  expect(wall.rejections).toBe(0);
  expect(wall.interviews).toBe(1);
});
