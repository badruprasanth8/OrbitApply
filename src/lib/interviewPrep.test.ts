import { describe, it, expect } from 'vitest';
import { buildInterviewPrep } from './interviewPrep';
import { EMPTY_PROFILE } from '../data/defaults';
import type { JobListing } from '../types';

const profile = {
  ...EMPTY_PROFILE,
  fullName: 'Ada Lovelace',
  headline: 'Senior Frontend Engineer',
  skills: ['typescript', 'react', 'node.js', 'docker', 'ci/cd'],
  experience: [
    {
      id: 'e1',
      role: 'Senior Frontend Engineer',
      company: 'Brightline',
      duration: '2021 — Present',
      highlights: [
        'Led migration of 40+ repositories to typescript and react, cutting regression defects by 62%',
        'Built docker-based CI pipeline, reducing deploy time by 45%',
      ],
    },
  ],
};

const job = {
  id: 'j1', title: 'Senior Platform Engineer', company: 'Acme', location: 'Remote', remote: true,
  salaryLabel: '', source: 'Remotive' as const, dataOrigin: 'live-api' as const, url: '', postedAt: '',
  description: '', requiredSkills: ['typescript', 'react', 'kubernetes', 'terraform'],
  matchScore: 70, matchedSkills: ['typescript', 'react'], missingSkills: ['kubernetes', 'terraform'], status: 'applied' as const,
} as JobListing;

describe('buildInterviewPrep', () => {
  it('identifies honest gaps and never lists them as strengths', () => {
    const brief = buildInterviewPrep(profile, job);
    const gapSkills = brief.gapDefense.map((g) => g.gapSkill);
    expect(gapSkills).toContain('kubernetes');
    expect(gapSkills).toContain('terraform');
    expect(brief.verifiedStrengths.map((s) => s.skill)).not.toContain('kubernetes');
    expect(brief.verifiedStrengths.map((s) => s.skill)).toContain('typescript');
  });

  it('coaches gaps using adjacent verified metrics', () => {
    const brief = buildInterviewPrep(profile, job);
    const k8s = brief.gapDefense.find((g) => g.gapSkill === 'kubernetes')!;
    // kubernetes adjacency includes docker + ci/cd, both owned
    expect(k8s.defense).toContain('docker');
    expect(k8s.adjacentMetric).toBeTruthy();
    expect(k8s.adjacentMetric).toContain('45%');
  });

  it('strengths cite real quantified evidence from the profile', () => {
    const brief = buildInterviewPrep(profile, job);
    const ts = brief.verifiedStrengths.find((s) => s.skill === 'typescript')!;
    expect(ts.evidence).toContain('62%');
  });

  it('recruiter note references company, role and a real metric', () => {
    const brief = buildInterviewPrep(profile, job);
    expect(brief.recruiterNote).toContain('Acme');
    expect(brief.recruiterNote).toContain('Senior Platform Engineer');
    expect(brief.recruiterNote.toLowerCase()).toContain('led migration');
  });

  it('questions to expect include the primary gap', () => {
    const brief = buildInterviewPrep(profile, job);
    expect(brief.questionsToExpect.some((q) => q.includes('kubernetes'))).toBe(true);
  });

  it('handles jobs with no gaps gracefully', () => {
    const noGapJob = { ...job, requiredSkills: ['typescript'], matchedSkills: ['typescript'] };
    const brief = buildInterviewPrep(profile, noGapJob);
    expect(brief.gapDefense).toHaveLength(0);
    expect(brief.questionsToExpect.length).toBeGreaterThan(0);
  });
});
