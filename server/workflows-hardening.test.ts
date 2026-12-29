import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

let tmpDir: string;
let dbos: typeof import('./workflows/dbosEngine.mjs');
let formAi: typeof import('./ai/formIntelligence.mjs');
let scheduler: typeof import('./automation/applyScheduler.mjs');
let email: typeof import('./email/tempEmail.mjs');
let telemetry: typeof import('./automation/telemetry.mjs');
let store: typeof import('./state/store.mjs');
let createApp: typeof import('./index.mjs').createApp;

function persistApplication(args: any) {
  return {
    id: `app-test-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    jobId: args.job.id,
    jobTitle: args.job.title,
    company: args.job.company,
    source: args.job.source,
    matchScore: args.job.matchScore ?? 0,
    accountId: args.accountId,
    status: 'submitted',
    appliedAt: new Date().toISOString(),
    confirmationCode: 'ORB-TST1',
    tailoredCoverNote: args.tailoredCoverNote ?? '',
  };
}

const baseJob = {
  id: 'hardening-job-1',
  title: 'Senior Platform Engineer',
  company: 'Acme',
  source: 'Direct ATS',
  url: '/api/test-ats/greenhouse',
  matchScore: 91,
};
const baseProfile = { fullName: 'Maya Chen', email: 'maya@example.com', phone: '+1 415 555 0100' };
const baseAccount = { id: 'acct-1', label: 'Gmail', email: 'maya@gmail.com' };

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-hardening-test-'));
  process.env.ORBIT_DATA_DIR = tmpDir;
  vi.resetModules();
  dbos = await import('./workflows/dbosEngine.mjs');
  formAi = await import('./ai/formIntelligence.mjs');
  scheduler = await import('./automation/applyScheduler.mjs');
  email = await import('./email/tempEmail.mjs');
  telemetry = await import('./automation/telemetry.mjs');
  store = await import('./state/store.mjs');
  ({ createApp } = await import('./index.mjs'));
});

afterAll(() => {
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* windows locks — best effort */ }
  delete process.env.ORBIT_DATA_DIR;
});

describe('durable workflow crash recovery hardening', () => {
  it('marks orphaned running workflows awaiting_recovery on engine boot with a recovery checkpoint', async () => {
    const orphan = {
      workflowId: 'wf-orphan-1',
      jobId: 'job-orphan',
      jobTitle: 'Platform Engineer',
      company: 'OrphanCo',
      jobUrl: 'https://orphan.myworkdayjobs.com/job',
      jobSource: 'Direct ATS',
      matchScore: 80,
      accountId: 'acct-1',
      accountLabel: 'Gmail',
      mode: 'smart-auto',
      status: 'running',
      steps: [{ name: 'stagehand_fill_form', completedAt: new Date().toISOString(), output: {} }],
      otpChallenge: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    fs.writeFileSync(path.join(tmpDir, 'dbos-workflows.json'), JSON.stringify([orphan], null, 2));
    dbos._resetDbosEngineForTests();
    await dbos.initDbosEngine();
    const recovered = dbos.getDurableWorkflow('wf-orphan-1');
    expect(recovered?.status).toBe('awaiting_recovery');
    expect(recovered?.steps.some((s: any) => s.name === 'recovery_orphan_detected')).toBe(true);
    const status = dbos.getDbosStatus();
    expect(status.counts.awaitingRecovery).toBe(1);
  });

  it('persists a tailored PDF at fill time and rehydrates before OTP submit in ordered checkpoints', async () => {
    const started = await dbos.startDurableApplyWorkflow({
      job: baseJob,
      profile: baseProfile,
      account: baseAccount,
      mode: 'smart-auto',
      tailoredCoverNote: 'Grounded note for Acme',
      emailOtpGuard: true,
      persistApplication,
    });
    expect(started.workflow.status).toBe('awaiting_email_otp');
    expect(started.workflow.tailoredResumePdfPath).toBeTruthy();
    expect(fs.existsSync(started.workflow.tailoredResumePdfPath)).toBe(true);
    expect(fs.readFileSync(started.workflow.tailoredResumePdfPath).slice(0, 5).toString()).toBe('%PDF-');

    const resumed = await dbos.resumeWorkflowWithEmailOtp(started.workflow.workflowId, {
      otpCode: started.workflow.otpChallenge.demoCode,
      verifiedViaAccount: 'Gmail',
      persistApplication,
    });
    expect(resumed.error).toBeUndefined();
    expect(resumed.workflow.status).toBe('completed');
    const names = resumed.workflow.steps.map((s: any) => s.name);
    const otpIdx = names.indexOf('email_otp_received');
    const rehydrateIdx = names.indexOf('rehydrate_workflow_context');
    const submitIdx = names.indexOf('stagehand_otp_submit');
    expect(otpIdx).toBeGreaterThanOrEqual(0);
    expect(rehydrateIdx).toBeGreaterThan(otpIdx);
    expect(submitIdx).toBeGreaterThan(rehydrateIdx);
    const rehydration = resumed.workflow.steps[rehydrateIdx].output;
    expect(rehydration.pdfPath).toBe(started.workflow.tailoredResumePdfPath);
    expect(rehydration.actions.join(' ')).toContain('attach_tailored_resume_pdf');

    const snapshot = await store.getApplicationSnapshot(resumed.application.id);
    expect(snapshot?.applicationId).toBe(resumed.application.id);
    expect(snapshot?.pdfPath && fs.existsSync(snapshot.pdfPath)).toBe(true);
  });

  it('cleans stale journal temp files on boot and leaves no .tmp debris after repeated atomic upserts', async () => {
    const journalFile = path.join(tmpDir, 'dbos-workflows.json');
    const staleTmp = path.join(tmpDir, 'dbos-workflows.json.stale-test.tmp');
    fs.writeFileSync(staleTmp, '[]');
    const old = new Date(Date.now() - 5 * 60_000);
    fs.utimesSync(staleTmp, old, old);

    dbos._resetDbosEngineForTests();
    await dbos.initDbosEngine();
    expect(fs.existsSync(staleTmp)).toBe(false);

    for (let i = 0; i < 5; i++) {
      const result = await dbos.startDurableApplyWorkflow({
        job: { ...baseJob, id: `atomic-write-job-${i}`, source: 'Test ATS' },
        profile: baseProfile,
        account: baseAccount,
        mode: 'smart-auto',
        tailoredCoverNote: `atomic note ${i}`,
        emailOtpGuard: false,
        persistApplication,
      });
      expect(result.workflow.status).toBe('completed');
    }

    expect(fs.existsSync(journalFile)).toBe(true);
    const debris = fs.readdirSync(tmpDir).filter((name) => name.startsWith('dbos-workflows.json.') && name.endsWith('.tmp'));
    expect(debris).toEqual([]);
  });
});

describe('human-input gate, evidence memory, and endpoints', () => {
  const screeningField = {
    fieldId: 'q_screening',
    name: 'q_screening',
    selector: '#q_screening',
    domLabel: 'Tell us about a time you rescued a production incident?',
    placeholder: '',
    ariaLabel: '',
    inputType: 'textarea',
    options: [],
    helperText: '',
    autocomplete: '',
    required: true,
  };

  it('pauses, exposes awaiting-input, resumes with answers, and reuses normalized memory at 95% confidence', async () => {
    const analysis = await formAi.analyzeAndMapForm({ fields: [screeningField], profile: baseProfile, job: baseJob });
    expect(analysis.humanInputRequired.length).toBeGreaterThan(0);

    const app = createApp();
    const server: Server = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    const { port } = server.address() as AddressInfo;
    const api = `http://127.0.0.1:${port}`;
    try {
      const applyRes = await fetch(`${api}/api/workflows/apply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          job: { ...baseJob, id: 'human-input-job', url: 'https://acme.greenhouse.io/jobs/1' },
          profile: baseProfile,
          account: baseAccount,
          mode: 'smart-auto',
          tailoredCoverNote: 'note',
          emailOtpGuard: false,
          formAnalysis: analysis,
        }),
      });
      const applyBody = await applyRes.json();
      expect(applyBody.ok).toBe(true);
      expect(applyBody.workflow.status).toBe('awaiting_human_input');
      expect(applyBody.workflow.humanInputChallenge.questions[0].fieldId).toBe('q_screening');

      const awaiting = await (await fetch(`${api}/api/workflows/awaiting-input`)).json();
      expect(awaiting.workflows.some((w: any) => w.workflowId === applyBody.workflow.workflowId)).toBe(true);

      const answer = 'I led mitigation, isolated the bad deploy, restored service, and wrote the prevention runbook.';
      const resumeRes = await fetch(`${api}/api/workflows/${applyBody.workflow.workflowId}/human-input`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answers: [{ fieldId: 'q_screening', answer }] }),
      });
      const resumeBody = await resumeRes.json();
      expect(resumeBody.ok).toBe(true);
      expect(resumeBody.workflow.status).toBe('completed');
      expect(resumeBody.workflow.steps.map((s: any) => s.name)).toContain('human_input_received');

      const state = await store.loadWorkspaceState();
      const key = formAi.normalizeQuestionLabel(screeningField.domLabel);
      expect(state?.profile?.humanInputMemory?.[key]?.answer).toBe(answer);

      const reuse = await formAi.analyzeAndMapForm({
        fields: [screeningField],
        profile: { ...baseProfile, humanInputMemory: state?.profile?.humanInputMemory },
        job: baseJob,
      });
      expect(reuse.mappings[0].matchedSlot).toBe('humanMemory');
      expect(reuse.mappings[0].confidence).toBe(95);
      expect(reuse.mappings[0].valueToFill).toBe(answer);
      expect(reuse.humanInputRequired).toHaveLength(0);

      const evidenceRes = await fetch(`${api}/api/graph/evidence`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: 'What is your relocation preference?', answer: 'Remote or Seattle hybrid' }),
      });
      const evidenceBody = await evidenceRes.json();
      expect(evidenceBody.ok).toBe(true);
      expect(evidenceBody.memoryKeys).toContain('what is your relocation preference');
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('persists trimmed snapshots in the JSON journal and resumes human-input end-to-end', async () => {
    const analysis = await formAi.analyzeAndMapForm({ fields: [screeningField], profile: baseProfile, job: baseJob });
    const fullProfile = {
      ...baseProfile,
      location: 'Seattle, WA',
      linkedInUrl: 'https://linkedin.com/in/mayachen',
      portfolioUrl: 'https://maya.example.com',
      githubUrl: 'https://github.com/mayachen',
      yearsExperience: 8,
      skills: ['TypeScript', 'Node.js', 'Incident response'],
      summary: 'Platform engineer',
      resumePdfBase64: 'cGRmLXRlc3Q=',
    };
    const result = await dbos.startDurableApplyWorkflow({
      job: { ...baseJob, id: 'snapshot-roundtrip-job', url: 'https://acme.greenhouse.io/jobs/snapshot' },
      profile: fullProfile,
      account: { ...baseAccount, provider: 'gmail', accessToken: 'must-not-be-journaled' },
      mode: 'smart-auto',
      tailoredCoverNote: 'snapshot note',
      emailOtpGuard: false,
      formAnalysis: analysis,
      persistApplication,
    });
    expect(result.workflow.status).toBe('awaiting_human_input');

    const journal = JSON.parse(fs.readFileSync(path.join(tmpDir, 'dbos-workflows.json'), 'utf8'));
    const persisted = journal.find((w: any) => w.workflowId === result.workflow.workflowId);
    expect(persisted).toBeTruthy();
    expect(persisted.profileSnapshot).toMatchObject({
      fullName: baseProfile.fullName,
      email: baseProfile.email,
      phone: baseProfile.phone,
      location: 'Seattle, WA',
      linkedInUrl: 'https://linkedin.com/in/mayachen',
      portfolioUrl: 'https://maya.example.com',
      githubUrl: 'https://github.com/mayachen',
      yearsExperience: 8,
    });
    expect(persisted.profileSnapshot.resumePdfBase64).toBeUndefined();
    expect(persisted.accountSnapshot).toEqual({
      id: baseAccount.id,
      label: baseAccount.label,
      email: baseAccount.email,
      provider: 'gmail',
    });
    expect(persisted.emailOtpGuard).toBe(false);
    expect(persisted.formAnalysis.humanInputRequired[0].fieldId).toBe('q_screening');

    const resumed = await dbos.resumeWorkflowWithHumanInput(result.workflow.workflowId, {
      answers: [{ fieldId: 'q_screening', answer: 'I restored service and wrote the runbook.' }],
      persistApplication,
    });
    expect(resumed.error).toBeUndefined();
    expect(resumed.workflow.status).toBe('completed');
  });

  it('legacy workflow missing profileSnapshot resumes through the API without crashing', async () => {
    const workflowId = 'wf-legacy-missing-profile-snapshot';
    const file = path.join(tmpDir, 'dbos-workflows.json');
    const rows = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
    rows.push({
      workflowId,
      jobId: 'legacy-job',
      jobTitle: 'Legacy Platform Engineer',
      company: 'Acme',
      jobUrl: 'https://acme.greenhouse.io/jobs/legacy',
      jobSource: 'Direct ATS',
      jobSnapshot: {
        id: 'legacy-job',
        title: 'Legacy Platform Engineer',
        company: 'Acme',
        url: 'https://acme.greenhouse.io/jobs/legacy',
        source: 'Direct ATS',
      },
      matchScore: 80,
      accountId: 'legacy-acct',
      accountLabel: 'Legacy Account',
      mode: 'smart-auto',
      status: 'awaiting_human_input',
      steps: [],
      otpChallenge: null,
      humanInputChallenge: {
        questions: [{ fieldId: 'q_screening', label: screeningField.domLabel, kind: 'unmapped-screening-question' }],
      },
      humanInputAnswers: [],
      tailoredCoverNote: 'legacy note',
      emailOtpGuard: false,
      formAnalysis: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      // deliberately no profileSnapshot/accountSnapshot — reproduces QA-03
    });
    fs.writeFileSync(file, JSON.stringify(rows, null, 2));

    const app = createApp();
    const server: Server = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    const { port } = server.address() as AddressInfo;
    const api = `http://127.0.0.1:${port}`;
    try {
      const res = await fetch(`${api}/api/workflows/${workflowId}/human-input`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answers: [{ fieldId: 'q_screening', answer: 'Legacy-safe answer.' }] }),
      });
      const body = await res.json();
      expect(res.status).toBe(200);
      expect(body.ok).toBe(true);
      expect(body.workflow.status).toBe('completed');
      expect(body.workflow.steps.map((s: any) => s.name)).toContain('workflow_context_repaired');

      // The process/router is still alive and serving structured JSON after the malformed row.
      const health = await (await fetch(`${api}/api/health`)).json();
      expect(health.ok).toBe(true);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

describe('scoped OTP polling', () => {
  it('rejects cross-lane sender/company collisions and stale pre-checkpoint messages', async () => {
    const originalFetch = globalThis.fetch;
    (globalThis as any).fetch = async () => { throw new Error('offline for deterministic local inbox'); };
    const inbox = await email.createTempEmail({ sandbox: true });
    globalThis.fetch = originalFetch;

    const checkpoint = '2026-01-01T00:00:05.000Z';
    email.deliverLocalTestMessage(inbox.address, {
      from: 'no-reply@greenhouse-ats.acme.com',
      subject: 'Acme Careers — old verification code',
      body: 'Acme code 111111',
      otpCode: '111111',
      receivedAt: '2026-01-01T00:00:04.000Z',
    });
    email.deliverLocalTestMessage(inbox.address, {
      from: 'no-reply@lever-ats.othercorp.com',
      subject: 'OtherCorp Careers — verification code',
      body: 'OtherCorp code 222222',
      otpCode: '222222',
      receivedAt: '2026-01-01T00:00:06.000Z',
    });
    email.deliverLocalTestMessage(inbox.address, {
      from: 'no-reply@greenhouse-ats.acme.com',
      subject: 'Acme Careers — your Greenhouse verification code',
      body: 'Your Acme verification code is 333333',
      otpCode: '333333',
      receivedAt: '2026-01-01T00:00:07.000Z',
    });

    const scoped = await email.listTempEmailMessages(inbox.id, {
      portalKeyword: 'greenhouse',
      companyKeyword: 'Acme',
      notBefore: checkpoint,
    });
    expect(scoped.messages).toHaveLength(1);
    expect(scoped.messages[0].otpCode).toBe('333333');
    expect(scoped.rejectedCandidates.length).toBe(2);
    const reasons = scoped.rejectedCandidates.flatMap((m: any) => m.reasons);
    expect(reasons).toContain('received_before_fill_checkpoint');
    expect(reasons).toContain('sender_domain_mismatch');
    expect(reasons).toContain('company_keyword_missing');
  });

  it('warns when a mail.tm disposable inbox is used outside the sandbox tester', () => {
    expect(email.disposableInboxWarning('mail.tm-live', false)).toEqual({ warning: 'disposable-inbox-sandbox-only' });
    expect(email.disposableInboxWarning('mail.tm-live', true)).toEqual({});
    expect(email.disposableInboxWarning('local-test-inbox', false)).toEqual({});
  });
});

describe('domain mutex, human pacing, daily cap, and telemetry', () => {
  it('serializes two concurrent operations for the same ATS domain and exposes queue position', async () => {
    scheduler._resetSchedulerForTests();
    const events: string[] = [];
    let releaseFirst!: () => void;
    const firstStarted = new Promise<void>((resolve) => {
      void scheduler.runWithDomainMutex(
        { jobUrl: 'https://acme.myworkdayjobs.com/a', workflowId: 'wf-a' },
        async () => {
          events.push('a:start');
          resolve();
          await new Promise<void>((r) => { releaseFirst = r; });
          events.push('a:end');
        }
      );
    });
    await firstStarted;
    const second = scheduler.runWithDomainMutex(
      { jobUrl: 'https://other.myworkdayjobs.com/b', workflowId: 'wf-b' },
      async () => {
        events.push('b:start');
        events.push('b:end');
      }
    );
    await new Promise((r) => setTimeout(r, 15));
    const status = scheduler.getSchedulerStatus();
    expect(status.domains['myworkdayjobs.com'].active?.workflowId).toBe('wf-a');
    expect(status.domains['myworkdayjobs.com'].queue[0]).toMatchObject({ workflowId: 'wf-b', position: 1 });
    releaseFirst();
    await second;
    expect(events).toEqual(['a:start', 'a:end', 'b:start', 'b:end']);
  });

  it('human typing delay is randomized inside the 45-120ms policy range by default', () => {
    scheduler.saveApplyConfig({ dailyCap: 40, resetUsage: true, pacing: { minMsPerChar: 45, maxMsPerChar: 120 } });
    for (let i = 0; i < 40; i++) {
      const delay = scheduler.humanTypingDelay();
      expect(delay).toBeGreaterThanOrEqual(45);
      expect(delay).toBeLessThanOrEqual(120);
    }
  });

  it('defers workflows beyond the configured daily cap and exposes config/scheduler endpoints', async () => {
    const app = createApp();
    const server: Server = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    const { port } = server.address() as AddressInfo;
    const api = `http://127.0.0.1:${port}`;
    try {
      const put = await fetch(`${api}/api/apply/config`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dailyCap: 1, resetUsage: true }),
      });
      expect((await put.json()).ok).toBe(true);
      const res = await fetch(`${api}/api/workflows/apply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          job: { ...baseJob, id: 'daily-cap-job', url: 'https://acme.lever.co/jobs/1' },
          profile: baseProfile,
          account: baseAccount,
          mode: 'smart-auto',
          tailoredCoverNote: 'note',
        }),
      });
      const body = await res.json();
      expect(body.ok).toBe(true);
      // cap 1 — the first workflow consumes the single daily slot
      expect(body.scheduler.admission).not.toBe('deferred_daily_cap');
      const res2 = await fetch(`${api}/api/workflows/apply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          job: { ...baseJob, id: 'daily-cap-job-2', url: 'https://acme.lever.co/jobs/2' },
          profile: baseProfile,
          account: baseAccount,
          mode: 'smart-auto',
          tailoredCoverNote: 'note',
        }),
      });
      const body2 = await res2.json();
      expect(body2.ok).toBe(true);
      expect(body2.workflow.status).toBe('deferred_daily_cap');
      expect(body2.workflow.scheduledFor).toBeTruthy();
      expect(body2.scheduler.admission).toBe('deferred_daily_cap');
      const schedulerStatus = await (await fetch(`${api}/api/apply/scheduler-status`)).json();
      expect(schedulerStatus.scheduler.deferredCount).toBeGreaterThanOrEqual(1);
    } finally {
      scheduler.saveApplyConfig({ dailyCap: 40, resetUsage: true });
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('appends low-confidence mapping telemetry as JSONL and exposes automation telemetry on /api/resources', async () => {
    const before = telemetry.readTelemetryJsonl('low-confidence-mappings.jsonl').length;
    telemetry.logLowConfidenceMapping({
      fieldId: 'q_compensation_custom',
      label: 'Compensation philosophy?',
      portal: 'acme.greenhouse.io',
      jobUrl: 'https://acme.greenhouse.io/jobs/1',
      confidence: 42,
      matchedSlot: 'desiredSalary',
      method: 'hf-onnx-embedding',
    });
    const rows = telemetry.readTelemetryJsonl('low-confidence-mappings.jsonl');
    expect(rows.length).toBe(before + 1);
    expect(rows.at(-1)).toMatchObject({ event: 'low_confidence_field_mapping', fieldId: 'q_compensation_custom', confidence: 42 });

    const app = createApp();
    const server: Server = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    const { port } = server.address() as AddressInfo;
    try {
      const resources = await (await fetch(`http://127.0.0.1:${port}/api/resources`)).json();
      expect(resources.automation.lowConfidenceMappingCount).toBeGreaterThanOrEqual(rows.length);
      expect(resources.automation).toHaveProperty('perDomainMutex');
      expect(resources.automation).toHaveProperty('deferredCount');
      expect(resources.automation).toHaveProperty('awaitingHumanInputCount');
      expect(resources.stagehandStatus.lowConfidenceMappings).toBeGreaterThanOrEqual(rows.length);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
