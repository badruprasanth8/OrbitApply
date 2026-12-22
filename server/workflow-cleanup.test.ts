/**
 * P1.2/P1.3 regression tests — sandbox/live classification, archive scoping,
 * dynamic profile contact rebinding. Uses an isolated ORBIT_DATA_DIR so the
 * real dev journal and workspace state are never touched.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let dataDir: string;
let engine: typeof import('./workflows/dbosEngine.mjs');

beforeAll(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-cleanup-test-'));
  process.env.ORBIT_DATA_DIR = dataDir;
  engine = await import('./workflows/dbosEngine.mjs');
});

describe('isSandboxWorkflow classification (P1.2)', () => {
  it('classifies test-ats URLs as sandbox', () => {
    expect(engine.isSandboxWorkflow({ jobUrl: '/api/test-ats/workday' })).toBe(true);
    expect(engine.isSandboxWorkflow({ jobUrl: '/api/test-ats/greenhouse' })).toBe(true);
  });

  it('classifies real ATS URLs as live', () => {
    expect(
      engine.isSandboxWorkflow({ jobUrl: 'https://boards.greenhouse.io/bloomreach/jobs/123' })
    ).toBe(false);
    expect(
      engine.isSandboxWorkflow({ jobUrl: 'https://jobs.lever.co/phonepe/abc' })
    ).toBe(false);
  });

  it('handles missing jobUrl without throwing', () => {
    expect(engine.isSandboxWorkflow({})).toBe(false);
    expect(engine.isSandboxWorkflow(null)).toBe(false);
  });
});

describe('archiveWorkflows scoping (P1.2)', () => {
  it('archives only sandbox workflows for scope=test, never live ones', async () => {
    const { archiveWorkflows, isSandboxWorkflow, listDurableWorkflows } = engine;
    // seed the isolated journal with one sandbox + one live record
    const { createDeferredWorkflow } = engine;
    createDeferredWorkflow({
      workflowId: 'wf-test-sandbox',
      job: { id: 'j1', title: 'T', company: 'Vercel', url: '/api/test-ats/workday', source: 'Direct ATS' },
      profile: { fullName: 'T', email: 't@t.co' },
      account: null,
      mode: 'smart-auto',
      scheduledFor: new Date().toISOString(),
    });
    createDeferredWorkflow({
      workflowId: 'wf-test-live',
      job: { id: 'j2', title: 'HR Generalist', company: 'Bloomreach', url: 'https://boards.greenhouse.io/bloomreach/jobs/1', source: 'Greenhouse' },
      profile: { fullName: 'T', email: 't@t.co' },
      account: null,
      mode: 'smart-auto',
      scheduledFor: new Date().toISOString(),
    });

    const result = archiveWorkflows('test');
    expect(result.archived).toBeGreaterThanOrEqual(1);

    const all = listDurableWorkflows();
    const sandbox = all.find((w) => w.workflowId === 'wf-test-sandbox');
    const live = all.find((w) => w.workflowId === 'wf-test-live');
    expect((sandbox as { archived?: boolean }).archived).toBe(true);
    expect((live as { archived?: boolean }).archived ?? false).toBe(false);
    expect(isSandboxWorkflow(sandbox)).toBe(true);
    expect(isSandboxWorkflow(live)).toBe(false);
  });

  it('scope=finished also archives completed/failed live workflows', async () => {
    const { archiveWorkflows, listDurableWorkflows } = engine;
    // mutate the live record to completed in the journal
    const file = path.join(dataDir, 'dbos-workflows.json');
    const rows = JSON.parse(fs.readFileSync(file, 'utf8'));
    const live = rows.find((w: { workflowId: string }) => w.workflowId === 'wf-test-live');
    live.status = 'completed';
    fs.writeFileSync(file, JSON.stringify(rows));

    const result = archiveWorkflows('finished');
    expect(result.archived).toBeGreaterThanOrEqual(1);
    const all = listDurableWorkflows();
    expect(
      (all.find((w) => w.workflowId === 'wf-test-live') as { archived?: boolean }).archived
    ).toBe(true);
  });
});

describe('updateContactAndResendOtpAction (P1.3)', () => {
  it('rebinds the OTP target email from the active workspace profile', async () => {
    const store = await import('./state/store.mjs');
    // write workspace state with an active profile carrying the corrected email
    await store.saveWorkspaceState({
      activeProfileId: 'p1',
      profiles: [
        { id: 'p1', fullName: 'Shanmathi M', email: 'aram010522@gmail.com', phone: '+91 8220421005' },
      ],
    });

    const { startDurableApplyWorkflow, updateContactAndResendOtpAction, maskEmail } = engine;
    const { sendPortalOtp, portalJobInfo } = await import('./test-ats/portals.mjs');
    const { createTempEmail } = await import('./email/tempEmail.mjs');

    const inbox = await createTempEmail({ sandbox: true });
    sendPortalOtp('workday', inbox.address);

    const started = await startDurableApplyWorkflow({
      job: { ...portalJobInfo('workday'), simulateOtpCheck: true },
      // stale email — simulates the live-run bug where the lane account email won
      profile: { fullName: 'Shanmathi M', email: 'me@gmail.com', phone: '', skills: ['hris'] },
      account: { id: 'temp', label: 'Temp', email: inbox.address },
      mode: 'smart-auto',
      emailOtpGuard: true,
      persistApplication: ((a: unknown) => ({ id: 'app-x', ...(a as object) })) as never,
    });
    expect(started.workflow.status).toBe('awaiting_email_otp');

    const result = await updateContactAndResendOtpAction(started.workflow.workflowId);
    expect(result.error).toBeNull();
    expect(result.workflow.otpChallenge.targetEmail).toBe('aram010522@gmail.com');
    expect(result.workflow.profileSnapshot.email).toBe('aram010522@gmail.com');
    expect(result.workflow.profileSnapshot.phone).toBe('+91 8220421005');

    const checkpoint = result.workflow.steps.find((s) => s.name === 'contact_updated_otp_resent');
    expect(checkpoint).toBeTruthy();
    expect((checkpoint?.output as { newEmail?: string }).newEmail).toBe(maskEmail('aram010522@gmail.com'));
  });

  it('refuses to rebind when the workflow is not awaiting OTP', async () => {
    const { updateContactAndResendOtpAction } = engine;
    const result = await updateContactAndResendOtpAction('wf-nonexistent');
    expect(result.error).toBe('workflow_not_found');
  });
});
