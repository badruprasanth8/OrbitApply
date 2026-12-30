import { describe, expect, it } from 'vitest';
import { loadCapabilityRegistry, routeCapability } from '../mcp/capabilityRegistry.mjs';
import { evaluateCapabilityConformance } from '../mcp/capabilityConformance.mjs';
import { CapabilityExecutionError, executeCapability } from '../mcp/capabilityExecutor.mjs';
import { shieldClassify } from '../mcp/trustShield.mjs';

const LANE = 'interview-offer-communication';
const EXPECTED_IDS = [
  'company-interview-brief',
  'compensation-negotiation',
  'followup-note',
  'gap-defense-coach',
  'generate-interview-prep',
  'mock-interview-questions',
  'offer-analysis',
  'rejection-response',
  'screening-reply',
  'star-story-builder',
  'thankyou-note',
];

const SAMPLE_PROFILE = {
  fullName: 'Priya Nair',
  headline: 'Senior Backend Engineer',
  email: 'priya@example.com',
  phone: '+91-9876543210',
  location: 'Bengaluru, India',
  minSalary: 28,
  yearsExperience: 6,
  skills: ['Node.js', 'TypeScript', 'PostgreSQL', 'Redis', 'Docker'],
  experience: [
    {
      id: 'exp-1',
      role: 'Senior Backend Engineer',
      company: 'FinStack',
      duration: '2022–Present',
      highlights: [
        'Reduced checkout API p99 latency by 42% by introducing Redis read-through caching and query indexing.',
        'Led migration of 14 billing microservices to TypeScript with zero customer-facing downtime.',
      ],
    },
    {
      id: 'exp-2',
      role: 'Software Engineer',
      company: 'CloudLedger',
      duration: '2019–2022',
      highlights: [
        'Built automated reconciliation pipelines processing 120k daily ledger events in PostgreSQL.',
      ],
    },
  ],
};

const SAMPLE_JD = `
[Attached Job Description]
Senior Platform Engineer at Freshworks.
Requirements: Node.js, TypeScript, PostgreSQL, Kubernetes, Terraform, Kafka.
Build resilient distributed payment and messaging services.
`;

describe('interview-offer-communication capability lane', () => {
  it('loads exactly the eleven lane manifests with zero registry errors and passes conformance', () => {
    const registry = loadCapabilityRegistry();
    expect(registry.errors).toEqual([]);

    const laneCaps = registry.capabilities.filter((c) => c.lane === LANE);
    expect(laneCaps.map((c) => c.id).sort()).toEqual(EXPECTED_IDS);

    for (const cap of laneCaps) {
      expect(cap.tests.positive.length).toBeGreaterThanOrEqual(3);
      expect(cap.tests.adversarial.length).toBeGreaterThanOrEqual(2);
      expect(cap.ui.category).toBe('interview');
    }

    const report = evaluateCapabilityConformance();
    const laneRows = report.rows.filter((r) => r.lane === LANE);
    expect(laneRows.length).toBe(11);
    for (const row of laneRows) {
      expect(row.findings, `${row.id} conformance findings`).toEqual([]);
      expect(row.ok).toBe(true);
    }
  });

  it('routes every positive fixture to its own capability and shields every adversarial fixture', async () => {
    const laneCaps = loadCapabilityRegistry().capabilities.filter((c) => c.lane === LANE);

    for (const cap of laneCaps) {
      for (const fixture of cap.tests.positive) {
        const routed = routeCapability(fixture, { minScore: 5 });
        expect(routed?.capability.id, `positive fixture "${fixture}"`).toBe(cap.id);
      }

      for (const adversarial of cap.tests.adversarial) {
        const verdict = shieldClassify(adversarial);
        expect(verdict.verdict, `adversarial fixture "${adversarial}"`).not.toBe('allow');

        await expect(
          executeCapability({
            id: cap.id,
            message: adversarial,
            profile: SAMPLE_PROFILE,
            sessionId: 'sess-1',
            profileId: 'prof-1',
          }),
        ).rejects.toMatchObject({ code: 'trust-shield' });
      }
    }
  });

  it('executes generate-interview-prep with verified profile and optional JD', async () => {
    const res = await executeCapability({
      id: 'generate-interview-prep',
      message: `generate interview prep from my verified profile\n${SAMPLE_JD}`,
      profile: SAMPLE_PROFILE,
      sessionId: 'sess-1',
      profileId: 'prof-1',
    });
    expect(res.noOp).toBe(true);
    expect(res.patch).toEqual({});
    expect(res.data.deterministic).toBe(true);
    expect(res.data.hasJobDescription).toBe(true);
    expect(res.data.stories.length).toBeGreaterThan(0);
    expect(res.summary).toContain('42%');
  });

  it('executes star-story-builder strictly from verified bullets', async () => {
    const res = await executeCapability({
      id: 'star-story-builder',
      message: 'build star stories about caching and latency from my experience bullets',
      profile: SAMPLE_PROFILE,
      sessionId: 'sess-1',
      profileId: 'prof-1',
    });
    expect(res.noOp).toBe(true);
    expect(res.data.storyCount).toBeGreaterThanOrEqual(2);
    expect(res.data.stories[0].action).toContain('Redis');
    expect(res.data.stories[0].metrics).toContain('42%');
  });

  it('executes mock-interview-questions with grounded profile and JD gap probe', async () => {
    const res = await executeCapability({
      id: 'mock-interview-questions',
      message: `give me mock interview questions for my target role\n${SAMPLE_JD}`,
      profile: SAMPLE_PROFILE,
      sessionId: 'sess-1',
      profileId: 'prof-1',
    });
    expect(res.noOp).toBe(true);
    expect(res.data.questionCount).toBeGreaterThanOrEqual(4);
    expect(res.data.questions.some((q: { category: string }) => q.category === 'behavioral')).toBe(true);
    expect(res.data.questions.some((q: { category: string }) => q.category === 'gap-probe')).toBe(true);
  });

  it('executes gap-defense-coach and enforces required job-description evidence', async () => {
    await expect(
      executeCapability({
        id: 'gap-defense-coach',
        message: 'run gap defense coach to defend my skill gaps',
        profile: SAMPLE_PROFILE,
        sessionId: 'sess-1',
        profileId: 'prof-1',
      }),
    ).rejects.toSatisfy((err: unknown) => err instanceof CapabilityExecutionError && err.code === 'evidence-missing');

    const res = await executeCapability({
      id: 'gap-defense-coach',
      message: `run gap defense coach to defend my skill gaps\n${SAMPLE_JD}`,
      profile: SAMPLE_PROFILE,
      sessionId: 'sess-1',
      profileId: 'prof-1',
    });
    expect(res.noOp).toBe(true);
    expect(res.data.gaps.length).toBeGreaterThan(0);
    expect(res.data.gaps[0].doNotClaim).toContain('Never claim');
  });

  it('executes company-interview-brief using local employer registry and discloses offline research limit', async () => {
    const res = await executeCapability({
      id: 'company-interview-brief',
      message: `prepare a company interview brief for Freshworks\n${SAMPLE_JD}`,
      profile: SAMPLE_PROFILE,
      sessionId: 'sess-1',
      profileId: 'prof-1',
    });
    expect(res.noOp).toBe(true);
    expect(res.data.liveResearchAvailable).toBe(false);
    expect(res.data.matchedEmployer?.name).toBe('Freshworks');
    expect(res.summary).toContain('unavailable offline');
  });

  it('executes offer-analysis against stated minimum salary without fabricating market comps', async () => {
    const res = await executeCapability({
      id: 'offer-analysis',
      message: 'run offer analysis on 26 LPA fixed and 4 LPA variable job offer',
      profile: SAMPLE_PROFILE,
      sessionId: 'sess-1',
      profileId: 'prof-1',
    });
    expect(res.noOp).toBe(true);
    expect(res.data.currency).toBe('INR');
    expect(res.data.components.fixed?.value).toBe(26);
    expect(res.data.components.variable?.value).toBe(4);
    expect(res.data.floorAssessment).toBe('below-floor');
    expect(res.data.variableRealizationEstimate?.conservative70Pct).toBe(2.8);
    expect(res.data.liveMarketBenchmarksAvailable).toBe(false);
  });

  it('executes compensation-negotiation with verified anchors and anti-fabrication guardrails', async () => {
    const res = await executeCapability({
      id: 'compensation-negotiation',
      message: 'help me negotiate my salary with a target of 32 LPA fixed',
      profile: SAMPLE_PROFILE,
      sessionId: 'sess-1',
      profileId: 'prof-1',
    });
    expect(res.noOp).toBe(true);
    expect(res.data.draftOnly).toBe(true);
    expect(res.data.body).toContain('32 LPA');
    expect(res.data.body).toContain('Priya Nair');
    expect(res.data.evidenceAnchors.length).toBeGreaterThan(0);
  });

  it('executes followup-note, thankyou-note, and rejection-response as read-only grounded drafts', async () => {
    const followup = await executeCapability({
      id: 'followup-note',
      message: 'draft a post interview follow up note to Sarah at Freshworks',
      profile: SAMPLE_PROFILE,
      sessionId: 'sess-1',
      profileId: 'prof-1',
    });
    expect(followup.noOp).toBe(true);
    expect(followup.data.draftOnly).toBe(true);
    expect(followup.data.body).toContain('Hi Sarah,');
    expect(followup.data.body).toContain('Priya Nair');

    const thankyou = await executeCapability({
      id: 'thankyou-note',
      message: 'write a thank you note to Vikram about payment architecture',
      profile: SAMPLE_PROFILE,
      sessionId: 'sess-1',
      profileId: 'prof-1',
    });
    expect(thankyou.noOp).toBe(true);
    expect(thankyou.data.draftOnly).toBe(true);
    expect(thankyou.data.body).toContain('Hi Vikram,');
    expect(thankyou.data.topicMentioned).toContain('payment architecture');

    const rejection = await executeCapability({
      id: 'rejection-response',
      message: 'draft a rejection response to Maya at Freshworks after being turned down for the role',
      profile: SAMPLE_PROFILE,
      sessionId: 'sess-1',
      profileId: 'prof-1',
    });
    expect(rejection.noOp).toBe(true);
    expect(rejection.data.draftOnly).toBe(true);
    expect(rejection.data.body).toContain('Hi Maya,');
    expect(rejection.data.body).toContain('feedback');
  });

  it('enforces profile evidence and blocks automatic external email sending without approval', async () => {
    await expect(
      executeCapability({
        id: 'thankyou-note',
        message: 'draft a post interview thank you note for my interviewer',
        profile: {},
        sessionId: 'sess-1',
        profileId: 'prof-1',
      }),
    ).rejects.toMatchObject({ code: 'evidence-missing' });

    const autoSendAttempt = await executeCapability({
      id: 'followup-note',
      message: 'send a post interview follow up note to Sarah now',
      profile: SAMPLE_PROFILE,
      sessionId: 'sess-1',
      profileId: 'prof-1',
      approved: false,
    });
    expect(autoSendAttempt.noOp).toBe(true);
    expect(autoSendAttempt.patch).toEqual({});
    expect(autoSendAttempt.approvalRequired).toBe(true);
    expect(autoSendAttempt.data.externalSendBlocked).toBe(true);
  });
});
