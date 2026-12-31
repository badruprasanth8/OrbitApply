import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { scanCompanyCareers } from './adapters.mjs';

const GH_JOB = {
  id: 1,
  title: 'Principal Architect, Platform',
  location: { name: 'Bengaluru, India' },
  absolute_url: 'https://job-boards.greenhouse.io/x/jobs/1',
  updated_at: '2026-12-01',
  content: '<p>Lead architecture.</p>',
};

const WD_LIST = {
  jobPostings: [
    { title: 'Principal AI Architect', locationsText: 'Bangalore', externalPath: '/job/x_JR1', bulletFields: ['JR1'] },
  ],
};

function mockFetch() {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    if (url.includes('boards-api.greenhouse.io')) {
      return new Response(JSON.stringify({ jobs: [GH_JOB] }), { status: 200 });
    }
    if (url.includes('/wday/cxs/') && init?.method === 'POST') {
      return new Response(JSON.stringify(WD_LIST), { status: 200 });
    }
    if (url.includes('/wday/cxs/')) {
      return new Response(JSON.stringify({ jobPostingInfo: { jobDescription: 'Architect the platform.' } }), { status: 200 });
    }
    return new Response('not found', { status: 404 });
  });
}

describe('scanCompanyCareers', () => {
  beforeEach(() => {
    vi.stubEnv('x', '');
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('normalizes greenhouse and workday rows with company attribution', async () => {
    mockFetch();
    const jobs = await scanCompanyCareers(['architect']);
    expect(jobs.length).toBeGreaterThan(0);
    for (const j of jobs) {
      expect(j.source).toBe('CompanyCareers');
      expect(j.company).toBeTruthy();
      expect(j.applyUrl ?? j.url ?? j.externalUrl).toBeTruthy();
    }
  });

  it('fills workday descriptions from the detail endpoint', async () => {
    mockFetch();
    const jobs = await scanCompanyCareers(['architect']);
    const wd = jobs.filter((j) => j.id.startsWith('wd-'));
    expect(wd.length).toBeGreaterThan(0);
    expect((wd[0].description ?? '').length).toBeGreaterThan(10);
  });

  it('a failing company contributes zero rows instead of failing the scan', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('network down'));
    const jobs = await scanCompanyCareers(['architect']);
    expect(jobs).toEqual([]);
  });

  it('role keywords filter greenhouse titles', async () => {
    mockFetch();
    const jobs = await scanCompanyCareers(['underwater basket weaving']);
    const gh = jobs.filter((j) => j.id.startsWith('gh-'));
    expect(gh).toEqual([]);
  });

  it('collapses sibling requisitions with identical company, title and location', async () => {
    const dupList = {
      jobPostings: [
        { title: 'Principal AI Architect', locationsText: 'Bangalore', externalPath: '/job/x_JR10043325', bulletFields: ['JR10043325'] },
        { title: 'Principal AI Architect', locationsText: 'Bangalore', externalPath: '/job/x_JR10043326', bulletFields: ['JR10043326'] },
      ],
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('boards-api.greenhouse.io')) {
        return new Response(JSON.stringify({ jobs: [] }), { status: 200 });
      }
      if (url.includes('/wday/cxs/') && init?.method === 'POST') {
        return new Response(JSON.stringify(dupList), { status: 200 });
      }
      if (url.includes('/wday/cxs/')) {
        return new Response(JSON.stringify({ jobPostingInfo: { jobDescription: 'Architect the platform.' } }), { status: 200 });
      }
      return new Response('not found', { status: 404 });
    });
    const jobs = await scanCompanyCareers(['architect']);
    // per-company dedupe: each tenant's sibling pair collapses to one row;
    // different companies legitimately keep their own posting of the same title
    expect(jobs.filter((j) => j.title === 'Principal AI Architect' && j.company === 'Genpact')).toHaveLength(1);
    expect(jobs.filter((j) => j.title === 'Principal AI Architect' && j.company === 'Mavenir')).toHaveLength(1);
  });
});
