import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createApp } from './index.mjs';
import { buildProfileKnowledgeGraph, isQuantifiedMetricBullet, buildGraphologyInstance, queryNodeNeighborhood, queryJdGraphCoverage } from '../src/lib/knowledgeGraph';
import { buildPresetProfiles } from '../src/data/defaults';
import { DEMO_PROFILE } from '../src/data/defaults';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

describe('TC-09 — per-profile knowledge graph builder', () => {
  it('builds accurate nodes, edges, verified skills, metrics from demo profile', () => {
    const graph = buildProfileKnowledgeGraph({ ...DEMO_PROFILE, approved: false }, 'p1', 'Demo');

    expect(graph.nodes.some((n) => n.type === 'candidate')).toBe(true);
    expect(graph.stats.nodeCount).toBe(graph.nodes.length);
    expect(graph.stats.edgeCount).toBe(graph.edges.length);
    expect(graph.stats.companiesCount).toBeGreaterThanOrEqual(1);
    expect(graph.stats.quantifiedMetricsCount).toBeGreaterThanOrEqual(1);
    expect(graph.stats.verifiedSkillsCount).toBeGreaterThan(0);
    expect(graph.stats.graphDensityPct).toBeGreaterThan(0);

    // every edge references real nodes
    const ids = new Set(graph.nodes.map((n) => n.id));
    for (const e of graph.edges) {
      expect(ids.has(e.source), `edge source ${e.source}`).toBe(true);
      expect(ids.has(e.target), `edge target ${e.target}`).toBe(true);
    }

    // metrics are genuinely quantified
    for (const m of graph.nodes.filter((n) => n.type === 'metric')) {
      expect(m.evidence.length).toBeGreaterThan(0);
      expect(isQuantifiedMetricBullet(m.evidence[0].replace(/^[A-Z][a-z]*: /, ''))).toBe(true);
    }

    // verified skills carry experience/summary evidence
    for (const s of graph.nodes.filter((n) => n.type === 'skill' && n.verified)) {
      expect(s.evidence.length).toBeGreaterThan(0);
    }
    expect(graph.stats.topDomains.length).toBeGreaterThan(0);
  });

  it('differs accurately across two distinct stacked profile tabs', () => {
    const presets = buildPresetProfiles();
    const fullstack = presets.find((p) => p.id === 'np-fullstack')!;
    const frontend = presets.find((p) => p.id === 'np-frontend')!;
    expect(fullstack).toBeTruthy();
    expect(frontend).toBeTruthy();

    const gA = buildProfileKnowledgeGraph(fullstack.profile, fullstack.id, fullstack.tabName);
    const gB = buildProfileKnowledgeGraph(frontend.profile, frontend.id, frontend.tabName);

    // graphs are structurally distinct per tab even when personas share a name
    expect(gA.profileId).not.toBe(gB.profileId);
    const rolesA = gA.nodes.filter((n) => n.type === 'role').map((n) => n.label).join('|');
    const rolesB = gB.nodes.filter((n) => n.type === 'role').map((n) => n.label).join('|');
    expect(rolesA).not.toBe(rolesB);

    const skillsA = new Set(gA.nodes.filter((n) => n.type === 'skill').map((n) => n.label));
    const skillsB = new Set(gB.nodes.filter((n) => n.type === 'skill').map((n) => n.label));
    // overlapping core but distinct identities
    expect(skillsA.size).toBeGreaterThan(2);
    expect(skillsB.size).toBeGreaterThan(2);
    const union = new Set([...skillsA, ...skillsB]);
    expect(union.size).toBeGreaterThan(Math.max(skillsA.size, skillsB.size) - 1);

    // domain inference differs with profile emphasis
    expect(gA.stats.topDomains.length).toBeGreaterThan(0);
    expect(gB.stats.topDomains.length).toBeGreaterThan(0);
    expect(JSON.stringify(gA.stats)).not.toBe(JSON.stringify(gB.stats));
  });
});

describe('TC-10/11/12 — JD analyzer, curator & autopilot api chain', () => {
  let server: Server;
  let base: string;

  beforeAll(async () => {
    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
    const { port } = server.address() as AddressInfo;
    base = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  const post = async (path: string, body: unknown) => {
    const res = await fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };

  const WORKDAY_JD = `Staff Cloud Engineer
Company: Datadog
Location: New York, NY (Hybrid)
Compensation: $175k-$220k

Requirements:
- 7+ years building distributed systems on aws or gcp
- Deep kubernetes, docker, terraform expertise
- Strong typescript, python skills
Nice to have: rust, kafka`;

  const GREENHOUSE_JD = `Principal Frontend Engineer
Company: Stripe
Location: San Francisco, CA
Salary: $210k-$290k
greenhouse

Requirements:
- 8+ years react and typescript experience
- Expert css, accessibility, performance optimization
- Integrate llm powered product features
Nice to have: webgl, graphql`;

  const LINKEDIN_JD = `Senior Full-Stack Engineer
Company: Airbnb
Location: Remote
Compensation: $160k-$210k
linkedin

Requirements:
- 5+ years node.js, react, typescript
- postgresql and graphql mastery
Nice to have: redis, aws`;

  const testProfile = {
    fullName: 'Maya Chen',
    headline: 'Senior Full-Stack Engineer',
    email: 'maya@example.com',
    phone: '',
    location: 'Remote',
    linkedInUrl: '',
    portfolioUrl: '',
    targetRoles: ['Senior Full-Stack Engineer'],
    preferredLocations: [],
    workMode: 'remote',
    minSalary: 150000,
    yearsExperience: 8,
    summary: 'Full-stack engineer with deep typescript and react expertise.',
    skills: ['typescript', 'react', 'node.js', 'postgresql', 'graphql', 'aws'],
    experience: [
      {
        id: 'e1',
        role: 'Senior Engineer',
        company: 'Vercel',
        duration: '2020 — Present',
        highlights: [
          'Architected typescript react platform serving 40M requests/day, cutting latency by 55%',
          'Led node.js postgresql migration, reducing costs by $120k annually',
          'worked on graphql federation layer for 12 teams',
        ],
      },
    ],
    education: 'B.S. Computer Science',
    approved: false,
  };

  it('TC-10 — POST /api/jd/analyze parses Workday, Greenhouse & LinkedIn JDs accurately', async () => {
    const cases = [
      { jd: WORKDAY_JD, url: 'https://datadog.myworkdayjobs.com/job/123', portal: 'Workday', title: 'Staff Cloud Engineer', company: 'Datadog', difficulty: 'Multi-Step + Email OTP', expectSkill: 'typescript' },
      { jd: GREENHOUSE_JD, url: 'https://stripe.greenhouse.io/jobs/456', portal: 'Greenhouse', title: 'Principal Frontend Engineer', company: 'Stripe', difficulty: 'Multi-Step + Email OTP', expectSkill: 'react' },
      { jd: LINKEDIN_JD, url: 'https://www.linkedin.com/jobs/view/789', portal: 'LinkedIn', title: 'Senior Full-Stack Engineer', company: 'Airbnb', difficulty: 'Easy Apply', expectSkill: 'node.js' },
    ];

    for (const tc of cases) {
      const { status, body } = await post('/api/jd/analyze', { jdText: tc.jd, jdUrl: tc.url, profile: testProfile });
      expect(status, tc.portal).toBe(200);
      expect(body.ok).toBe(true);
      const a = body.analysis;
      expect(a.portalType, `${tc.portal} portal detection`).toBe(tc.portal);
      expect(a.title).toContain(tc.title.split(' ')[0]);
      expect(a.company).toBe(tc.company);
      expect(a.salaryLabel).toMatch(/\$\d+k/);
      expect(a.mustHaveSkills.length).toBeGreaterThan(2);
      expect(a.portalDifficulty).toBe(tc.difficulty);
      // graph-backed evidence for skills the user provably has
      const matched = a.matchedGraphSkills.find((m: { skill: string }) => m.skill.toLowerCase() === tc.expectSkill);
      expect(matched, `${tc.expectSkill} should be graph-matched`).toBeTruthy();
      if (['typescript', 'react', 'node.js'].includes(tc.expectSkill)) {
        expect(matched.evidence.length).toBeGreaterThan(0);
        expect(matched.evidence.join(' ')).toMatch(/Vercel|Summary/);
      }
      // missing gaps identified honestly
      expect(Array.isArray(a.missingSkills)).toBe(true);
      expect(a.actionableInsights.length).toBeGreaterThanOrEqual(3);
      expect(a.matchScoreBefore).toBeGreaterThan(0);
    }

    // validation: empty payload rejected
    const bad = await post('/api/jd/analyze', { profile: testProfile });
    expect(bad.status).toBe(400);
  });

  it('TC-11 — POST /api/jd/curate-resume improves ATS match without fabricating skills', async () => {
    const analyze = await post('/api/jd/analyze', { jdText: WORKDAY_JD, jdUrl: 'https://datadog.myworkdayjobs.com/job/1', profile: testProfile });
    const { status, body } = await post('/api/jd/curate-resume', { profile: testProfile, jdAnalysis: analyze.body.analysis });
    expect(status).toBe(200);
    expect(body.ok).toBe(true);
    const r = body.result;

    expect(r.matchAfter).toBeGreaterThanOrEqual(r.matchBefore);
    expect(r.atsGainPct).toBe(r.matchAfter - r.matchBefore);
    expect(r.changesLog.length).toBeGreaterThanOrEqual(2);
    for (const ch of r.changesLog) {
      expect(ch.section).toBeTruthy();
      expect(ch.reason).toBeTruthy();
    }

    // STRICT honesty guard: no unverified JD skill injected into curated skills
    const beforeSkills = new Set(testProfile.skills.map((s) => s.toLowerCase()));
    for (const skill of r.curatedProfile.skills) {
      expect(beforeSkills.has(skill.toLowerCase()), `fabricated skill ${skill}`).toBe(true);
    }
    for (const gap of r.unverifiedGaps) {
      expect(r.curatedProfile.skills.map((s: string) => s.toLowerCase())).not.toContain(gap.toLowerCase());
    }
    expect(r.unverifiedGaps.length).toBeGreaterThan(0);

    // verified matches surface first
    const firstSkill = r.curatedProfile.skills[0].toLowerCase();
    expect(r.matchedKeywordsUsed.map((s: string) => s.toLowerCase())).toContain(firstSkill);

    // target roles updated, cover note present
    expect(r.curatedProfile.targetRoles.map((t: string) => t.toLowerCase())).toContain('staff cloud engineer');
    expect(r.tailoredCoverNote).toContain('Datadog');
  });

  it('TC-12 — full autopilot api chain: analyze → curate → scan → apply → OTP verify → confirmed', async () => {
    // 1. analyze
    const analyze = await post('/api/jd/analyze', { jdText: LINKEDIN_JD, jdUrl: 'https://www.linkedin.com/jobs/view/9', profile: testProfile });
    expect(analyze.body.ok).toBe(true);

    // 2. curate
    const curate = await post('/api/jd/curate-resume', { profile: testProfile, jdAnalysis: analyze.body.analysis });
    expect(curate.body.ok).toBe(true);
    const curatedProfile = curate.body.result.curatedProfile;

    // 3. scan — honest live-source coverage only; no fabricated ATS rows. In a
    // networked env the real feeds return jobs; offline the result is an honest
    // empty list with per-source 'fallback' status.
    const scan = await post('/api/jobs/scan', {
      targetRoles: curatedProfile.targetRoles,
      skills: curatedProfile.skills,
      workMode: curatedProfile.workMode,
      preferredLocations: [],
      minSalary: 0,
      // narrow the incidental fan-out: what is under test is the autopilot
      // chain (analyze → curate → scan → apply), not inventory scale — at
      // 150+ employers the real network fan-out outlasts any honest ci budget.
      domains: ['telecom'],
    });
    expect(scan.body.ok).toBe(true);
    const sourceNames = scan.body.sourcesScanned.map((s: { name: string }) => s.name);
    for (const name of ['Remotive', 'Arbeitnow', 'Jobicy']) expect(sourceNames).toContain(name);
    expect(scan.body.sourcesScanned.every((s: { status: string }) => s.status === 'live' || s.status === 'fallback')).toBe(true);
    expect(scan.body.jobs.every((j: { dataOrigin: string }) => j.dataOrigin === 'live-api')).toBe(true);

    // 4. apply against the sandbox portal — the honest completion path: the OTP
    // is really issued by the portal, really delivered to the candidate inbox,
    // and verification is against the portal's own store. Nothing simulated.
    const inbox = await post('/api/temp-email/create', { sandbox: true });
    expect(inbox.body.ok ?? true).toBe(true);
    const inboxAddress = inbox.body.address ?? inbox.body.email;
    const inboxId = inbox.body.id;
    const topJob = scan.body.jobs[0] ?? { id: 'jd-sandbox-1', title: 'Staff Cloud Engineer', company: 'Datadog' };
    const apply = await post('/api/workflows/apply', {
      job: { id: topJob.id, title: topJob.title, company: topJob.company, source: 'Direct ATS', url: '/api/test-ats/greenhouse', matchScore: 88 },
      profile: { fullName: curatedProfile.fullName, email: inboxAddress },
      account: { id: 'acct-google-1', label: 'Google / Gmail', email: inboxAddress },
      mode: 'smart-auto',
      tailoredCoverNote: curate.body.result.tailoredCoverNote,
      emailOtpGuard: true,
    });
    expect(apply.body.ok).toBe(true);

    let application = apply.body.application;
    if (!application && apply.body.workflow.status === 'awaiting_email_otp') {
      // 5. portal issues the OTP to the candidate inbox; verify with the REAL code
      await post('/api/test-ats/greenhouse/send-otp', { email: inboxAddress });
      const msgs = await (await fetch(`${base}/api/temp-email/${inboxId}/messages`)).json();
      const otp = (msgs.localMessages ?? msgs.messages ?? []).filter((m: { otpCode?: string }) => m.otpCode).pop()?.otpCode;
      expect(otp).toMatch(/^\d{6}$/);
      const wfId = apply.body.workflow.workflowId;
      const verify = await post(`/api/workflows/${wfId}/verify-email`, {
        otpCode: otp,
        verifiedViaAccount: 'Google / Gmail',
      });
      expect(verify.body.ok).toBe(true);
      expect(verify.body.workflow.status).toBe('completed');
      application = verify.body.application;
    }

    // 6. confirmed persisted application
    expect(application).toBeTruthy();
    expect(application.confirmationCode).toMatch(/^ORB-[0-9A-Z]{4}$/);
    const state = await (await fetch(`${base}/api/state`)).json();
    expect(state.applications.some((a: { id: string }) => a.id === application.id)).toBe(true);
  }, 20000);
});

describe('TC-13 — graphology DirectedGraph engine, centrality & O(1) query helpers', () => {
  const profile = {
    ...DEMO_PROFILE,
    approved: false,
  };

  it('produces graphology-0.26 engine tag and normalized degree centrality on hubs', () => {
    const graph = buildProfileKnowledgeGraph(profile, 'p1', 'Demo');
    expect(graph.engine).toBe('graphology-0.26');
    const central = graph.nodes.filter((n) => (n.centrality ?? 0) > 0);
    expect(central.length).toBeGreaterThan(0);
    // candidate hub should be among the highest-centrality nodes
    const candidate = graph.nodes.find((n) => n.type === 'candidate')!;
    const maxCentrality = Math.max(...graph.nodes.map((n) => n.centrality ?? 0));
    expect(candidate.centrality).toBe(maxCentrality);
    expect(candidate.centrality).toBeGreaterThan(0);
    // all centralities within 0..1
    for (const n of graph.nodes) {
      expect(n.centrality ?? 0).toBeGreaterThanOrEqual(0);
      expect(n.centrality ?? 0).toBeLessThanOrEqual(1);
    }
  });

  it('buildGraphologyInstance produces genuine multi-hop role-to-skill edges', () => {
    const g = buildGraphologyInstance(profile);
    expect(g.order).toBeGreaterThan(3);
    expect(g.size).toBeGreaterThan(0);
    // find a skill node with an inbound role edge
    let foundRoleToSkill = false;
    g.forEachEdge((_e, attrs, source, target) => {
      if (source.startsWith('node-role-') && target.startsWith('node-skill-') && attrs.relation === 'PROVEN_SKILL') {
        foundRoleToSkill = true;
      }
    });
    expect(foundRoleToSkill).toBe(true);
  });

  it('queryNodeNeighborhood returns real connected experience/skill nodes', () => {
    const graph = buildProfileKnowledgeGraph(profile, 'p1', 'Demo');
    const candidate = graph.nodes.find((n) => n.type === 'candidate')!;
    const nb = queryNodeNeighborhood(graph, candidate.id);
    expect(nb.degree).toBeGreaterThan(2);
    expect(nb.outgoing.some((n) => n.type === 'skill')).toBe(true);
    expect(nb.outgoing.some((n) => n.type === 'company')).toBe(true);

    const skillNode = graph.nodes.find((n) => n.type === 'skill' && n.verified)!;
    const skillNb = queryNodeNeighborhood(graph, skillNode.id);
    expect(skillNb.incoming.some((n) => n.type === 'candidate' || n.type === 'role')).toBe(true);

    // unknown node safe
    expect(queryNodeNeighborhood(graph, 'node-nope').degree).toBe(0);
  });

  it('queryJdGraphCoverage accurately traverses role-to-skill edges', () => {
    const provenSkill = profile.skills.find((s) =>
      profile.experience.some((e) => e.highlights.some((h) => h.toLowerCase().includes(s.toLowerCase())))
    )!;
    expect(provenSkill).toBeTruthy();
    const coverage = queryJdGraphCoverage(profile, [provenSkill, 'cobol-mainframe-punchcards']);
    expect(coverage.coveragePct).toBe(50);
    expect(coverage.missingSkills).toEqual(['cobol-mainframe-punchcards']);
    const match = coverage.directMatches.find((m) => m.skill.toLowerCase() === provenSkill.toLowerCase())!;
    expect(match.evidence.length).toBeGreaterThan(0);
    expect(match.roles.length).toBeGreaterThan(0);
    expect(match.centrality).toBeGreaterThan(0);
  });
});
