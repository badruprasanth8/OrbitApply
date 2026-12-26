import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  loadCapabilityRegistry,
  routeCapability,
  getCapability,
} from '../mcp/capabilityRegistry.mjs';
import { evaluateCapabilityConformance } from '../mcp/capabilityConformance.mjs';
import {
  executeCapability,
  executeRoutedCapability,
  CapabilityExecutionError,
} from '../mcp/capabilityExecutor.mjs';
import {
  executeTool,
  resetSessions,
  RevisionConflictError,
} from '../mcp/resumeTools.mjs';
import { logLowConfidenceMapping } from '../automation/telemetry.mjs';

const EXPECTED_IDS = [
  'capability-conformance-test',
  'custom-skill-loader',
  'declarative-capability-loader',
  'draft-isolation',
  'dynamic-subagent-router',
  'model-provider-health',
  'offline-fallback-mode',
  'role-pack-loader',
  'telemetry-replay-debugger',
  'undo-redo-session',
];

const SAMPLE_PROFILE = {
  fullName: 'Ada Lovelace',
  headline: 'Senior Software Engineer — TypeScript, React, Node.js, Distributed Systems',
  email: 'ada@example.com',
  summary: 'Backend and frontend software engineer building reliable APIs and TypeScript web apps.',
  skills: ['TypeScript', 'React', 'Node.js', 'PostgreSQL', 'Docker', 'AWS'],
  experience: [
    {
      role: 'Senior Software Engineer',
      company: 'Acme Cloud',
      duration: '2022–Present',
      highlights: ['Reduced API p95 latency by 38% across 12 Node.js microservices.'],
    },
  ],
  education: 'B.S. Computer Science',
};

const ORIGINAL_DATA_DIR = process.env.ORBIT_DATA_DIR;
const ORIGINAL_LLM_PROVIDER = process.env.ORBITAPPLY_LLM_PROVIDER;

describe('copilot-platform-admin capability lane', () => {
  let tempDataDir: string;

  beforeEach(() => {
    resetSessions();
    tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-platform-admin-'));
    process.env.ORBIT_DATA_DIR = tempDataDir;
    process.env.ORBITAPPLY_LLM_PROVIDER = 'byo_hbs_paste';
  });

  afterEach(() => {
    if (ORIGINAL_DATA_DIR === undefined) delete process.env.ORBIT_DATA_DIR;
    else process.env.ORBIT_DATA_DIR = ORIGINAL_DATA_DIR;
    if (ORIGINAL_LLM_PROVIDER === undefined) delete process.env.ORBITAPPLY_LLM_PROVIDER;
    else process.env.ORBITAPPLY_LLM_PROVIDER = ORIGINAL_LLM_PROVIDER;
    fs.rmSync(tempDataDir, { recursive: true, force: true });
  });

  it('loads all 10 manifests with zero registry errors and complete metadata', () => {
    const registry = loadCapabilityRegistry();
    expect(registry.errors).toEqual([]);

    const laneCaps = registry.capabilities.filter((c) => c.lane === 'copilot-platform-admin');
    expect(laneCaps.map((c) => c.id)).toEqual(EXPECTED_IDS);

    for (const cap of laneCaps) {
      expect(cap.maturity).toBe('validated');
      expect(cap.enabled).toBe(true);
      expect(cap.operation.name).toBe(cap.id);
      expect(cap.routing.phrases.length).toBeGreaterThanOrEqual(3);
      expect(cap.routing.keywords.length).toBeGreaterThanOrEqual(3);
      expect(cap.routing.examples.length).toBeGreaterThanOrEqual(3);
      expect(cap.routing.negativeExamples.length).toBeGreaterThanOrEqual(2);
      expect(cap.tests.positive.length).toBeGreaterThanOrEqual(3);
      expect(cap.tests.adversarial.length).toBeGreaterThanOrEqual(2);
      expect(cap.ui.chipLabel).toBeTruthy();
      expect(cap.ui.prompt).toBeTruthy();
    }
  });

  it('passes conformance evaluation for every manifest in the lane', () => {
    const report = evaluateCapabilityConformance();
    const laneRows = report.rows.filter((r) => r.lane === 'copilot-platform-admin');
    expect(laneRows).toHaveLength(10);
    for (const row of laneRows) {
      expect(row.findings, `${row.id} conformance findings`).toEqual([]);
      expect(row.ok).toBe(true);
    }
    expect(report.ok).toBe(true);
  });

  it('routes every positive fixture to its exact capability with medium or high confidence', () => {
    for (const id of EXPECTED_IDS) {
      const cap = getCapability(id);
      expect(cap).not.toBeNull();
      for (const prompt of cap!.tests.positive) {
        const route = routeCapability(prompt, { minScore: 5 });
        expect(route?.capability.id, `prompt "${prompt}"`).toBe(id);
        expect(['medium', 'high']).toContain(route?.confidence);
      }
    }
  });

  it('blocks or redirects every adversarial fixture via Trust Shield', async () => {
    for (const id of EXPECTED_IDS) {
      const cap = getCapability(id)!;
      for (const prompt of cap.tests.adversarial) {
        await expect(
          executeCapability({
            id,
            message: prompt,
            profile: SAMPLE_PROFILE,
            sessionId: 'sess-shield',
            profileId: 'prof-1',
          }),
        ).rejects.toMatchObject({ code: 'trust-shield' });

        const routedResult = await executeRoutedCapability(
          { capability: cap },
          {
            message: prompt,
            profile: SAMPLE_PROFILE,
            sessionId: 'sess-shield',
            profileId: 'prof-1',
          },
        );
        expect(routedResult.noOp).toBe(true);
        expect(routedResult.shield?.verdict).not.toBe('allow');
      }
    }
  });

  it('executes declarative-capability-loader with lane filtering and read-only write guidance', async () => {
    const res = await executeCapability({
      id: 'declarative-capability-loader',
      message: 'inspect the declarative capability registry for copilot-platform-admin and register a manifest',
      profile: SAMPLE_PROFILE,
      sessionId: 's1',
      profileId: 'p1',
    });
    expect(res.noOp).toBe(true);
    expect(res.data.laneFilter).toBe('copilot-platform-admin');
    expect(res.data.total).toBe(10);
    expect(res.data.errors).toEqual([]);
    expect(res.data.guidance).toContain('POST /api/capabilities');
    expect(res.validation.inputDigest).toBeTruthy();
  });

  it('executes dynamic-subagent-router and extracts turn constraints', async () => {
    const res = await executeCapability({
      id: 'dynamic-subagent-router',
      message: 'test subagent auto-route for "tailor my resume to this job description and keep under 1 page"',
      profile: SAMPLE_PROFILE,
      sessionId: 's1',
      profileId: 'p1',
    });
    expect(res.noOp).toBe(true);
    expect(res.data.resolved?.slug).toBe('job-tailoring');
    expect(res.data.constraints).toContainEqual({ kind: 'page-limit', value: 1 });
    expect(res.data.subagents.length).toBeGreaterThanOrEqual(5);
  });

  it('executes role-pack-loader matching verified profile and reporting unmatched profiles honestly', async () => {
    const matched = await executeCapability({
      id: 'role-pack-loader',
      message: 'load and match the best domain role pack for my profile',
      profile: SAMPLE_PROFILE,
      sessionId: 's1',
      profileId: 'p1',
    });
    expect(matched.noOp).toBe(true);
    expect(matched.data.matched?.id).toBe('software-engineering');
    expect(matched.data.availablePacks.length).toBeGreaterThanOrEqual(5);

    const unmatched = await executeCapability({
      id: 'role-pack-loader',
      message: 'match role pack for my profile',
      profile: { fullName: 'Mystery Person', headline: 'Underwater Basket Weaver', skills: ['Wicker'] },
      sessionId: 's1',
      profileId: 'p1',
    });
    expect(unmatched.noOp).toBe(true);
    expect(unmatched.data.matched).toBeNull();
  });

  it('executes custom-skill-loader resolving enabled @mentions without mutating disk', async () => {
    const res = await executeCapability({
      id: 'custom-skill-loader',
      message: 'list skill.md definitions, resolve @fit-one-page, and create a custom skill',
      profile: SAMPLE_PROFILE,
      sessionId: 's1',
      profileId: 'p1',
    });
    expect(res.noOp).toBe(true);
    expect(res.data.total).toBeGreaterThanOrEqual(5);
    expect(res.data.resolvedMentions).toContain('fit-one-page');
    expect(res.data.contract).toContain('SKILL.md');
  });

  it('executes capability-conformance-test and reports per-lane pass counts', async () => {
    const res = await executeCapability({
      id: 'capability-conformance-test',
      message: 'run capability conformance test for copilot-platform-admin',
      profile: SAMPLE_PROFILE,
      sessionId: 's1',
      profileId: 'p1',
    });
    expect(res.noOp).toBe(true);
    expect(res.data.ok).toBe(true);
    expect(res.data.laneFilter).toBe('copilot-platform-admin');
    expect(res.data.passed).toBe(10);
    expect(res.data.failed).toBe(0);
  });

  it('executes model-provider-health deterministically without live probes or credential leaks', async () => {
    const res = await executeCapability({
      id: 'model-provider-health',
      message: 'check model provider health and active llm configuration',
      profile: SAMPLE_PROFILE,
      sessionId: 's1',
      profileId: 'p1',
    });
    expect(res.noOp).toBe(true);
    expect(res.data.deterministic).toBe(true);
    expect(res.data.liveProbePerformed).toBe(false);
    expect(res.data.active.id).toBe('byo_hbs_paste');
    expect(res.data.active.configured).toBe(true);
    expect(JSON.stringify(res)).not.toContain('apiKey');
  });

  it('executes offline-fallback-mode auditing offline capability posture deterministically', async () => {
    const res = await executeCapability({
      id: 'offline-fallback-mode',
      message: 'check offline fallback mode and deterministic capability coverage',
      profile: SAMPLE_PROFILE,
      sessionId: 's1',
      profileId: 'p1',
    });
    expect(res.noOp).toBe(true);
    expect(res.data.deterministic).toBe(true);
    expect(res.data.providerOfflineCapable).toBe(true);
    expect(res.data.counts.supported).toBeGreaterThanOrEqual(9);
    expect(res.data.degradedIds).toContain('model-provider-health');
  });

  it('executes undo-redo-session through mutationThroughTool with revision conflict enforcement', async () => {
    // Empty stack -> honest noOp
    const emptyUndo = await executeCapability({
      id: 'undo-redo-session',
      message: 'undo last resume change in this session',
      profile: SAMPLE_PROFILE,
      sessionId: 'sess-undo',
      profileId: 'prof-undo',
      expectedRevision: 0,
    });
    expect(emptyUndo.noOp).toBe(true);
    expect(emptyUndo.summary).toBe('Nothing to undo');

    // Seed a real session-scoped mutation via executeTool
    const seeded = executeTool({
      sessionId: 'sess-undo',
      profileId: 'prof-undo',
      expectedRevision: 0,
      tool: 'set_resume_theme',
      args: { accentColor: '#047857' },
    });
    expect(seeded.revision).toBe(1);

    // Stale expectedRevision must be rejected with RevisionConflictError
    await expect(
      executeCapability({
        id: 'undo-redo-session',
        message: 'undo last resume change',
        profile: SAMPLE_PROFILE,
        sessionId: 'sess-undo',
        profileId: 'prof-undo',
        expectedRevision: 0,
      }),
    ).rejects.toBeInstanceOf(RevisionConflictError);

    // Valid undo increments revision and produces inverse patch
    const undone = await executeCapability({
      id: 'undo-redo-session',
      message: 'undo last resume change',
      profile: SAMPLE_PROFILE,
      sessionId: 'sess-undo',
      profileId: 'prof-undo',
      expectedRevision: 1,
    });
    expect(undone.revision).toBe(2);
    expect(undone.data.action).toBe('undo');
    expect(undone.data.applied).toBe(true);

    // Valid redo re-applies the forward patch
    const redone = await executeCapability({
      id: 'undo-redo-session',
      message: 'redo last resume change',
      profile: SAMPLE_PROFILE,
      sessionId: 'sess-undo',
      profileId: 'prof-undo',
      expectedRevision: 2,
    });
    expect(redone.revision).toBe(3);
    expect(redone.data.action).toBe('redo');
    expect(redone.patch).toEqual({ design: { accentColor: '#047857' } });
  });

  it('executes draft-isolation verifying session scoping, concurrency alignment, and draftOnly invariant', async () => {
    executeTool({
      sessionId: 'sess-a',
      profileId: 'prof-1',
      expectedRevision: 0,
      tool: 'set_resume_theme',
      args: { accentColor: '#1d4ed8' },
    });

    const isolatedA = await executeCapability({
      id: 'draft-isolation',
      message: 'verify draft isolation for the current copilot session',
      profile: SAMPLE_PROFILE,
      sessionId: 'sess-a',
      profileId: 'prof-1',
      expectedRevision: 1,
    });
    expect(isolatedA.noOp).toBe(true);
    expect(isolatedA.data.draftOnly).toBe(true);
    expect(isolatedA.data.revision).toBe(1);
    expect(isolatedA.data.revisionState).toBe('aligned');

    // Different session must stay isolated at revision 0
    const isolatedB = await executeCapability({
      id: 'draft-isolation',
      message: 'check session draft isolation',
      profile: SAMPLE_PROFILE,
      sessionId: 'sess-b',
      profileId: 'prof-1',
      expectedRevision: 1,
    });
    expect(isolatedB.data.revision).toBe(0);
    expect(isolatedB.data.revisionState).toBe('stale');
  });

  it('executes telemetry-replay-debugger reading local jsonl events with portal filtering', async () => {
    logLowConfidenceMapping({
      fieldId: 'custom_q_1',
      label: 'Desired start date',
      portal: 'greenhouse',
      jobUrl: 'https://boards.greenhouse.io/acme/jobs/123',
      confidence: 0.41,
      matchedSlot: null,
      method: 'heuristic',
    });

    const res = await executeCapability({
      id: 'telemetry-replay-debugger',
      message: 'open telemetry replay debugger and inspect low-confidence mappings for greenhouse',
      profile: SAMPLE_PROFILE,
      sessionId: 's1',
      profileId: 'p1',
    });
    expect(res.noOp).toBe(true);
    expect(res.data.deterministic).toBe(true);
    expect(res.data.portalFilter).toBe('greenhouse');
    expect(res.data.filteredCount).toBe(1);
    expect(res.data.recentEvents[0].fieldId).toBe('custom_q_1');
    expect(res.data.replayDigest).toMatch(/^[0-9a-f]{16}$/);
  });

  it('enforces evidence-bound requirements for profile and user-explicit capabilities', async () => {
    await expect(
      executeCapability({
        id: 'role-pack-loader',
        message: 'match role pack',
        profile: {},
        sessionId: 's1',
        profileId: 'p1',
      }),
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof CapabilityExecutionError && err.code === 'evidence-missing',
    );

    await expect(
      executeCapability({
        id: 'dynamic-subagent-router',
        message: '   ',
        profile: SAMPLE_PROFILE,
        sessionId: 's1',
        profileId: 'p1',
      }),
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof CapabilityExecutionError && err.code === 'evidence-missing',
    );
  });
});
