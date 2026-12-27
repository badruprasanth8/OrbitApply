import { describe, it, expect } from 'vitest';
import { curateResumeFromGraph } from './jdCurator.mjs';

function profileWith(experiences: Array<{ role: string; company: string; highlights: string[] }>) {
  return {
    fullName: 'Test Candidate',
    headline: 'Backend Engineer',
    email: 't@example.com',
    yearsExperience: 6,
    skills: ['Go', 'Kubernetes', 'PostgreSQL'],
    summary: 'Backend engineer with depth in distributed systems.',
    experience: experiences.map((e) => ({ ...e, duration: '2020 – Present' })),
  };
}

const jdAnalysis = {
  title: 'Backend Engineer',
  company: 'Acme Corp',
  matchedGraphSkills: [],
  mustHaveSkills: [],
  niceToHaveSkills: [],
  matchScoreBefore: 50,
  workMode: 'remote',
  keywords: [],
};

describe('cover note evidence attribution', () => {
  it('quantified bullet from the LATEST role is presented as recent work', () => {
    const profile = profileWith([
      { role: 'Senior Engineer', company: 'RecentCo', highlights: ['Led migration reducing latency 40% across services'] },
      { role: 'Engineer', company: 'OldCo', highlights: ['Maintained legacy systems without metrics here ok'] },
    ]);
    const { tailoredCoverNote } = curateResumeFromGraph({ profile, jdAnalysis });
    expect(tailoredCoverNote).toContain('In my recent work, I led migration reducing latency 40%');
  });

  it('quantified bullet from an OLDER role is attributed to that employer — never called recent', () => {
    const profile = profileWith([
      { role: 'Senior Engineer', company: 'RecentCo', highlights: ['Maintained production systems for the team'] },
      { role: 'Engineer', company: 'OldCo', highlights: ['Built pipeline processing 5M events per day'] },
    ]);
    const { tailoredCoverNote } = curateResumeFromGraph({ profile, jdAnalysis });
    expect(tailoredCoverNote).not.toContain('In my recent work, I built pipeline');
    expect(tailoredCoverNote).toContain('At OldCo, I built pipeline processing 5M events');
  });

  it('evidence quotes the ORIGINAL bullet — never the verb-upgraded rewrite', () => {
    const profile = profileWith([
      { role: 'Senior Engineer', company: 'RecentCo', highlights: ['Responsible for migration reducing incidents 30% across the platform'] },
    ]);
    const { tailoredCoverNote } = curateResumeFromGraph({ profile, jdAnalysis });
    // curateBulletVerbs rewrites "Responsible for" → "Spearheaded" in the curated
    // resume, but the cover note must never claim that inflated ownership
    expect(tailoredCoverNote).not.toContain('spearheaded');
    expect(tailoredCoverNote).not.toContain('Spearheaded');
    expect(tailoredCoverNote).toContain('migration reducing incidents 30%');
  });

  it('never produces broken grammar like "I responsible for"', () => {
    const profile = profileWith([
      { role: 'Senior Engineer', company: 'RecentCo', highlights: ['Responsible for migration reducing incidents 30% across the platform'] },
    ]);
    const { tailoredCoverNote } = curateResumeFromGraph({ profile, jdAnalysis });
    expect(tailoredCoverNote).not.toMatch(/I responsible for/i);
    // non-verb openings are quoted verbatim instead
    expect(tailoredCoverNote).toContain('“Responsible for migration reducing incidents 30% across the platform”');
  });

  it('past-tense openings still weave naturally after "I"', () => {
    const profile = profileWith([
      { role: 'Senior Engineer', company: 'RecentCo', highlights: ['Reduced incident rate 30% across the platform'] },
    ]);
    const { tailoredCoverNote } = curateResumeFromGraph({ profile, jdAnalysis });
    expect(tailoredCoverNote).toContain('I reduced incident rate 30%');
  });

  it('prefers the most JD-relevant quantified bullet over the first', () => {
    const profile = profileWith([
      { role: 'Senior Engineer', company: 'RecentCo', highlights: [
        'Rebuilt reporting pipeline processing 2M rows/day',
        'Scaled Kubernetes platform to 400 nodes across 3 regions',
      ] },
    ]);
    const jd = { ...jdAnalysis, atsKeywords: ['kubernetes'] };
    const { tailoredCoverNote } = curateResumeFromGraph({ profile, jdAnalysis: jd });
    expect(tailoredCoverNote).toContain('Kubernetes platform to 400 nodes');
  });

  it('truncated quotes never split a figure and are honestly ellipsized', () => {
    // a long bullet whose 140-char cut would land mid-number
    const long = "Responsible for platform migration covering in close partnership with platform security reliability and compliance teams 1000 services and reducing incidents 30% across every region while mentoring teams";
    const profile = profileWith([
      { role: 'Senior Engineer', company: 'RecentCo', highlights: [long] },
    ]);
    const { tailoredCoverNote } = curateResumeFromGraph({ profile, jdAnalysis });
    // the fragment must end at a word boundary with an ellipsis, never a partial token
    const m = tailoredCoverNote.match(/“([^”]+)”/);
    expect(m).toBeTruthy();
    expect(m![1].endsWith('…')).toBe(true);
    expect(m![1]).not.toMatch(/\d{1,2}…$/); // no half-figure before the ellipsis
    expect(m![1].length).toBeLessThanOrEqual(141);
  });

  it('keyword matching uses token boundaries — "go" does not match "ongoing"', () => {
    const profile = profileWith([
      { role: 'Engineer', company: 'RecentCo', highlights: [
        'Ran ongoing email campaigns reaching 50,000 subscribers monthly',
        'Built Go services handling 2M requests per second',
      ] },
    ]);
    const jd = { ...jdAnalysis, atsKeywords: ['go', 'ai'] };
    const { tailoredCoverNote } = curateResumeFromGraph({ profile, jdAnalysis: jd });
    expect(tailoredCoverNote).toContain('Go services handling 2M requests');
    expect(tailoredCoverNote).not.toContain('ongoing email campaigns');
  });

  it('ASP.NET bullets earn credit for .NET keywords', () => {
    const profile = profileWith([
      { role: 'Engineer', company: 'RecentCo', highlights: [
        'Ran reporting batch jobs processing 2M rows nightly',
        'Built ASP.NET Core APIs serving 2M users in production',
      ] },
    ]);
    const jd = { ...jdAnalysis, atsKeywords: ['.net'] };
    const { tailoredCoverNote } = curateResumeFromGraph({ profile, jdAnalysis: jd });
    expect(tailoredCoverNote).toContain('ASP.NET Core APIs serving 2M users');
  });

  it('no filler clichés in any path', () => {
    const profile = profileWith([
      { role: 'Senior Engineer', company: 'RecentCo', highlights: ['Maintained production systems'] },
    ]);
    const { tailoredCoverNote } = curateResumeFromGraph({ profile, jdAnalysis });
    expect(tailoredCoverNote).not.toContain('I am excited to apply');
    expect(tailoredCoverNote).not.toContain('production track record aligns closely');
  });
});
