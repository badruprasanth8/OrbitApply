import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Isolate the workflow journal — the dev data dir carries the full production
// journal and suite-parallel runs otherwise contended on it, which made these
// timing-sensitive OTP tests flaky exactly when the journal was large.
const otpTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-otp-test-'));
process.env.ORBIT_DATA_DIR = otpTmpDir;

import {
  startDurableApplyWorkflow,
  submitOtpCodeAction,
  resendOtpAction,
  restartOtpStepAction,
  maskEmail,
} from './workflows/dbosEngine.mjs';
import { sendPortalOtp, portalJobInfo } from './test-ats/portals.mjs';
import { createTempEmail, getTempInbox } from './email/tempEmail.mjs';

beforeAll(() => {
  process.env.ORBIT_DATA_DIR = otpTmpDir;
});
afterAll(() => {
  try { fs.rmSync(otpTmpDir, { recursive: true, force: true }); } catch { /* windows locks — best effort */ }
  delete process.env.ORBIT_DATA_DIR;
});

function persistStub(args: Record<string, unknown>) {
  return { id: 'app-test', confirmationCode: 'WD-TEST1', ...args } as never;
}

async function startPausedWorkflow(email: string) {
  const job = { ...portalJobInfo('workday'), simulateOtpCheck: true };
  const result = await startDurableApplyWorkflow({
    job,
    profile: { fullName: 'OTP Tester', email, phone: '+91 98765 43210', skills: ['react'] },
    account: { id: 'temp', label: 'Temp', email },
    mode: 'smart-auto',
    emailOtpGuard: true,
    persistApplication: persistStub,
  });
  return result.workflow;
}

describe('interactive OTP state machine', () => {
  it('masks emails for display', () => {
    expect(maskEmail('rahul.sharma@gmail.com')).toBe('rahul***@gmail.com');
    expect(maskEmail('a@b.co')).toBe('a***@b.co');
  });

  it('pauses with WAITING_FOR_OTP state carrying expiry + zero resends', async () => {
    const inbox = await createTempEmail({ sandbox: true });
    sendPortalOtp('workday', inbox.address);
    const wf = await startPausedWorkflow(inbox.address);
    expect(wf.status).toBe('awaiting_email_otp');
    expect(wf.otpState.status).toBe('WAITING_FOR_OTP');
    expect(wf.otpState.resendCount).toBe(0);
    expect(wf.otpState.expiresAt).toBeGreaterThan(Date.now());
    expect(wf.otpState.maskedEmail).toContain('***@');
    expect(wf.otpState.companyName).toBe('Vercel');
  });

  it('rejects wrong codes with the portal exact error and stays durably paused', async () => {
    const inbox = await createTempEmail({ sandbox: true });
    sendPortalOtp('workday', inbox.address);
    const wf = await startPausedWorkflow(inbox.address);
    const result = await submitOtpCodeAction(wf.workflowId, { code: '000000', persistApplication: persistStub });
    expect(result.rejected).toBe(true);
    expect(result.reason).toBe('incorrect verification code');
    expect(result.workflow.status).toBe('awaiting_email_otp');
    expect(result.workflow.otpState.status).toBe('OTP_INVALID');
    expect(result.workflow.otpState.invalidReason).toBe('incorrect verification code');
    // expiry window must NOT reset on invalid submissions
    expect(result.workflow.otpState.expiresAt).toBe(wf.otpState.expiresAt);
  });

  it('resend increments the counter, resets the timer, and redelivers a fresh code', async () => {
    const inbox = await createTempEmail({ sandbox: true });
    sendPortalOtp('workday', inbox.address);
    const wf = await startPausedWorkflow(inbox.address);
    const before = getTempInbox(inbox.id).localMessages.length;
    const result = await resendOtpAction(wf.workflowId);
    expect(result.error).toBeNull();
    expect(result.resendCount).toBe(1);
    expect(result.workflow.otpState.status).toBe('WAITING_FOR_OTP');
    const after = getTempInbox(inbox.id).localMessages.length;
    expect(after).toBeGreaterThan(before);
  });

  it('enforces the 3/3 resend cap', async () => {
    const inbox = await createTempEmail({ sandbox: true });
    sendPortalOtp('workday', inbox.address);
    const wf = await startPausedWorkflow(inbox.address);
    await resendOtpAction(wf.workflowId);
    await resendOtpAction(wf.workflowId);
    await resendOtpAction(wf.workflowId);
    const fourth = await resendOtpAction(wf.workflowId);
    expect(fourth.error).toContain('resend_limit_reached');
  });

  it('restart rolls back through the fill checkpoint into a fresh OTP session', async () => {
    const inbox = await createTempEmail({ sandbox: true });
    sendPortalOtp('workday', inbox.address);
    const wf = await startPausedWorkflow(inbox.address);
    await resendOtpAction(wf.workflowId);
    const result = await restartOtpStepAction(wf.workflowId);
    expect(result.error).toBeNull();
    expect(result.workflow.status).toBe('awaiting_email_otp');
    expect(result.workflow.otpState.status).toBe('WAITING_FOR_OTP');
    expect(result.workflow.otpState.resendCount).toBe(0);
    const stepNames = result.workflow.steps.map((s: { name: string }) => s.name);
    expect(stepNames).toContain('restart_rollback_to_fill');
    expect(stepNames).toContain('otp_session_restarted');
    // the fill step ran twice: initial + rollback replay
    expect(stepNames.filter((n: string) => n === 'stagehand_fill_form').length).toBe(2);
  });

  it('accepts the correct code and completes with a persisted application', async () => {
    const inbox = await createTempEmail({ sandbox: true });
    sendPortalOtp('workday', inbox.address);
    const wf = await startPausedWorkflow(inbox.address);
    const msgs = getTempInbox(inbox.id).localMessages;
    const otp = msgs.filter((m: { otpCode?: string }) => m.otpCode).pop()?.otpCode as string;
    expect(otp).toMatch(/^\d{6}$/);
    const result = await submitOtpCodeAction(wf.workflowId, { code: otp, persistApplication: persistStub });
    expect(result.rejected ?? false).toBe(false);
    expect(result.workflow.status).toBe('completed');
    expect(result.application?.id).toBe('app-test');
  });

  it('after resend, the OLD code dies and only the NEW code verifies', async () => {
    const inbox = await createTempEmail({ sandbox: true });
    sendPortalOtp('workday', inbox.address);
    const wf = await startPausedWorkflow(inbox.address);
    const firstOtp = getTempInbox(inbox.id).localMessages.filter((m: { otpCode?: string }) => m.otpCode).pop()?.otpCode as string;
    await resendOtpAction(wf.workflowId);
    // old code now incorrect (portal rotated it)
    const stale = await submitOtpCodeAction(wf.workflowId, { code: firstOtp, persistApplication: persistStub });
    expect(stale.rejected).toBe(true);
    const freshOtp = getTempInbox(inbox.id).localMessages.filter((m: { otpCode?: string }) => m.otpCode).pop()?.otpCode as string;
    const fresh = await submitOtpCodeAction(wf.workflowId, { code: freshOtp, persistApplication: persistStub });
    expect(fresh.workflow?.status).toBe('completed');
  });
});
