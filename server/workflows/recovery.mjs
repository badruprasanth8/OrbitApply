// Crash-recovery helpers for durable apply workflows.
//
// The durable workflow journal survives restarts, but Chromium does not. This
// module reconstructs the browser/form context before an OTP submit: relaunch,
// navigate back to the job URL, re-attach the exact tailored resume artifact,
// and repopulate profile fields. Deterministic/test modes receive structured
// simulation logs; stagehand-live mode performs the real re-navigation when a
// model key is available.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function dataDir() {
  return process.env.ORBIT_DATA_DIR
    ? path.resolve(process.env.ORBIT_DATA_DIR)
    : path.join(__dirname, '..', '..', 'data');
}

export function tailoredPdfDir() {
  return path.join(dataDir(), 'tailored');
}

export function tailoredPdfPathForWorkflow(workflowId) {
  return path.join(tailoredPdfDir(), `${workflowId}.pdf`);
}

function escapePdfText(text) {
  return String(text ?? '').replace(/[\\()]/g, (ch) => `\\${ch}`).replace(/[^\x20-\x7e]/g, ' ').slice(0, 1400);
}

function synthesizeResumePdf({ workflowId, profile, tailoredCoverNote }) {
  const lines = [
    `OrbitApply Tailored Resume Artifact`,
    `Workflow: ${workflowId}`,
    `Candidate: ${profile?.fullName ?? 'Unknown candidate'}`,
    `Headline: ${profile?.headline ?? ''}`,
    `Email: ${profile?.email ?? ''}`,
    `Phone: ${profile?.phone ?? ''}`,
    `Location: ${profile?.location ?? ''}`,
    `Skills: ${(profile?.skills ?? []).slice(0, 14).join(', ')}`,
    `Tailored note: ${tailoredCoverNote ?? ''}`,
  ].filter(Boolean);
  const textOps = lines
    .map((line, i) => `BT /F1 ${i === 0 ? 16 : 10} Tf 48 ${780 - i * 22} Td (${escapePdfText(line)}) Tj ET`)
    .join('\n');
  const stream = `${textOps}\n`;
  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj',
    '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
    `5 0 obj << /Length ${Buffer.byteLength(stream)} >> stream\n${stream}endstream endobj`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const object of objects) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${object}\n`;
  }
  const xrefStart = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

/**
 * Persist the exact tailored resume bytes used at fill time. If the caller or
 * profile already supplies PDF bytes those win; otherwise a deterministic,
 * valid minimal PDF artifact is synthesized so crash recovery always has a
 * stable byte-for-byte file to re-attach.
 */
export function persistTailoredResumePdf({ workflowId, profile, tailoredCoverNote }) {
  fs.mkdirSync(tailoredPdfDir(), { recursive: true });
  const pdfPath = tailoredPdfPathForWorkflow(workflowId);
  const supplied = profile?.tailoredResumePdfBase64 ?? profile?.resumePdfBase64 ?? null;
  const bytes = supplied
    ? Buffer.from(String(supplied), 'base64')
    : synthesizeResumePdf({ workflowId, profile, tailoredCoverNote });
  fs.writeFileSync(pdfPath, bytes);
  return {
    pdfPath,
    pdfBase64: bytes.toString('base64'),
    byteLength: bytes.length,
    generated: !supplied,
  };
}

function liveBrowserConfigured() {
  return Boolean(
    process.env.OPENAI_API_KEY || process.env.ANTHROPIC_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY
  );
}

async function attachPdfBestEffort(page, pdfPath) {
  // Real ATSes use wildly different upload widgets. Prefer a direct file input
  // when present; otherwise ask Stagehand to attach through the visible control.
  try {
    const input = page.locator?.('input[type="file"]')?.first?.();
    if (input && (await input.count().catch(() => 0)) > 0) {
      await input.setInputFiles(pdfPath);
      return 'setInputFiles(input[type=file])';
    }
  } catch {
    // fall through to semantic act
  }
  try {
    await page.act?.(`Attach the resume PDF file located at ${pdfPath} to the resume upload field`);
    return 'act(attach_resume_pdf)';
  } catch {
    return 'attach_unavailable_nonfatal';
  }
}

/**
 * Rebuild browser/form state after a restart. Returns a serializable step-log
 * object plus a non-serializable live `session` when stagehand-live is active.
 * This function is intentionally graceful: automation failures degrade to a
 * deterministic rehydration plan rather than losing the durable workflow.
 */
export async function rehydrateWorkflowContext(workflow) {
  // A legacy/corrupted journal row must degrade to a simulated recovery plan,
  // never throw while the API is trying to resume it.
  workflow = workflow && typeof workflow === 'object' ? workflow : {};
  if (!workflow.workflowId) workflow.workflowId = `missing-workflow-${Date.now().toString(36)}`;
  const pdfPath = workflow.tailoredResumePdfPath ?? tailoredPdfPathForWorkflow(workflow.workflowId);
  let pdfStatus = fs.existsSync(pdfPath) ? 'found' : 'missing';
  if (!fs.existsSync(pdfPath)) {
    const artifact = persistTailoredResumePdf({
      workflowId: workflow.workflowId,
      profile: workflow.profileSnapshot ?? {},
      tailoredCoverNote: workflow.tailoredCoverNote ?? '',
    });
    pdfStatus = 'regenerated';
    workflow.tailoredResumePdfPath = artifact.pdfPath;
  }

  const context = {
    mode: workflow.mode ?? 'smart-auto',
    jobUrl: workflow.jobUrl ?? '',
    workflowId: workflow.workflowId,
    pdfPath: workflow.tailoredResumePdfPath ?? pdfPath,
    pdfStatus,
    rehydratedAt: new Date().toISOString(),
    actions: [],
    simulated: true,
    liveError: null,
    session: null,
  };

  const useLive = workflow.mode === 'stagehand-live' && liveBrowserConfigured() && workflow.jobUrl;
  if (!useLive) {
    context.actions = [
      'relaunch_browser(simulated)',
      `navigate(${workflow.jobUrl || 'about:blank'})`,
      `attach_tailored_resume_pdf(${context.pdfPath})`,
      'repopulate_fields_from_profile_snapshot(simulated)',
      'ready_for_email_otp_submit',
    ];
    context.simulationReason = workflow.mode === 'stagehand-live' ? 'missing live model key or job url' : 'deterministic/test mode';
    return context;
  }

  try {
    const { Stagehand } = await import('@browserbasehq/stagehand');
    const stagehand = new Stagehand({
      env: process.env.BROWSERBASE_API_KEY ? 'BROWSERBASE' : 'LOCAL',
      verbose: 0,
    });
    await stagehand.init();
    const page = stagehand.page;
    await page.goto(workflow.jobUrl, { waitUntil: 'domcontentloaded' });
    context.actions.push('relaunch_browser(live)', `navigate(${workflow.jobUrl})`);

    const attachAction = await attachPdfBestEffort(page, context.pdfPath);
    context.actions.push(attachAction);

    const p = workflow.profileSnapshot ?? {};
    try {
      await page.act(
        `Re-populate the application form with name "${p?.fullName ?? ''}", email "${p?.email ?? ''}", phone "${p?.phone ?? ''}", and the previously tailored cover note. Type at a human cadence.`
      );
      context.actions.push('act(repopulate_fields_from_profile_snapshot)');
    } catch {
      context.actions.push('act(repopulate_fields_nonfatal_failure)');
    }

    context.simulated = false;
    context.session = { stagehand, page };
    context.actions.push('ready_for_email_otp_submit');
    return context;
  } catch (err) {
    context.liveError = err instanceof Error ? err.message : String(err);
    context.actions.push(
      'relaunch_browser(live_failed)',
      `navigate(${workflow.jobUrl || 'about:blank'})`,
      `attach_tailored_resume_pdf(${context.pdfPath})`,
      'repopulate_fields_from_profile_snapshot(fallback-plan)',
      'ready_for_email_otp_submit'
    );
    return context;
  }
}

export async function closeRehydratedSession(context) {
  try {
    await context?.session?.stagehand?.close?.();
  } catch {
    // best effort only
  }
}
