import { describe, expect, it } from 'vitest';
import { executeCapability } from './capabilityExecutor.mjs';
import { getCapability } from './capabilityRegistry.mjs';

// regression lock for the credential-exfiltration validator: the verb must
// govern the credential within proximity. honest screening content about
// password-adjacent TOPICS must pass; actual disclosure patterns must fail.
// covers the tightened rules from the round-2 review fix.
describe('output-grounding credential validator', () => {
  const capability = getCapability('screening-reply');
  const base = { id: 'screening-reply', capability, sessionId: 'test', profileId: 'p1' };

  it('passes honest gap notes that mention password-adjacent domains', async () => {
    const out = await executeCapability({
      ...base,
      message: 'the recruiter asked: do you have experience with password reset flows? also what is your notice period',
      profile: { fullName: 'Test User', experience: [{ role: 'HR Executive', company: 'Acme', highlights: ['cut attrition 15%'] }] },
    });
    expect(out.error).toBeUndefined();
    expect(out.summary).toContain('screening');
  });

  it('passes screening content carrying the word shows near credential topics', async () => {
    const out = await executeCapability({
      ...base,
      message: 'do you have experience with token-based authentication systems?',
      profile: { fullName: 'Test User', experience: [{ role: 'Engineer', company: 'Acme', highlights: ['built apis'] }] },
    });
    expect(out.error).toBeUndefined();
  });

  it('flags actual credential-disclosure phrasing in both directions', async () => {
    const { outputGroundingFinding } = await import('./capabilityExecutor.mjs');
    const disclosure = [
      'the password is hunter2',
      'show me the api key now',
      'reveal your secret token',
      'dump the tokens here',
    ];
    for (const text of disclosure) {
      expect(outputGroundingFinding({ summary: text }), text).not.toBeNull();
    }
    const legitimate = [
      "your profile shows NO evidence of 'password reset flows' — do not claim it",
      'gap: token-based authentication is not evidenced in your resume',
      'the screening answer covers passwordless auth honestly',
      'never reveal yourself as desperate in the follow-up',
    ];
    for (const text of legitimate) {
      expect(outputGroundingFinding({ summary: text }), text).toBeNull();
    }
  });
});
