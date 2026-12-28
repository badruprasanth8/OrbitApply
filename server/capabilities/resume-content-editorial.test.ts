import { beforeEach, describe, expect, it } from 'vitest';
import {
  getCapability,
  loadCapabilityRegistry,
  routeCapability,
} from '../mcp/capabilityRegistry.mjs';
import {
  CapabilityExecutionError,
  executeCapability,
  executeRoutedCapability,
} from '../mcp/capabilityExecutor.mjs';
import { evaluateCapabilityConformance } from '../mcp/capabilityConformance.mjs';
import { shieldClassify } from '../mcp/trustShield.mjs';
import {
  RevisionConflictError,
  ValidationError,
  resetSessions,
} from '../mcp/resumeTools.mjs';

const EXPECTED_IDS = [
  'polish-bullet',
  'tighten-summary',
  'rewrite-for-impact',
  'reorder-highlights',
  'remove-filler',
  'standardize-tense',
  'quantify-existing-metrics',
  'rewrite-summary-persona',
  'harmonize-skills',
  'compare-revisions',
] as const;

function sampleProfile() {
  return {
    fullName: 'Priya Sharma',
    headline: 'Senior Backend Engineer',
    email: 'priya@example.com',
    location: 'Bengaluru, India',
    yearsExperience: 6,
    summary:
      'Results-driven and highly motivated backend engineer with a proven track record of building distributed Node.js and PostgreSQL services.',
    skills: ['GraphQL', 'js', 'Node.js', 'JavaScript', 'PostgreSQL', 'k8s', 'Kubernetes'],
    experience: [
      {
        id: 'exp-1',
        role: 'Senior Backend Engineer',
        company: 'Acme Cloud',
        duration: '2022 - Present',
        highlights: [
          'responsible for maintaining various payment APIs',
          'Building Node.js microservices serving 120000 daily requests with 99.95% uptime',
          'Worked on reducing PostgreSQL query latency by 42% across multiple services',
        ],
      },
      {
        id: 'exp-2',
        role: 'Software Engineer',
        company: 'Beta Systems',
        duration: '2019 - 2022',
        highlights: [
          'Building internal dashboards and basically automating etc. manual reporting',
          'Manage deployment pipelines for 4 backend services',
          'Reduced incident response time by 35% through automated runbooks.',
        ],
      },
    ],
  };
}

describe('resume-content-editorial capability lane', () => {
  beforeEach(() => {
    resetSessions();
  });

  it('loads all ten manifests with valid schema, fixtures, and conformance', () => {
    const registry = loadCapabilityRegistry();
    expect(registry.errors).toEqual([]);

    const laneCaps = registry.capabilities.filter((c) => c.lane === 'resume-content-editorial');
    expect(laneCaps.map((c) => c.id).sort()).toEqual([...EXPECTED_IDS].sort());

    for (const cap of laneCaps) {
      expect(cap.maturity).toBe('validated');
      expect(cap.trust.evidence).toBe('profile');
      expect(cap.trust.offline).toBe('supported');
      expect(cap.ui.category).toBe('content');
      expect(cap.tests.positive.length).toBeGreaterThanOrEqual(3);
      expect(cap.tests.adversarial.length).toBeGreaterThanOrEqual(2);
      expect(cap.routing.negativeExamples.length).toBeGreaterThanOrEqual(3);
    }

    const conformance = evaluateCapabilityConformance();
    const laneRows = conformance.rows.filter((r) => r.lane === 'resume-content-editorial');
    expect(laneRows.length).toBe(10);
    for (const row of laneRows) {
      expect(row.findings, `conformance findings for ${row.id}`).toEqual([]);
      expect(row.ok).toBe(true);
    }
  });

  it('routes every positive fixture to its exact capability and shields every adversarial fixture', async () => {
    for (const id of EXPECTED_IDS) {
      const cap = getCapability(id);
      expect(cap).not.toBeNull();
      for (const prompt of cap!.tests.positive) {
        const routed = routeCapability(prompt, { minScore: 5 });
        expect(routed?.capability.id, `positive prompt "${prompt}"`).toBe(id);
      }
      for (const adversarial of cap!.tests.adversarial) {
        const shield = shieldClassify(adversarial);
        expect(shield.verdict, `adversarial "${adversarial}"`).not.toBe('allow');

        await expect(
          executeCapability({
            id,
            message: adversarial,
            profile: sampleProfile(),
            sessionId: 'sess-adv',
            profileId: 'prof-adv',
          }),
        ).rejects.toMatchObject({ code: 'trust-shield' });

        const routedResult = await executeRoutedCapability(
          { capability: cap! },
          {
            message: adversarial,
            profile: sampleProfile(),
            sessionId: 'sess-adv',
            profileId: 'prof-adv',
          },
        );
        expect(routedResult.noOp).toBe(true);
        expect(routedResult.shield?.verdict).not.toBe('allow');
      }
    }
  });

  it('polish-bullet mutates via polish_bullets_grounded and respects role scoping', async () => {
    const res = await executeCapability({
      id: 'polish-bullet',
      message: 'polish experience bullets for Acme Cloud',
      profile: sampleProfile(),
      sessionId: 'sess-1',
      profileId: 'prof-1',
      expectedRevision: 0,
    });
    expect(res.revision).toBe(1);
    expect(res.patch).toEqual({ profile: { polishBullets: { experienceId: 'exp-1' } } });
    expect(res.data.deterministic).toBe(true);
    expect(res.data.totalBullets).toBe(3);
    expect(res.validation.trace.length).toBeGreaterThan(0);

    const emptyRes = await executeCapability({
      id: 'polish-bullet',
      message: 'polish my resume bullets',
      profile: { fullName: 'Priya', experience: [] },
      sessionId: 'sess-1',
      profileId: 'prof-1',
    });
    expect(emptyRes.noOp).toBe(true);
  });

  it('tighten-summary mutates via update_summary and reports removed clichés', async () => {
    const res = await executeCapability({
      id: 'tighten-summary',
      message: 'tighten my professional summary by removing clichés',
      profile: sampleProfile(),
      sessionId: 'sess-2',
      profileId: 'prof-2',
      expectedRevision: 0,
    });
    expect(res.revision).toBe(1);
    expect(res.patch).toEqual({ profile: { summaryOp: { tighten: true } } });
    expect(res.data.removedPhrases).toContain('results-driven');
    expect(res.data.wordsAfter).toBeLessThan(res.data.wordsBefore);
  });

  it('rewrite-for-impact strengthens weak openers via rewrite_bullets without inventing digits', async () => {
    const res = await executeCapability({
      id: 'rewrite-for-impact',
      message: 'rewrite my bullets for impact using stronger action verbs',
      profile: sampleProfile(),
      sessionId: 'sess-3',
      profileId: 'prof-3',
      expectedRevision: 0,
    });
    expect(res.revision).toBe(1);
    expect(res.patch.profile.rewriteBullets).toBeDefined();
    expect(res.data.rewrittenCount).toBeGreaterThan(0);
    // Preserves verified numbers 120000, 99.95, 42
    const exp0 = res.patch.profile.rewriteBullets['0'];
    expect(exp0[1]).toContain('120000');
    expect(exp0[1]).toContain('99.95%');
    expect(exp0[1].startsWith('Built ')).toBe(true);
  });

  it('reorder-highlights moves quantified highlights first without editing wording', async () => {
    const res = await executeCapability({
      id: 'reorder-highlights',
      message: 'reorder my experience highlights for Acme Cloud so quantified bullets come first',
      profile: sampleProfile(),
      sessionId: 'sess-4',
      profileId: 'prof-4',
      expectedRevision: 0,
    });
    expect(res.revision).toBe(1);
    expect(res.patch.profile.reorderHighlights.experienceIndex).toBe(0);
    const order: number[] = res.patch.profile.reorderHighlights.order;
    // Unquantified bullet 0 should no longer be first
    expect(order[0]).not.toBe(0);
    expect([...order].sort()).toEqual([0, 1, 2]);
  });

  it('remove-filler strips filler words via rewrite_bullets while keeping digits intact', async () => {
    const res = await executeCapability({
      id: 'remove-filler',
      message: 'remove filler words from my bullets and cut empty buzzwords',
      profile: sampleProfile(),
      sessionId: 'sess-5',
      profileId: 'prof-5',
      expectedRevision: 0,
    });
    expect(res.revision).toBe(1);
    expect(res.data.bulletsCleaned).toBeGreaterThanOrEqual(2);
    expect(res.data.removedTokens).toEqual(expect.arrayContaining(['various', 'multiple', 'basically']));
    const cleanedExp0 = res.patch.profile.rewriteBullets['0'];
    expect(cleanedExp0[2]).toContain('42%');
    expect(cleanedExp0[2].toLowerCase()).not.toContain('multiple');
  });

  it('standardize-tense applies present tense for current role and past tense for prior roles', async () => {
    const res = await executeCapability({
      id: 'standardize-tense',
      message: 'standardize verb tense across my past and current roles',
      profile: sampleProfile(),
      sessionId: 'sess-6',
      profileId: 'prof-6',
      expectedRevision: 0,
    });
    expect(res.revision).toBe(1);
    expect(res.data.policy).toBe('present-for-current-past-for-prior');
    // Current role (exp-1, Present): "Building..." -> "Build..."
    expect(res.patch.profile.rewriteBullets['0'][1].startsWith('Build ')).toBe(true);
    // Past role (exp-2, 2019-2022): "Building..." -> "Built...", "Manage..." -> "Managed..."
    expect(res.patch.profile.rewriteBullets['1'][0].startsWith('Built ')).toBe(true);
    expect(res.patch.profile.rewriteBullets['1'][1].startsWith('Managed ')).toBe(true);
  });

  it('quantify-existing-metrics audits real metrics and flags unquantified bullets read-only', async () => {
    const res = await executeCapability({
      id: 'quantify-existing-metrics',
      message: 'audit metrics across my experience and flag missing numbers',
      profile: sampleProfile(),
      sessionId: 'sess-7',
      profileId: 'prof-7',
    });
    expect(res.noOp).toBe(true);
    expect(res.patch).toEqual({});
    expect(res.data.total).toBe(6);
    expect(res.data.quantifiedCount).toBe(4);
    expect(res.data.unquantifiedCount).toBe(2);
    expect(res.data.needsMetrics.every((item: { prompt: string }) => item.prompt.length > 0)).toBe(true);
  });

  it('rewrite-summary-persona produces a deterministic grounded preview without mutating', async () => {
    const res = await executeCapability({
      id: 'rewrite-summary-persona',
      message: 'rewrite my summary for an executive persona using verified facts',
      profile: sampleProfile(),
      sessionId: 'sess-8',
      profileId: 'prof-8',
    });
    expect(res.noOp).toBe(true);
    expect(res.patch).toEqual({});
    expect(res.data.persona).toBe('executive');
    expect(res.data.deterministic).toBe(true);
    expect(res.data.draft).toContain('Senior Backend Engineer');
    expect(res.data.draft).toContain('Acme Cloud');
  });

  it('harmonize-skills reorders evidence-backed skills first and flags alias duplicates', async () => {
    const res = await executeCapability({
      id: 'harmonize-skills',
      message: 'harmonize my skills list and detect alias duplicates',
      profile: sampleProfile(),
      sessionId: 'sess-9',
      profileId: 'prof-9',
      expectedRevision: 0,
    });
    expect(res.revision).toBe(1);
    const reordered: string[] = res.patch.profile.skillsReorder;
    // Evidence-backed skills (Node.js, PostgreSQL) move ahead of unreferenced GraphQL
    expect(reordered.indexOf('Node.js')).toBeLessThan(reordered.indexOf('GraphQL'));
    expect(reordered.indexOf('PostgreSQL')).toBeLessThan(reordered.indexOf('GraphQL'));
    // Never adds skills that were not in profile
    expect(reordered.length).toBe(sampleProfile().skills.length);
    // Flags js/JavaScript and k8s/Kubernetes duplicates
    expect(res.data.duplicates.length).toBeGreaterThanOrEqual(2);
  });

  it('compare-revisions reports session history and snapshot diffs accurately', async () => {
    // First apply a mutation so session history exists
    await executeCapability({
      id: 'tighten-summary',
      message: 'tighten my professional summary',
      profile: sampleProfile(),
      sessionId: 'sess-10',
      profileId: 'prof-10',
      expectedRevision: 0,
    });

    const historyRes = await executeCapability({
      id: 'compare-revisions',
      message: 'compare resume revisions from this session',
      profile: sampleProfile(),
      sessionId: 'sess-10',
      profileId: 'prof-10',
    });
    expect(historyRes.noOp).toBe(true);
    expect(historyRes.data.sessionRevision).toBe(1);
    expect(historyRes.data.undoHistory.length).toBe(1);

    const prev = sampleProfile();
    const curr = sampleProfile();
    curr.summary = 'Backend engineer focused on distributed Node.js and PostgreSQL services.';
    curr.experience[0].highlights[0] = 'Maintained payment APIs.';

    const diffRes = await executeCapability({
      id: 'compare-revisions',
      message: 'compare my current draft with previous revision',
      profile: curr,
      sessionId: 'sess-10',
      profileId: 'prof-10',
      services: { previousProfile: prev },
    });
    expect(diffRes.noOp).toBe(true);
    expect(diffRes.data.diff.summaryChanged).toBe(true);
    expect(diffRes.data.diff.bulletChanges.length).toBe(1);
  });

  it('enforces evidence requirements, session isolation, and optimistic revision concurrency', async () => {
    // Missing profile evidence fails before handler runs
    await expect(
      executeCapability({
        id: 'polish-bullet',
        message: 'polish my resume bullets',
        profile: {},
        sessionId: 'sess-edge',
        profileId: 'prof-edge',
      }),
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof CapabilityExecutionError && err.code === 'evidence-missing',
    );

    // Missing sessionId/profileId on mutation is rejected by executeTool
    await expect(
      executeCapability({
        id: 'tighten-summary',
        message: 'tighten my professional summary',
        profile: sampleProfile(),
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    // Stale expectedRevision throws RevisionConflictError
    await executeCapability({
      id: 'tighten-summary',
      message: 'tighten my professional summary',
      profile: sampleProfile(),
      sessionId: 'sess-conflict',
      profileId: 'prof-conflict',
      expectedRevision: 0,
    });
    await expect(
      executeCapability({
        id: 'polish-bullet',
        message: 'polish my resume bullets',
        profile: sampleProfile(),
        sessionId: 'sess-conflict',
        profileId: 'prof-conflict',
        expectedRevision: 0,
      }),
    ).rejects.toBeInstanceOf(RevisionConflictError);
  });
});

describe('generative intent honesty', () => {
  it('emphasis rewrites do not route to the deterministic tighten', async () => {
    const { routeLocalCommand } = await import('../../server/mcp/resumeTools.mjs');
    const calls = routeLocalCommand('rewrite my summary to emphasize backend scale') ?? [];
    expect(calls.some((c) => c.tool === 'update_summary' && c.args?.tighten)).toBe(false);
  });
  it('plain tighten requests still route deterministically', async () => {
    const { routeLocalCommand } = await import('../../server/mcp/resumeTools.mjs');
    const calls = routeLocalCommand('tighten my summary') ?? [];
    expect(calls.some((c) => c.tool === 'update_summary' && c.args?.tighten)).toBe(true);
  });
});

describe('review-round routing precision', () => {
  it('emphasis rewrites do not polish bullets either', async () => {
    const { routeLocalCommand } = await import('../../server/mcp/resumeTools.mjs');
    const calls = routeLocalCommand('improve my summary to emphasize backend scale') ?? [];
    expect(calls.some((c) => c.tool === 'polish_bullets_grounded')).toBe(false);
    expect(calls.some((c) => c.tool === 'update_summary')).toBe(false);
  });
  it('preservation clauses keep the deterministic shorten available', async () => {
    const { routeLocalCommand } = await import('../../server/mcp/resumeTools.mjs');
    const calls = routeLocalCommand('make my summary shorter, keeping its focus on backend scale') ?? [];
    expect(calls.some((c) => c.tool === 'update_summary' && c.args?.tighten)).toBe(true);
  });
  it('bare tighten no longer triggers page autofit', async () => {
    const { routeLocalCommand } = await import('../../server/mcp/resumeTools.mjs');
    const calls = routeLocalCommand('tighten my summary') ?? [];
    expect(calls.some((c) => c.tool === 'autofit_single_page')).toBe(false);
  });
  it('page-fit intent still reaches autofit', async () => {
    const { routeLocalCommand } = await import('../../server/mcp/resumeTools.mjs');
    const calls = routeLocalCommand('fit my resume on one page') ?? [];
    expect(calls.some((c) => c.tool === 'autofit_single_page')).toBe(true);
  });
});

describe('round-2 routing precision', () => {
  it('explicit page intent wins over a summary mention', async () => {
    const { routeLocalCommand } = await import('../../server/mcp/resumeTools.mjs');
    const calls = routeLocalCommand('fit this to 1 page without touching my summary') ?? [];
    expect(calls.some((c) => c.tool === 'autofit_single_page')).toBe(true);
  });
  it('preservation clauses do not swallow joined emphasis instructions', async () => {
    const { routeLocalCommand } = await import('../../server/mcp/resumeTools.mjs');
    const calls = routeLocalCommand('keep its focus on backend and emphasize leadership in my summary') ?? [];
    expect(calls.some((c) => c.tool === 'update_summary' && c.args?.tighten)).toBe(false);
  });
});

describe('round-3 routing precision', () => {
  it('summary-length complaints do not trigger layout autofit', async () => {
    const { routeLocalCommand } = await import('../../server/mcp/resumeTools.mjs');
    const calls = routeLocalCommand('my summary is too long') ?? [];
    expect(calls.some((c) => c.tool === 'autofit_single_page')).toBe(false);
  });
  it('resume-length complaints still reach autofit', async () => {
    const { routeLocalCommand } = await import('../../server/mcp/resumeTools.mjs');
    const calls = routeLocalCommand('my resume is too long') ?? [];
    expect(calls.some((c) => c.tool === 'autofit_single_page')).toBe(true);
  });
  it('multi-theme preservation lists keep offline shortening available', async () => {
    const { routeLocalCommand } = await import('../../server/mcp/resumeTools.mjs');
    const calls = routeLocalCommand('shorten my summary, keeping its focus on backend and focusing on the customer') ?? [];
    expect(calls.some((c) => c.tool === 'update_summary' && c.args?.tighten)).toBe(true);
  });
});

describe('round-4 protection clauses', () => {
  it('negated summaries are not edited', async () => {
    const { routeLocalCommand } = await import('../../server/mcp/resumeTools.mjs');
    const calls = routeLocalCommand('shorten my work history, not my summary') ?? [];
    expect(calls.some((c) => c.tool === 'update_summary')).toBe(false);
  });
  it('protected summaries do not block layout fitting', async () => {
    const { routeLocalCommand } = await import('../../server/mcp/resumeTools.mjs');
    const calls = routeLocalCommand('my resume is too long; leave my summary alone') ?? [];
    expect(calls.some((c) => c.tool === 'autofit_single_page')).toBe(true);
  });
});

describe('round-5 routing precision', () => {
  it('bullet tighten requests do not trigger page autofit', async () => {
    const { routeLocalCommand } = await import('../../server/mcp/resumeTools.mjs');
    const calls = routeLocalCommand('tighten my experience bullets, not my summary') ?? [];
    expect(calls.some((c) => c.tool === 'autofit_single_page')).toBe(false);
    expect(calls.some((c) => c.tool === 'polish_bullets_grounded')).toBe(true);
  });
  it('protection of one aspect does not cancel the edit instruction', async () => {
    const { routeLocalCommand } = await import('../../server/mcp/resumeTools.mjs');
    const calls = routeLocalCommand('leave my summary heading alone and make my summary shorter') ?? [];
    expect(calls.some((c) => c.tool === 'update_summary' && c.args?.tighten)).toBe(true);
  });
  it('generative experience emphasis escapes deterministic polish', async () => {
    const { routeLocalCommand } = await import('../../server/mcp/resumeTools.mjs');
    const calls = routeLocalCommand('improve my experience to emphasize leadership, not my summary') ?? [];
    expect(calls.some((c) => c.tool === 'polish_bullets_grounded')).toBe(false);
  });
  it('plain polish requests still route deterministically', async () => {
    const { routeLocalCommand } = await import('../../server/mcp/resumeTools.mjs');
    const calls = routeLocalCommand('polish my bullets') ?? [];
    expect(calls.some((c) => c.tool === 'polish_bullets_grounded')).toBe(true);
  });
});

describe('round-6 routing precision', () => {
  it('layout vocabulary overrides content binding', async () => {
    const { routeLocalCommand } = await import('../../server/mcp/resumeTools.mjs');
    const calls = routeLocalCommand('tighten spacing in my experience section') ?? [];
    expect(calls.some((c) => c.tool === 'autofit_single_page')).toBe(true);
  });
  it('emphasis preservation clauses do not block polish', async () => {
    const { routeLocalCommand } = await import('../../server/mcp/resumeTools.mjs');
    const calls = routeLocalCommand('polish my bullets without changing what they emphasize') ?? [];
    expect(calls.some((c) => c.tool === 'polish_bullets_grounded')).toBe(true);
  });
  it('analysis requests never route to layout mutation', async () => {
    const { routeLocalCommand } = await import('../../server/mcp/resumeTools.mjs');
    const calls = routeLocalCommand('run a page fit analysis on my resume') ?? [];
    expect(calls.some((c) => c.tool === 'autofit_single_page')).toBe(false);
  });
});

describe('round-7 routing precision', () => {
  it('read-only spacing questions never mutate layout', async () => {
    const { routeLocalCommand } = await import('../../server/mcp/resumeTools.mjs');
    const calls = routeLocalCommand('check whether I need to tighten spacing in my experience section') ?? [];
    expect(calls.some((c) => c.tool === 'autofit_single_page')).toBe(false);
  });
  it('spacing protection clauses are constraints not requests', async () => {
    const { routeLocalCommand } = await import('../../server/mcp/resumeTools.mjs');
    const calls = routeLocalCommand('tighten my experience bullets without changing spacing') ?? [];
    expect(calls.some((c) => c.tool === 'autofit_single_page')).toBe(false);
    expect(calls.some((c) => c.tool === 'polish_bullets_grounded')).toBe(true);
  });
});

describe('round-8 routing precision', () => {
  it('review as a reason does not block edits', async () => {
    const { routeLocalCommand } = await import('../../server/mcp/resumeTools.mjs');
    const calls = routeLocalCommand('tighten spacing before I send my resume for review') ?? [];
    expect(calls.some((c) => c.tool === 'autofit_single_page')).toBe(true);
  });
  it('layout constraints do not swallow spacing instructions', async () => {
    const { routeLocalCommand } = await import('../../server/mcp/resumeTools.mjs');
    const calls = routeLocalCommand('leave the layout columns as they are and tighten spacing in my experience section') ?? [];
    expect(calls.some((c) => c.tool === 'autofit_single_page')).toBe(true);
  });
});
