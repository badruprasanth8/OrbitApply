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
  void workflowId;
  // Employer-facing layout: this PDF is what a hiring team actually opens.
  const content = [];
  const push = (text, size = 10, gap = 16) => content.push({ text: String(text ?? ''), size, gap });
  push(profile?.fullName ?? 'Candidate', 18, 26);
  if (profile?.headline) push(profile.headline, 12, 18);
  const contact = [profile?.email, profile?.phone, profile?.location].filter(Boolean).join('  |  ');
  if (contact) push(contact, 9, 20);
  if (profile?.linkedInUrl) push(profile.linkedInUrl, 9, 16);
  if (profile?.summary) {
    push('SUMMARY', 10, 14);
    for (const line of wrapText(profile.summary, 95)) push(line, 9, 13);
  }
  const roles = Array.isArray(profile?.experience) ? profile.experience : [];
  if (roles.length > 0) {
    push('EXPERIENCE', 10, 16);
    for (const role of roles) {
      const heading = [role?.role, role?.company].filter(Boolean).join(' — ');
      const dates = [role?.start, role?.end].filter(Boolean).join(' – ');
      push(heading + (dates ? '  (' + dates + ')' : ''), 10, 14);
      for (const bullet of (role?.highlights ?? role?.bullets ?? []).slice(0, 6)) {
        for (const [i, line] of wrapText(String(bullet), 92).entries()) {
          push((i === 0 ? '• ' : '  ') + line, 9, 12);
        }
      }
    }
  }
  if ((profile?.skills ?? []).length > 0) {
    push('SKILLS', 10, 16);
    for (const line of wrapText(profile.skills.join(', '), 95)) push(line, 9, 13);
  }
  if (profile?.education) {
    push('EDUCATION', 10, 16);
    for (const line of wrapText(String(profile.education), 95)) push(line, 9, 13);
  }
  if (tailoredCoverNote) {
    push('COVER NOTE', 10, 16);
    for (const line of wrapText(tailoredCoverNote, 95)) push(line, 9, 13);
  }

  // paginate at 52 lines per page
  const pages = [];
  let current = [];
  let y = 0;
  for (const item of content) {
    if (y + item.gap > 740 && current.length > 0) {
      pages.push(current);
      current = [];
      y = 0;
    }
    current.push(item);
    y += item.gap;
  }
  if (current.length > 0) pages.push(current);

  const objects = [];
  const pageRefs = [];
  // object numbering: 1 catalog, 2 pages, then per page: pageObj + contentObj, font last
  const fontObjNum = 3 + pages.length * 2;
  let nextObj = 3;
  const kids = [];
  for (const pg of pages) {
    const pageNum = nextObj++;
    const contentNum = nextObj++;
    kids.push(pageNum + ' 0 R');
    let yy = 770;
    const ops = pg.map((item) => {
      const op = 'BT /F1 ' + item.size + ' Tf 48 ' + yy + ' Td (' + escapePdfText(item.text) + ') Tj ET';
      yy -= item.gap;
      return op;
    }).join('\n');
    const stream = ops + '\n';
    objects.push({ num: pageNum, body: pageNum + ' 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ' + fontObjNum + ' 0 R >> >> /Contents ' + contentNum + ' 0 R >> endobj' });
    objects.push({ num: contentNum, body: contentNum + ' 0 obj << /Length ' + Buffer.byteLength(stream) + ' >> stream\n' + stream + 'endstream endobj' });
    pageRefs.push(pageNum);
  }
  objects.push({ num: fontObjNum, body: fontObjNum + ' 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj' });

  const totalObjs = fontObjNum;
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  const byNum = new Map(objects.map((o) => [o.num, o.body]));
  const writeObj = (num, body) => {
    offsets[num] = Buffer.byteLength(pdf);
    pdf += body + '\n';
  };
  writeObj(1, '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj');
  writeObj(2, '2 0 obj << /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + kids.length + ' >> endobj');
  for (let n = 3; n <= totalObjs; n++) writeObj(n, byNum.get(n));
  const xrefStart = Buffer.byteLength(pdf);
  pdf += 'xref\n0 ' + (totalObjs + 1) + '\n0000000000 65535 f \n';
  for (let i = 1; i <= totalObjs; i++) pdf += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  pdf += 'trailer << /Size ' + (totalObjs + 1) + ' /Root 1 0 R >>\nstartxref\n' + xrefStart + '\n%%EOF\n';
  return Buffer.from(pdf, 'utf8');
}

function wrapText(text, width) {
  const words = String(text ?? '').split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > width) {
      if (cur) lines.push(cur);
      cur = w;
    } else {
      cur = (cur + ' ' + w).trim();
    }
  }
  if (cur) lines.push(cur);
  return lines.length > 0 ? lines : [''];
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
