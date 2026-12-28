import { describe, it, expect } from 'vitest';
import { clusterJobsByRole, validateHbsImport, preflightChecks, preflightReady, computeFunnelMetrics, classifyApplication } from './journey';
import type { AccountItem, ApplicationRecord, JobListing } from '../types';
import { EMPTY_PROFILE } from '../data/defaults';

function job(partial: Partial<JobListing>): JobListing {
  return {
    id: partial.id ?? Math.random().toString(36).slice(2),
    title: 'Engineer', company: 'Acme', location: 'Remote', remote: true, salaryLabel: '',
    source: 'Remotive', dataOrigin: 'live-api', url: '', postedAt: '', description: '',
    requiredSkills: [], matchScore: 50, matchedSkills: [], status: 'new',
    ...partial,
  } as JobListing;
}

describe('clusterJobsByRole', () => {
  it('groups jobs into predicted role clusters sorted by size', () => {
    const jobs = [
      job({ title: 'Senior Full-Stack Engineer' }),
      job({ title: 'Full Stack Developer, AI platform' }),
      job({ title: 'Frontend Engineer (React)' }),
      job({ title: 'DevOps Engineer' }),
    ];
    const clusters = clusterJobsByRole(jobs, ['typescript']);
    expect(clusters.length).toBeGreaterThanOrEqual(3);
    expect(clusters[0].jobs.length).toBeGreaterThanOrEqual(1);
    const fs = clusters.find((c) => c.title === 'Full-Stack Engineer');
    const aiFs = clusters.find((c) => c.title === 'Senior Full-Stack AI Engineer');
    expect(fs).toBeTruthy();
    expect(fs!.jobs.length).toBe(1);
    expect(aiFs).toBeTruthy();
    expect(aiFs!.jobs.length).toBe(1);
  });

  it('splits verified overlap from honest gaps without fabricating skills', () => {
    const jobs = [job({ title: 'Frontend Engineer', requiredSkills: ['react', 'kubernetes', 'typescript'], matchedSkills: ['react', 'typescript'] })];
    const [c] = clusterJobsByRole(jobs, ['react', 'typescript']);
    expect(c.verifiedOverlap).toContain('react');
    expect(c.honestGaps).toContain('kubernetes');
    expect(c.verifiedOverlap).not.toContain('kubernetes');
  });

  it('falls back to the job\'s own title for unmatched titles — never a hardcoded tech label', () => {
    const [c] = clusterJobsByRole([job({ title: 'Wizard of Things' })], []);
    expect(c.title).toBe('Wizard of Things');
  });

  it('clusters HR roles into HR domains for non-tech profiles', () => {
    const hrJobs = [
      job({ title: 'HR Business Partner' }),
      job({ title: 'Talent Acquisition Specialist' }),
      job({ title: 'HR Operations Manager' }),
    ];
    const clusters = clusterJobsByRole(hrJobs, ['hr operations']);
    const titles = clusters.map((c) => c.title);
    expect(titles).toContain('HR Business Partner');
    expect(titles).toContain('Talent Acquisition Specialist');
    expect(titles).toContain('HR Generalist / HR Operations');
    expect(titles.some((t) => t.includes('Software Engineer'))).toBe(false);
  });
});

describe('validateHbsImport', () => {
  it('rejects empty input', () => {
    expect(validateHbsImport('').valid).toBe(false);
    expect(validateHbsImport('   ').valid).toBe(false);
  });

  it('rejects garbage text', () => {
    expect(validateHbsImport('hello world this is not jobs').valid).toBe(false);
  });

  it('parses JSON arrays with title fields', () => {
    const r = validateHbsImport(JSON.stringify([{ title: 'Senior Dev', company: 'Acme', location: 'Remote' }]));
    expect(r.valid).toBe(true);
    expect(r.jobs[0].title).toBe('Senior Dev');
  });

  it('rejects invalid JSON arrays', () => {
    expect(validateHbsImport('[{broken').valid).toBe(false);
  });

  it('parses bullet-list "Title — Company (Location)" format', () => {
    const r = validateHbsImport('- Senior Frontend Engineer — Brightline (Remote)\n- Cloud Architect — Nimbus (Berlin)');
    expect(r.valid).toBe(true);
    expect(r.jobs).toHaveLength(2);
    expect(r.jobs[1].company).toBe('Nimbus');
  });

  it('parses pipe-separated format', () => {
    const r = validateHbsImport('Staff Engineer | Acme Corp | New York');
    expect(r.valid).toBe(true);
    expect(r.jobs[0].location).toBe('New York');
  });
});

describe('preflightChecks', () => {
  const connectedGoogle: AccountItem = { id: 'a1', provider: 'google', label: 'Gmail', email: 'x@gmail.com', url: '', status: 'connected' } as AccountItem;

  it('fails when no connected email session exists', () => {
    const checks = preflightChecks([], { ...EMPTY_PROFILE, phone: '+1 555 010 2233', location: 'NYC' });
    expect(checks.find((c) => c.key === 'email-session')?.ok).toBe(false);
    expect(preflightReady(checks)).toBe(false);
  });

  it('fails when phone lacks country code', () => {
    const checks = preflightChecks([connectedGoogle], { ...EMPTY_PROFILE, phone: '5550102233', location: 'NYC' });
    expect(checks.find((c) => c.key === 'phone')?.ok).toBe(false);
  });

  it('passes with connected email + valid phone + location', () => {
    const checks = preflightChecks([connectedGoogle], { ...EMPTY_PROFILE, phone: '+91 98220 11223', location: 'Pune, IN' });
    expect(preflightReady(checks)).toBe(true);
  });

  it('disconnected email account does not count', () => {
    const checks = preflightChecks([{ ...connectedGoogle, status: 'needs_auth' as const }], { ...EMPTY_PROFILE, phone: '+1 555 010 2233', location: 'NYC' });
    expect(checks.find((c) => c.key === 'email-session')?.ok).toBe(false);
  });
});

describe('computeFunnelMetrics', () => {
  const app = (partial: Partial<ApplicationRecord>): ApplicationRecord => ({
    id: 'x', jobId: 'j', jobTitle: 'Dev', company: 'A', source: 'Remotive', applyUrl: '', matchScore: 80,
    accountId: 'a', accountLabel: 'Gmail', mode: 'auto', status: 'submitted', appliedAt: new Date().toISOString(),
    confirmationCode: 'C1', tailoredCoverNote: '', ...partial,
  });

  it('computes ratios and status breakdown', () => {
    const apps = [app({ id: '1' }), app({ id: '2' }), app({ id: '3', status: 'failed' })];
    const m = computeFunnelMetrics(100, 20, apps, {}, 70, 86);
    expect(m.scanToMatchRatio).toBe(20);
    expect(m.matchToApplyRatio).toBe(10);
    expect(m.byStatus.applied).toBe(2);
    expect(m.byStatus.failed).toBe(1);
    expect(m.avgAtsLift).toBe(16);
    expect(m.dailyVelocity).toBe(3);
  });

  it('honors kanban stage overrides for interviewing', () => {
    const apps = [app({ id: '1' })];
    const m = computeFunnelMetrics(10, 5, apps, { '1': 'interviewing' });
    expect(m.byStatus.interviewing).toBe(1);
    expect(m.interviewRatio).toBe(100);
  });

  it('handles zero-scan edge case without NaN', () => {
    const m = computeFunnelMetrics(0, 0, []);
    expect(m.scanToMatchRatio).toBe(0);
    expect(m.matchToApplyRatio).toBe(0);
  });

  it('classifyApplication prefers failed status, then overrides', () => {
    expect(classifyApplication(app({ status: 'failed' }), {})).toBe('failed');
    expect(classifyApplication(app({ status: 'queued' }), {})).toBe('awaiting');
    expect(classifyApplication(app({}), { x: 'interviewing' })).toBe('interviewing');
  });
});

describe('cluster quality', () => {
  it('backend jobs mentioning growth opportunities do not cluster as marketing', () => {
    const jobs = [
      { id: '1', title: 'Backend Engineer', description: 'Join us for huge growth opportunities and career growth', matchScore: 70, requiredSkills: ['go'] },
      { id: '2', title: 'Marketing Manager', description: 'seo and brand', matchScore: 20, requiredSkills: ['seo'] },
    ] as never[];
    const clusters = clusterJobsByRole(jobs, ['go']);
    const backend = clusters.find((c) => c.jobs.some((j) => j.id === '1'));
    expect(backend?.title).not.toBe('Marketing / Growth');
  });

  it('high-fit small clusters rank above large low-fit noise buckets', () => {
    const noise = Array.from({ length: 8 }, (_, i) => ({ id: `n${i}`, title: 'Marketing Role', matchScore: 18, requiredSkills: [] }));
    const fit = [{ id: 'f1', title: 'Senior Backend Engineer', matchScore: 72, requiredSkills: ['go'] }];
    const clusters = clusterJobsByRole([...noise, ...fit] as never[], ['go']);
    expect(clusters[0].jobs[0].id).toBe('f1');
  });
});

describe('cluster quality — review round 2', () => {
  it('software engineer growth titles cluster as engineering, not marketing', () => {
    const jobs = [{ id: 'g1', title: 'Software Engineer, Growth', description: 'backend systems for the growth team', matchScore: 65, requiredSkills: ['go'] }] as never[];
    const clusters = clusterJobsByRole(jobs, ['go']);
    expect(clusters.find((c) => c.jobs[0]?.id === 'g1')?.title).not.toBe('Marketing / Growth');
  });

  it('specialties appearing deep in the description still inform clustering', () => {
    const pad = 'x'.repeat(250);
    const jobs = [{ id: 'd1', title: 'Software Engineer', description: `${pad} this is a backend infrastructure role`, matchScore: 60, requiredSkills: [] }] as never[];
    const clusters = clusterJobsByRole(jobs, []);
    expect(clusters.find((c) => c.jobs[0]?.id === 'd1')?.title).toBe('Backend Engineer');
  });
});

describe('cluster quality — review round 3', () => {
  it('engineering specialties survive the engineering-title guard', () => {
    const jobs = [{ id: 'm1', title: 'Mobile Software Engineer', description: '', matchScore: 70, requiredSkills: [] }] as never[];
    expect(clusterJobsByRole(jobs, []).find((c) => c.jobs[0]?.id === 'm1')?.title).toBe('Mobile Engineer');
  });
  it('curriculum developers are not engineers', () => {
    const jobs = [{ id: 'c1', title: 'Learning and Development Curriculum Developer', description: 'designs training programs', matchScore: 50, requiredSkills: [] }] as never[];
    expect(clusterJobsByRole(jobs, []).find((c) => c.jobs[0]?.id === 'c1')?.title).toBe('Learning & Development Specialist');
  });
});

describe('cluster quality — review round 4', () => {
  it('web developers resist marketing clusters', () => {
    const jobs = [{ id: 'w1', title: 'Web Developer, Marketing', description: 'builds web experiences', matchScore: 60, requiredSkills: [] }] as never[];
    expect(clusterJobsByRole(jobs, []).find((c) => c.jobs[0]?.id === 'w1')?.title).not.toBe('Marketing / Growth');
  });
  it('business development is not engineering even for software titles', () => {
    const jobs = [{ id: 'b1', title: 'Software Engineer - Business Development', description: '', matchScore: 60, requiredSkills: [] }] as never[];
    const cluster = clusterJobsByRole(jobs, []).find((c) => c.jobs[0]?.id === 'b1')?.title;
    expect(cluster).not.toBe('Sales / Business Development');
  });
});

describe('cluster quality — review round 5', () => {
  it('recruiting jobs about engineers are not engineering jobs', () => {
    const jobs = [{ id: 'r1', title: 'Technical Recruiter - Web Developer Hiring', description: '', matchScore: 55, requiredSkills: [] }] as never[];
    expect(clusterJobsByRole(jobs, []).find((c) => c.jobs[0]?.id === 'r1')?.title).toBe('Talent Acquisition Specialist');
  });
  it('selling to engineers is not engineering', () => {
    const jobs = [{ id: 's1', title: 'Business Development Manager - Software Engineering Services', description: '', matchScore: 55, requiredSkills: [] }] as never[];
    expect(clusterJobsByRole(jobs, []).find((c) => c.jobs[0]?.id === 's1')?.title).not.toBe('Software Engineer');
  });
});

describe('cluster quality — review round 6', () => {
  it('engineers embedded in marketing departments are engineers', () => {
    const jobs = [{ id: 'e1', title: 'Marketing Software Engineer', description: '', matchScore: 65, requiredSkills: [] }] as never[];
    expect(clusterJobsByRole(jobs, []).find((c) => c.jobs[0]?.id === 'e1')?.title).toBe('Software Engineer');
  });
});

describe('cluster quality — review round 7', () => {
  it('recruiting for engineers is object-position, not the role', () => {
    const jobs = [{ id: 'o1', title: 'Technical Recruiter for Software Engineers', description: '', matchScore: 55, requiredSkills: [] }] as never[];
    expect(clusterJobsByRole(jobs, []).find((c) => c.jobs[0]?.id === 'o1')?.title).toBe('Talent Acquisition Specialist');
  });
  it('selling to developers is object-position', () => {
    const jobs = [{ id: 'o2', title: 'Sales Manager for Software Developers', description: '', matchScore: 55, requiredSkills: [] }] as never[];
    expect(clusterJobsByRole(jobs, []).find((c) => c.jobs[0]?.id === 'o2')?.title).not.toBe('Software Engineer');
  });
});

describe('cluster quality — review round 8', () => {
  it('engineers building for developer audiences are engineers', () => {
    const jobs = [{ id: 'a1', title: 'Marketing Software Engineer for Game Developers', description: '', matchScore: 65, requiredSkills: [] }] as never[];
    expect(clusterJobsByRole(jobs, []).find((c) => c.jobs[0]?.id === 'a1')?.title).toBe('Software Engineer');
  });
});

describe('cluster quality — review round 9', () => {
  it('sales engineer is a compound sales role', () => {
    const jobs = [{ id: 'se1', title: 'Sales Engineer for Software Developers', description: '', matchScore: 55, requiredSkills: [] }] as never[];
    expect(clusterJobsByRole(jobs, []).find((c) => c.jobs[0]?.id === 'se1')?.title).not.toBe('Software Engineer');
  });
  it('parenthesized audiences do not become the head noun', () => {
    const jobs = [{ id: 'p1', title: 'Technical Recruiter (for Software Engineers – Remote)', description: '', matchScore: 55, requiredSkills: [] }] as never[];
    expect(clusterJobsByRole(jobs, []).find((c) => c.jobs[0]?.id === 'p1')?.title).toBe('Talent Acquisition Specialist');
  });
});

describe('cluster quality — review round 10', () => {
  it('mid-title parentheses do not eat the role', () => {
    const jobs = [{ id: 'mt1', title: 'Marketing (MarTech) Software Engineer', description: '', matchScore: 65, requiredSkills: [] }] as never[];
    expect(clusterJobsByRole(jobs, []).find((c) => c.jobs[0]?.id === 'mt1')?.title).toBe('Software Engineer');
  });
});

describe('cluster quality — review round 11', () => {
  it('level suffixes do not hide the engineering head', () => {
    const jobs = [{ id: 'l1', title: 'Marketing Software Engineer (MarTech) II', description: '', matchScore: 65, requiredSkills: [] }] as never[];
    expect(clusterJobsByRole(jobs, []).find((c) => c.jobs[0]?.id === 'l1')?.title).toBe('Software Engineer');
  });
  it('audiences with symbols still strip', () => {
    const jobs = [{ id: 's1', title: 'Technical Recruiter (Contract) for C++ Software Engineers', description: '', matchScore: 55, requiredSkills: [] }] as never[];
    expect(clusterJobsByRole(jobs, []).find((c) => c.jobs[0]?.id === 's1')?.title).toBe('Talent Acquisition Specialist');
  });
});

describe('cluster quality — review round 12', () => {
  it('sales engineer leads stay sales', () => {
    const jobs = [{ id: 'sl1', title: 'Sales Engineer Lead – Software Engineering Services', description: '', matchScore: 55, requiredSkills: [] }] as never[];
    expect(clusterJobsByRole(jobs, []).find((c) => c.jobs[0]?.id === 'sl1')?.title).not.toBe('Software Engineer');
  });
});
