import { describe, expect, it } from 'vitest';
// @ts-expect-error no types for the .mjs module
import { draftScreeningReply } from './copilotGenerators.mjs';

const PROFILE = {
  fullName: 'Shanmathi Murali', location: 'Bengaluru', minSalary: 900000, yearsExperience: 5,
  skills: ['hr operations', 'successfactors'],
  experience: [{ role: 'HR Operations Specialist', company: 'TechCorp', duration: '2021 - Present', highlights: ['managed employee lifecycle administration across india and apac markets'] }],
};
const RECRUITER = 'Are you currently based in Bengaluru? The role requires working from the office 3 days per week. What are your current salary expectations? Do you have previous experience supporting HR operations across APAC markets? Would you be open to a brief introductory call?';

describe('draftScreeningReply (#213)', () => {
  it('grounds location, salary and experience in profile facts', () => {
    const out = draftScreeningReply(PROFILE, RECRUITER);
    expect(out).toContain('based in Bengaluru');
    expect(out).toContain('LPA');
    expect(out).toContain('TechCorp');
    expect(out).toContain('apac');
  });

  it('flags gaps instead of fabricating — the anti-rejection premise', () => {
    const thin = { fullName: 'X', skills: [], experience: [] };
    const out = draftScreeningReply(thin, 'Do you have experience with kubernetes clusters?');
    expect(out).toContain('NO evidence');
    expect(out).not.toContain('Yes — at');
  });

  it('bracket-fills facts only the user knows instead of guessing', () => {
    const out = draftScreeningReply(PROFILE, 'What is your notice period? Are you open to a quick call?');
    expect(out).toContain('[your notice period');
    expect(out).toContain('[2-3 time slots');
  });

  it('asks for the recruiter message when nothing is detectable', () => {
    expect(draftScreeningReply(PROFILE, 'hi')).toContain('Paste the recruiter');
  });
});
