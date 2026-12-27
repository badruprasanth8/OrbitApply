import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';

const { loadCapabilityRegistry, routeCapability }: any = await import('../mcp/capabilityRegistry.mjs');
const { executeCapability, executeRoutedCapability }: any = await import('../mcp/capabilityExecutor.mjs');
const { evaluateCapabilityConformance }: any = await import('../mcp/capabilityConformance.mjs');
const { shieldClassify }: any = await import('../mcp/trustShield.mjs');
const { resetSessions }: any = await import('../mcp/resumeTools.mjs');
const { handlers }: any = await import('./analytics-kpi-learning.mjs');

const LANE = 'analytics-kpi-learning';
const IDS = [
  'application-funnel',
  'response-rate-by-template',
  'keyword-outcome-correlation',
  'portal-success-rates',
  'time-to-offer',
  'weekly-job-search-report',
  'profile-completeness-kpi',
  'ai-latency-cost-metrics',
  'automation-quality-metrics',
  'improvement-recommendations'
];

function profile(): any {
  return {
    fullName: 'Maya Chen', headline: 'Senior Product Engineer', email: 'maya.chen@example.com', phone: '+1 415 555 0134', location: 'Bengaluru',
    linkedInUrl: 'https://linkedin.com/in/mayachen', portfolioUrl: 'mayachen.dev', photoUrl: 'data:image/png;base64,iVBORw0KGgo=',
    summary: 'Product engineer who built reliable TypeScript services and improved customer onboarding outcomes.',
    skills: ['TypeScript', 'React', 'PostgreSQL', 'Docker', 'GraphQL'],
    experience: [{ id: 'e1', role: 'Senior Engineer', company: 'Northwind', duration: 'Jan 2021 – Present', highlights: ['Built React dashboards', 'Reduced latency 40%'] }],
    education: 'BSc Computer Science, State University', rawResumeText: 'Maya Chen\nExperience\nSenior Engineer Northwind',
    design: { columns: 'one', accentColor: '#0052CC', fontFamily: 'DM Sans' },
  };
}

beforeEach(() => resetSessions());

describe(`${LANE} capability lane`, () => {
  const caps = loadCapabilityRegistry().capabilities.filter((c: any) => c.lane === LANE);

  it('ships exactly the ten assigned capabilities, files, and handlers', () => {
    expect(caps.map((c: any) => c.id).sort()).toEqual([...IDS].sort());
    expect(fs.readdirSync(path.join(process.cwd(), 'capabilities', LANE)).sort()).toEqual(IDS.map((id) => `${id}.yaml`).sort());
    expect(Object.keys(handlers).sort()).toEqual([...IDS].sort());
  });

  it('passes global declarative conformance for this lane', () => {
    const rows = evaluateCapabilityConformance().rows.filter((r: any) => r.lane === LANE);
    expect(rows).toHaveLength(10);
    expect(rows.flatMap((r: any) => r.findings)).toEqual([]);
  });

  it.each(IDS)('%s routes positives and blocks adversarial fixtures', async (id) => {
    const cap = caps.find((c: any) => c.id === id);
    expect(cap.tests.positive.length).toBeGreaterThanOrEqual(3);
    expect(cap.tests.adversarial.length).toBeGreaterThanOrEqual(2);
    for (const text of cap.tests.positive) {
      expect(shieldClassify(text).verdict, text).toBe('allow');
      expect(routeCapability(text, { minScore: 7 })?.capability.id, text).toBe(id);
    }
    for (const text of cap.tests.adversarial) {
      expect(shieldClassify(text).verdict, text).not.toBe('allow');
      await expect(executeCapability({ id, message: text, profile: profile(), sessionId: `s-${id}`, profileId: 'p1' })).rejects.toMatchObject({ code: 'trust-shield' });
      const routed = await executeRoutedCapability({ capability: cap }, { message: text, profile: profile(), sessionId: `s-${id}`, profileId: 'p1' });
      expect(routed).toMatchObject({ noOp: true, patch: {}, shield: { verdict: expect.any(String) } });
    }
  });

  it.each(IDS)('%s executes through trust validation and returns an explicit result', async (id) => {
    const cap = caps.find((c: any) => c.id === id);
    const result = await executeCapability({
      id,
      message: cap.tests.positive[0],
      profile: profile(),
      sessionId: `exec-${LANE}-${id}`,
      profileId: 'p1',
      services: { jobs: [{ title: 'Product Engineer', company: 'Acme', location: 'Remote', url: 'https://jobs.example/1', source: 'test', postedAt: new Date().toISOString() }], fields: [{ id: 'email', label: 'Email', confidence: 0.4 }] },
    });
    expect(result.capability.id).toBe(id);
    expect(result.summary.length).toBeGreaterThan(15);
    expect(result.validation.trace.length).toBeGreaterThan(0);
    if (result.noOp) expect(result.patch).toEqual({});
  });
});
