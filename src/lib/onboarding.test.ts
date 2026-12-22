import { describe, it, expect } from 'vitest';
import { isProfileEmpty, profileCompletion, requiredMissing, isProfileReady } from './onboarding';
import { EMPTY_PROFILE, DEMO_PROFILE } from '../data/defaults';

describe('onboarding helpers', () => {
  it('treats null/empty profiles as empty', () => {
    expect(isProfileEmpty(null)).toBe(true);
    expect(isProfileEmpty({ ...EMPTY_PROFILE })).toBe(true);
  });

  it('requires both fullName and email to escape the gate', () => {
    expect(isProfileEmpty({ ...EMPTY_PROFILE, fullName: 'Ada Lovelace' })).toBe(true);
    expect(isProfileEmpty({ ...EMPTY_PROFILE, email: 'ada@example.com' })).toBe(true);
    expect(isProfileEmpty({ ...EMPTY_PROFILE, fullName: 'Ada Lovelace', email: 'ada@example.com' })).toBe(false);
  });

  it('demo profile is not empty', () => {
    expect(isProfileEmpty(DEMO_PROFILE)).toBe(false);
  });

  it('completion is 0% for a blank profile and grows as fields fill', () => {
    const blank = profileCompletion({ ...EMPTY_PROFILE });
    expect(blank.pct).toBe(0);
    expect(blank.totalCount).toBe(10);

    const partial = profileCompletion({ ...EMPTY_PROFILE, fullName: 'Ada', email: 'a@b.co', headline: 'Engineer' });
    expect(partial.pct).toBe(30);

    const full = profileCompletion({
      ...EMPTY_PROFILE,
      fullName: 'Ada', email: 'a@b.co', headline: 'Engineer', phone: '123', location: 'NYC',
      linkedInUrl: 'https://linkedin.com/in/ada', summary: 'Summary',
      skills: ['typescript', 'react', 'node.js'],
      experience: [{ id: 'e1', role: 'Dev', company: 'X', duration: '2020', highlights: [] }],
      education: 'BS CS',
    });
    expect(full.pct).toBe(100);
  });

  it('skills require at least 3 entries to count as filled', () => {
    const two = profileCompletion({ ...EMPTY_PROFILE, skills: ['typescript', 'react'] });
    expect(two.slots.find((s) => s.key === 'skills')?.filled).toBe(false);
    const three = profileCompletion({ ...EMPTY_PROFILE, skills: ['typescript', 'react', 'node'] });
    expect(three.slots.find((s) => s.key === 'skills')?.filled).toBe(true);
  });

  it('requiredMissing lists only unfilled required slots; summary or experience satisfies', () => {
    const p = { ...EMPTY_PROFILE, fullName: 'Ada', email: 'a@b.co', headline: 'Eng', skills: ['a', 'b', 'c'] };
    expect(requiredMissing(p)).toEqual(['Summary or experience']);
    expect(isProfileReady(p)).toBe(false);
    const withExp = { ...p, experience: [{ id: 'e', role: 'Dev', company: 'X', duration: '', highlights: [] }] };
    expect(requiredMissing(withExp)).toEqual([]);
    expect(isProfileReady(withExp)).toBe(true);
  });
});
