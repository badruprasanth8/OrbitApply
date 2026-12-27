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

  it('no filler clichés in any path', () => {
    const profile = profileWith([
      { role: 'Senior Engineer', company: 'RecentCo', highlights: ['Maintained production systems'] },
    ]);
    const { tailoredCoverNote } = curateResumeFromGraph({ profile, jdAnalysis });
    expect(tailoredCoverNote).not.toContain('I am excited to apply');
    expect(tailoredCoverNote).not.toContain('production track record aligns closely');
  });
});
