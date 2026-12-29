import { describe, expect, it } from 'vitest';
import { scoreJobsWithWasm } from './engine';
import type { JobListing } from '../types';
import type { ResumeProfile } from '../types';

const profile: ResumeProfile = {
  id: 'p1', fullName: 'Test User', headline: 'HR Operations Specialist', email: '', phone: '',
  location: 'Bengaluru', summary: '', skills: ['hris', 'onboarding', 'workday'],
  experience: [], education: '', targetRoles: ['HR Operations'], workMode: 'onsite',
  preferredLocations: ['Bengaluru'], minSalary: 0, yearsExperience: 3,
  createdAt: '', updatedAt: '',
} as unknown as ResumeProfile;

const job = (location: string, remote: boolean): JobListing => ({
  id: `j-${location}`, title: 'HR Operations Specialist', company: 'Acme', location, remote,
  salaryMin: undefined, salaryMax: undefined, salaryLabel: '', source: 'Remotive',
  dataOrigin: 'live-api', url: '', postedAt: '', description: 'hris onboarding workday operations',
  requiredSkills: ['hris', 'onboarding', 'workday'], matchScore: 0, matchedSkills: [], missingSkills: [], status: 'new',
} as unknown as JobListing);

describe('location-blind scoring fix (#102)', () => {
  it('an onsite job in the preferred city outscores the identical job abroad', () => {
    const near = scoreJobsWithWasm(profile, [job('Bengaluru, India', false)]).jobs[0].matchScore;
    const far = scoreJobsWithWasm(profile, [job('Berlin, Germany', false)]).jobs[0].matchScore;
    expect(near).toBeGreaterThan(far);
  });

  it('remote jobs are not crushed for onsite users but local onsite still wins', () => {
    const local = scoreJobsWithWasm(profile, [job('Bengaluru, India', false)]).jobs[0].matchScore;
    const remote = scoreJobsWithWasm(profile, [job('Remote', true)]).jobs[0].matchScore;
    expect(local).toBeGreaterThan(remote);
    expect(remote).toBeGreaterThan(0);
  });

  it('remote-preferring users see no location penalty — their geography is irrelevant', () => {
    const remoteProfile = { ...profile, workMode: 'remote' } as ResumeProfile;
    const a = scoreJobsWithWasm(remoteProfile, [job('Berlin, Germany', true)]).jobs[0].matchScore;
    const b = scoreJobsWithWasm(remoteProfile, [job('Bengaluru, India', true)]).jobs[0].matchScore;
    expect(a).toBe(b);
  });

  it('empty preferred locations preserve the pre-fix behavior exactly', () => {
    const noPref = { ...profile, preferredLocations: [] } as ResumeProfile;
    const a = scoreJobsWithWasm(noPref, [job('Berlin, Germany', false)]).jobs[0].matchScore;
    const b = scoreJobsWithWasm(noPref, [job('Bengaluru, India', false)]).jobs[0].matchScore;
    expect(a).toBe(b);
  });
});
