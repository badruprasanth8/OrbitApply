import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { scanCompanyCareers } from './adapters.mjs';
import { clearInventoryCache } from './inventoryCache.mjs';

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
    // the scan cache is process-global state — without a reset, rows cached
    // by one test leak into the next and 'contributes zero rows' becomes
    // order-dependent
    clearInventoryCache();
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

  it('smartrecruiters rows rank by role-word coverage and carry apply urls', async () => {
    const srList = {
      content: [
        { id: '1', name: 'Cloud Native Systems Engineer', location: { city: 'Ostrava', country: 'cz' } },
        { id: '2', name: 'Principal AI Architect / AI Practice Lead', location: { city: 'Bangalore', country: 'in' } },
        { id: '3', name: 'Principal AI Architect / AI Practice Lead', location: { city: 'Helsinki', country: 'fi' } },
      ],
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('boards-api.greenhouse.io')) return new Response(JSON.stringify({ jobs: [] }), { status: 200 });
      if (url.includes('smartrecruiters') && /postings\/\d/.test(url)) {
        return new Response(JSON.stringify({ jobAd: { sections: { jobDescription: { text: 'Lead AI architecture.' } } } }), { status: 200 });
      }
      if (url.includes('smartrecruiters')) return new Response(JSON.stringify(srList), { status: 200 });
      if (url.includes('/wday/cxs/')) return new Response(JSON.stringify({ jobPostings: [] }), { status: 200 });
      return new Response('not found', { status: 404 });
    });
    const jobs = await scanCompanyCareers(['principal architect', 'ai architect']);
    const sr = jobs.filter((j) => String(j.id).startsWith('sr-'));
    // best-coverage row first; same-title requisition collapsed to one row
    expect(sr.length).toBeGreaterThan(0);
    expect(sr[0].title).toContain('Principal AI Architect');
    // the watchlist now holds multiple smartrecruiters employers — the same
    // mock inventory legitimately appears once per company; what must collapse
    // is the same-title sibling pair WITHIN one company.
    expect(sr.filter((j) => j.title.includes('Principal AI Architect') && j.company === 'Tieto')).toHaveLength(1);
    expect(sr[0].url).toMatch(/^https:\/\/jobs\.smartrecruiters\.com\//);
  });
});
