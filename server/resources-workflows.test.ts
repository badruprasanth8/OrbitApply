import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createApp } from './index.mjs';
import { recommendParallelJobs } from './system/resources.mjs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

describe('recommendParallelJobs', () => {
  it('scales sensibly across hardware tiers', () => {
    const low = recommendParallelJobs({ cpuCores: 4, totalRamGb: 8, freeRamGb: 4 });
    const mid = recommendParallelJobs({ cpuCores: 8, totalRamGb: 16, freeRamGb: 9 });
    const high = recommendParallelJobs({ cpuCores: 16, totalRamGb: 32, freeRamGb: 20 });

    expect(low.recommended).toBeGreaterThanOrEqual(1);
    expect(low.recommended).toBeLessThanOrEqual(12);
    expect(mid.recommended).toBeGreaterThan(low.recommended);
    expect(high.recommended).toBeGreaterThan(mid.recommended);
    expect(high.recommended).toBeLessThanOrEqual(12);

    expect(low.tier).toBe('Eco');
    expect(['Balanced', 'Turbo']).toContain(mid.tier);
    expect(['Turbo', 'Hyper']).toContain(high.tier);

    expect(high.maxSafe).toBeGreaterThanOrEqual(high.recommended);
    expect(high.maxSafe).toBeLessThanOrEqual(16);
    expect(high.rationale).toContain('cores');
    expect(high.rationale).toContain('RAM');
  });

  it('never throttles a 32GB machine to 1 worker due to low free ram cache effects', () => {
    // 32GB total but only 2GB free (heavy OS cache) — 35% of total pool should kick in.
    const res = recommendParallelJobs({ cpuCores: 16, totalRamGb: 32, freeRamGb: 2 });
    expect(res.recommended).toBeGreaterThanOrEqual(2);
  });

  it('respects genuinely tiny machines', () => {
    const tiny = recommendParallelJobs({ cpuCores: 2, totalRamGb: 4, freeRamGb: 1 });
    expect(tiny.recommended).toBeGreaterThanOrEqual(1);
    expect(tiny.recommended).toBeLessThanOrEqual(3);
    expect(tiny.tier).toBe('Eco');
  });
});

describe('system + durable workflow api', () => {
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

  it('GET /api/system/resources returns live hardware telemetry', async () => {
    const res = await fetch(`${base}/api/system/resources`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.cpu.cores).toBeGreaterThan(0);
    expect(body.ram.totalGb).toBeGreaterThan(0);
    expect(body.recommendation.recommended).toBeGreaterThanOrEqual(1);
    expect(body.buildpack.bundler).toBe('rsbuild-rspack-rust');
    expect(body.sdks.stagehand).toBe('3.7.5');
    expect(body.sdks.dbos).toBe('5.7.0');
    expect(body.dbos.mode).toBe('dbos-local-checkpoint');
    expect(body.stagehand.sdkVersion).toBe('3.7.5');
  });

  it('durable workflow pauses at email OTP gate then resumes to completed', async () => {
    // Direct ATS job + emailOtpGuard -> deterministic OTP gate trigger
    const applyRes = await fetch(`${base}/api/workflows/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        job: {
          id: 'wf-job-1',
          title: 'Senior Software Engineer',
          company: 'Stripe',
          source: 'Direct ATS',
          url: 'https://example.com/apply',
          matchScore: 91,
        },
        profile: { fullName: 'Maya Chen', email: 'maya@example.com' },
        account: { id: 'acct-google-1', label: 'Google / Gmail', email: 'maya@gmail.com' },
        mode: 'smart-auto',
        tailoredCoverNote: 'Excited to join Stripe!',
        emailOtpGuard: true,
      }),
    });
    expect(applyRes.status).toBe(200);
    const applyBody = await applyRes.json();
    expect(applyBody.ok).toBe(true);
    expect(applyBody.application).toBeNull();
    expect(applyBody.workflow.status).toBe('awaiting_email_otp');
    expect(applyBody.workflow.workflowId).toMatch(/^dbos-wf-/);
    expect(applyBody.workflow.otpChallenge.demoCode).toMatch(/^\d{6}$/);
    // P1.3 contract: the applicant's profile email wins over the lane account email —
    // OTPs must reach the candidate's own inbox, not the automation lane identity.
    expect(applyBody.workflow.otpChallenge.targetEmail).toBe('maya@example.com');
    expect(applyBody.workflow.steps.map((s: { name: string }) => s.name)).toEqual([
      'wasm_tailor_note',
      'stagehand_fill_form',
    ]);

    const wfId = applyBody.workflow.workflowId;

    // Workflow is durably listed
    const listRes = await fetch(`${base}/api/workflows`);
    const listBody = await listRes.json();
    expect(listBody.workflows.some((w: { workflowId: string }) => w.workflowId === wfId)).toBe(true);
    expect(listBody.dbos.counts.awaitingOtp).toBeGreaterThanOrEqual(1);

    // Invalid OTP rejected
    const badVerify = await fetch(`${base}/api/workflows/${wfId}/verify-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ otpCode: '12' }),
    });
    expect(badVerify.status).toBe(400);

    // Valid OTP resumes to completed
    const verifyRes = await fetch(`${base}/api/workflows/${wfId}/verify-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ otpCode: applyBody.workflow.otpChallenge.demoCode, verifiedViaAccount: 'Google / Gmail' }),
    });
    expect(verifyRes.status).toBe(200);
    const verifyBody = await verifyRes.json();
    expect(verifyBody.ok).toBe(true);
    expect(verifyBody.workflow.status).toBe('completed');
    expect(verifyBody.application).toBeTruthy();
    expect(verifyBody.application.confirmationCode).toMatch(/^ORB-[0-9A-Z]{4}$/);
    expect(verifyBody.application.jobTitle).toBe('Senior Software Engineer');
    expect(verifyBody.workflow.steps.map((s: { name: string }) => s.name)).toContain('finalize_submission');

    // Application persisted in workspace state
    const state = await (await fetch(`${base}/api/state`)).json();
    expect(state.applications.some((a: { jobId: string }) => a.jobId === 'wf-job-1')).toBe(true);

    // Non-OTP job without guard completes inline
    const inlineRes = await fetch(`${base}/api/workflows/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        job: { id: 'wf-job-2', title: 'Frontend Engineer', company: 'Vercel', source: 'Remotive', url: 'https://x.com', matchScore: 77 },
        profile: { fullName: 'Maya Chen', email: 'maya@example.com' },
        account: { id: 'acct-google-1', label: 'Google / Gmail', email: 'maya@gmail.com' },
        mode: 'smart-auto',
        tailoredCoverNote: 'note',
        emailOtpGuard: true,
      }),
    });
    const inlineBody = await inlineRes.json();
    expect(inlineBody.workflow.status).toBe('completed');
    expect(inlineBody.application).toBeTruthy();
  }, 20000);
});
