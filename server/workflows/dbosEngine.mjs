// DBOS 5.7.0 durable workflow engine.
// Two runtime modes:
//  1. dbos-postgres: real DBOS durable execution when DBOS_SYSTEM_DATABASE_URL is set
//  2. dbos-local-checkpoint: zero-config local mode — atomic JSON checkpoints in
//     data/dbos-workflows.json so paused/interrupted workflows survive restarts.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runStagehandStep, completeStagehandOtpStep } from '../automation/stagehandRunner.mjs';
import { upsertWorkflowStep, persistApplicationSnapshot, loadWorkspaceState } from '../state/store.mjs';
import { persistTailoredResumePdf, rehydrateWorkflowContext } from './recovery.mjs';
import { storeHumanInputAnswers } from './humanInput.mjs';
import { setAwaitingHumanInputCount } from '../automation/engineStatus.mjs';
import { submitPortal, sendPortalOtp } from '../test-ats/portals.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let dbosMode = 'dbos-local-checkpoint';
let dbosReady = false;
let dbosPostgresAvailable = false;

function dataDir() {
  return process.env.ORBIT_DATA_DIR
    ? path.resolve(process.env.ORBIT_DATA_DIR)
    : path.join(__dirname, '..', '..', 'data');
}

function workflowFile() {
  return path.join(dataDir(), 'dbos-workflows.json');
}

function ensureDataDir() {
  fs.mkdirSync(dataDir(), { recursive: true });
}

function loadWorkflows() {
  ensureDataDir();
  try {
    const file = workflowFile();
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      return Array.isArray(parsed) ? parsed.filter((row) => row && typeof row === 'object') : [];
    }
  } catch {
    // corrupted — start fresh rather than losing the server
  }
  return [];
}

function sleepSync(ms) {
  const sab = new SharedArrayBuffer(4);
  const int32 = new Int32Array(sab);
  Atomics.wait(int32, 0, 0, ms);
}

function acquireWorkflowLock() {
  ensureDataDir();
  const lockFile = `${workflowFile()}.lock`;
  const started = Date.now();
  for (;;) {
    try {
      const fd = fs.openSync(lockFile, 'wx');
      return () => {
        try { fs.closeSync(fd); } catch { /* already closed */ }
        try { fs.unlinkSync(lockFile); } catch { /* another cleaner won the race */ }
      };
    } catch (err) {
      if (err?.code !== 'EEXIST') throw err;
      try {
        const stat = fs.statSync(lockFile);
        if (Date.now() - stat.mtimeMs > 10000) fs.unlinkSync(lockFile);
      } catch { /* lock disappeared */ }
      if (Date.now() - started > 12000) throw new Error('workflow journal lock timeout');
      sleepSync(4);
    }
  }
}

function isRetryableRenameError(err) {
  return ['EPERM', 'EBUSY', 'EACCES', 'ENOENT'].includes(err?.code);
}

function writeWorkflowsUnlocked(workflows) {
  ensureDataDir();
  // Unique temp name: parallel test/dev API processes may checkpoint different
  // lanes into the same data dir; a shared *.tmp path causes ENOENT rename races.
  const tmp = `${workflowFile()}.${process.pid}.${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(workflows, null, 2));

  // Windows indexing/antivirus/Electron file watchers can transiently hold the
  // destination open and make rename fail with EPERM/EBUSY. Retry briefly, then
  // use copy+unlink as a final durability fallback rather than dropping the
  // checkpoint or leaving temp-file debris behind.
  let renameError = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      fs.renameSync(tmp, workflowFile());
      return;
    } catch (err) {
      renameError = err;
      if (!isRetryableRenameError(err) || attempt === 2) break;
      sleepSync(25 * (attempt + 1));
    }
  }

  try {
    fs.copyFileSync(tmp, workflowFile());
    try { fs.unlinkSync(tmp); } catch { /* best-effort cleanup */ }
    console.warn('[dbos] workflow journal rename failed; used copy fallback:', renameError?.code ?? renameError);
    return;
  } catch (copyError) {
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch { /* best-effort cleanup */ }
    const err = copyError instanceof Error ? copyError : new Error(String(copyError));
    err.message = `workflow journal write failed (rename: ${renameError?.code ?? renameError}; copy: ${err.message})`;
    throw err;
  }
}

function cleanupOrphanedWorkflowTempFiles({ olderThanMs = 60_000 } = {}) {
  ensureDataDir();
  const base = path.basename(workflowFile());
  const cutoff = Date.now() - olderThanMs;
  let removed = 0;
  try {
    for (const entry of fs.readdirSync(dataDir(), { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      if (!entry.name.startsWith(`${base}.`) || !entry.name.endsWith('.tmp')) continue;
      const file = path.join(dataDir(), entry.name);
      try {
        const stat = fs.statSync(file);
        if (stat.mtimeMs < cutoff) {
          fs.unlinkSync(file);
          removed += 1;
        }
      } catch { /* raced with an active writer/cleaner — non-fatal */ }
    }
  } catch { /* data dir read failure is non-fatal during boot */ }
  return removed;
}

function saveWorkflows(workflows) {
  const release = acquireWorkflowLock();
  try {
    writeWorkflowsUnlocked(workflows);
  } finally {
    release();
  }
}

function upsertWorkflow(workflow) {
  const release = acquireWorkflowLock();
  try {
    // Re-read inside the cooperative cross-process lock so lanes in separate
    // API processes merge rather than clobbering each other's journal rows.
    const all = loadWorkflows();
    const idx = all.findIndex((w) => w.workflowId === workflow.workflowId);
    if (idx >= 0) all[idx] = workflow;
    else all.push(workflow);
    writeWorkflowsUnlocked(all);
  } finally {
    release();
  }
}

function checkpointStep(workflow, stepName, output) {
  if (!Array.isArray(workflow.steps)) workflow.steps = [];
  const step = { name: stepName, completedAt: new Date().toISOString(), output };
  workflow.steps.push(step);
  workflow.updatedAt = step.completedAt;
  upsertWorkflow(workflow);
  // SQLite durable step mirror. The store API is async but sync-resolving;
  // serialize output because better-sqlite3 binds primitive types only.
  void upsertWorkflowStep({
    workflowId: workflow.workflowId,
    stepName,
    status: 'completed',
    output: output == null ? null : JSON.stringify(output),
  }).catch(() => {});
}

function workflowJobSnapshot(workflow) {
  return workflow?.jobSnapshot && typeof workflow.jobSnapshot === 'object'
    ? workflow.jobSnapshot
    : {
        id: workflow?.jobId ?? '',
        title: workflow?.jobTitle ?? '',
        company: workflow?.company ?? '',
        matchScore: workflow?.matchScore ?? 0,
        source: workflow?.jobSource ?? workflow?.otpChallenge?.provider ?? 'Direct ATS',
        url: workflow?.jobUrl ?? '',
      };
}

function compactSnapshotValue(value, depth = 0) {
  if (typeof value === 'string') return value.slice(0, 4000);
  if (Array.isArray(value)) return value.slice(0, 80).map((row) => compactSnapshotValue(row, depth + 1));
  if (value && typeof value === 'object' && depth < 5) {
    return Object.fromEntries(
      Object.entries(value)
        .slice(0, 120)
        .map(([key, row]) => [key, compactSnapshotValue(row, depth + 1)])
    );
  }
  if (value && typeof value === 'object') return null;
  return value;
}

const PROFILE_SNAPSHOT_KEYS = [
  'fullName', 'email', 'phone', 'location', 'linkedInUrl', 'portfolioUrl', 'githubUrl',
  'headline', 'summary', 'yearsExperience', 'skills', 'education', 'minSalary', 'workMode',
  'humanInputMemory', 'humanInputAnswers',
];

function snapshotProfileForWorkflow(profile) {
  const source = profile && typeof profile === 'object' ? profile : {};
  const snapshot = {};
  for (const key of PROFILE_SNAPSHOT_KEYS) {
    if (source[key] !== undefined) snapshot[key] = compactSnapshotValue(source[key]);
  }
  // PDF/base64 artifacts deliberately live on disk, not in the durable JSON journal.
  return snapshot;
}

function snapshotAccountForWorkflow(account) {
  if (!account || typeof account !== 'object') return null;
  return compactSnapshotValue({
    id: account.id ?? '',
    label: account.label ?? '',
    email: account.email ?? '',
    provider: account.provider ?? '',
  });
}

function snapshotFormAnalysisForWorkflow(formAnalysis) {
  if (!formAnalysis || typeof formAnalysis !== 'object') return null;
  const copy = compactSnapshotValue(formAnalysis);
  if (!copy || typeof copy !== 'object') return null;
  // Raw DOM/HTML is not needed for resume and can be megabytes in size.
  delete copy.html;
  delete copy.rawHtml;
  delete copy.inputHtml;
  if (Array.isArray(copy.mappings)) copy.mappings = copy.mappings.slice(0, 160);
  if (Array.isArray(copy.humanInputRequired)) copy.humanInputRequired = copy.humanInputRequired.slice(0, 80);
  if (Array.isArray(copy.stagehandActionPlan)) copy.stagehandActionPlan = copy.stagehandActionPlan.slice(0, 160);
  return copy;
}

function ensureWorkflowShape(workflow) {
  if (!workflow || typeof workflow !== 'object') return workflow;
  if (!Array.isArray(workflow.steps)) workflow.steps = [];
  if (!workflow.profileSnapshot || typeof workflow.profileSnapshot !== 'object') workflow.profileSnapshot = {};
  else workflow.profileSnapshot = snapshotProfileForWorkflow(workflow.profileSnapshot);
  if (workflow.accountSnapshot && typeof workflow.accountSnapshot === 'object') {
    workflow.accountSnapshot = snapshotAccountForWorkflow(workflow.accountSnapshot);
  } else if (workflow.accountId || workflow.accountLabel) {
    workflow.accountSnapshot = snapshotAccountForWorkflow({ id: workflow.accountId, label: workflow.accountLabel });
  } else {
    workflow.accountSnapshot = null;
  }
  workflow.emailOtpGuard = Boolean(workflow.emailOtpGuard);
  workflow.formAnalysis = snapshotFormAnalysisForWorkflow(workflow.formAnalysis);
  if (!Array.isArray(workflow.humanInputAnswers)) workflow.humanInputAnswers = [];
  return workflow;
}

function workflowProfileSnapshot(workflow) {
  return workflow?.profileSnapshot && typeof workflow.profileSnapshot === 'object' ? workflow.profileSnapshot : {};
}

function workflowAccountSnapshot(workflow) {
  return workflow?.accountSnapshot && typeof workflow.accountSnapshot === 'object' ? workflow.accountSnapshot : null;
}

function normalizeLoadedWorkflowForResume(workflow) {
  if (!workflow || typeof workflow !== 'object') return workflow ?? null;
  const repairs = {
    profileSnapshot: !workflow?.profileSnapshot || typeof workflow.profileSnapshot !== 'object',
    accountSnapshot: Boolean((workflow?.accountId || workflow?.accountLabel) && (!workflow?.accountSnapshot || typeof workflow.accountSnapshot !== 'object')),
    steps: !Array.isArray(workflow?.steps),
  };
  ensureWorkflowShape(workflow);
  if (repairs.profileSnapshot || repairs.accountSnapshot || repairs.steps) {
    checkpointStep(workflow, 'workflow_context_repaired', {
      reason: 'legacy/corrupted workflow journal row missing durable resume context; repaired with safe empty fallbacks',
      repairs,
    });
  }
  return workflow;
}

async function mergeStoredHumanInputMemory(profile) {
  try {
    const state = await loadWorkspaceState();
    const activeNamed = Array.isArray(state?.profiles)
      ? state.profiles.find((p) => p?.id === (state.activeProfileId ?? state.profiles[0]?.id))
      : null;
    const memory = {
      ...(activeNamed?.profile?.humanInputMemory ?? {}),
      ...(activeNamed?.humanInputMemory ?? {}),
      ...(state?.profile?.humanInputMemory ?? {}),
      ...(profile?.humanInputMemory ?? {}),
    };
    return Object.keys(memory).length > 0 ? { ...(profile ?? {}), humanInputMemory: memory } : profile;
  } catch {
    return profile;
  }
}

/** Read the freshest contact fields (email/phone) from the active workspace profile. */
async function latestProfileContact() {
  try {
    const state = await loadWorkspaceState();
    const raw = Array.isArray(state?.profiles)
      ? state.profiles.find((p) => p?.id === (state.activeProfileId ?? state.profiles[0]?.id))
      : (state?.profile ?? null);
    // Named workspace profiles nest the resume payload under .profile — unwrap it.
    const active = raw && typeof raw === 'object' && raw.profile && typeof raw.profile === 'object' ? raw.profile : raw;
    if (!active || typeof active !== 'object') return null;
    const contact = {};
    for (const key of ['email', 'phone']) {
      if (typeof active[key] === 'string' && active[key].trim()) contact[key] = active[key].trim();
    }
    if (typeof active.fullName === 'string' && active.fullName.trim()) contact.fullName = active.fullName.trim();
    return Object.keys(contact).length > 0 ? contact : null;
  } catch {
    return null;
  }
}

/** Overlay freshest active-profile contact onto a profile object at execution time. */
async function withLatestProfileContact(profile) {
  const contact = await latestProfileContact();
  if (!contact) return profile;
  // Identity guard: only rebind when the passed profile is the active workspace
  // profile (same person) or carries no contact of its own. Overlaying a different
  // applicant's run with the active profile's email would be a cross-identity leak.
  const passedName = String(profile?.fullName ?? '').trim().toLowerCase();
  const activeName = String(contact.fullName ?? '').trim().toLowerCase();
  const samePerson = passedName && activeName && passedName === activeName;
  const anonymous = !passedName;
  if (!samePerson && !anonymous) return profile;
  const { fullName: _omit, ...contactOnly } = contact;
  return { ...(profile ?? {}), ...contactOnly };
}

function sanitizeRehydrationOutput(context) {
  if (!context) return null;
  const { session, ...serializable } = context;
  return serializable;
}

function scanOrphanedRunningWorkflows() {
  const release = acquireWorkflowLock();
  let all;
  try {
    all = loadWorkflows();
    let changed = false;
    const now = new Date().toISOString();
    for (const workflow of all) {
      if (!workflow || typeof workflow !== 'object' || workflow.status !== 'running') continue;
      if (!Array.isArray(workflow.steps)) workflow.steps = [];
      workflow.status = 'awaiting_recovery';
      workflow.recoveryRequired = true;
      workflow.updatedAt = now;
      if (!workflow.steps.some((s) => s.name === 'recovery_orphan_detected')) {
        workflow.steps.push({
          name: 'recovery_orphan_detected',
          completedAt: now,
          output: {
            reason: 'server restarted while workflow status was running; browser session is orphaned and must be rehydrated',
            previousStatus: 'running',
          },
        });
      }
      void upsertWorkflowStep({
        workflowId: workflow.workflowId,
        stepName: 'recovery_orphan_detected',
        status: 'awaiting_recovery',
        output: JSON.stringify({ previousStatus: 'running', detectedAt: now }),
      }).catch(() => {});
      changed = true;
    }
    if (changed) writeWorkflowsUnlocked(all);
  } finally {
    release();
  }
  return all.filter((w) => w.status === 'awaiting_recovery').length;
}

export async function initDbosEngine() {
  if (dbosReady) return dbosMode;
  if (process.env.DBOS_SYSTEM_DATABASE_URL) {
    try {
      const { DBOS } = await import('@dbos-inc/dbos-sdk');
      DBOS.setConfig({
        name: 'resume-scan',
        systemDatabaseUrl: process.env.DBOS_SYSTEM_DATABASE_URL,
      });
      await DBOS.launch();
      dbosMode = 'dbos-postgres';
      dbosPostgresAvailable = true;
    } catch (err) {
      console.warn('[dbos] postgres mode unavailable, falling back to local checkpoint mode:', err instanceof Error ? err.message : err);
      dbosMode = 'dbos-local-checkpoint';
    }
  }
  const removedTmp = cleanupOrphanedWorkflowTempFiles();
  if (removedTmp > 0) console.warn(`[dbos] removed ${removedTmp} orphaned workflow journal temp file(s)`);
  scanOrphanedRunningWorkflows();
  dbosReady = true;
  return dbosMode;
}

export function getDbosStatus() {
  const all = loadWorkflows();
  const awaitingHumanInput = all.filter((w) => w.status === 'awaiting_human_input').length;
  const deferred = all.filter((w) => w.status === 'deferred_daily_cap').length;
  setAwaitingHumanInputCount(awaitingHumanInput);
  return {
    sdkVersion: '5.7.0',
    mode: dbosMode,
    postgresAvailable: dbosPostgresAvailable,
    counts: {
      total: all.length,
      running: all.filter((w) => w.status === 'running').length,
      awaitingOtp: all.filter((w) => w.status === 'awaiting_email_otp').length,
      awaitingRecovery: all.filter((w) => w.status === 'awaiting_recovery').length,
      awaitingHumanInput,
      deferredDailyCap: deferred,
      completed: all.filter((w) => w.status === 'completed').length,
      failed: all.filter((w) => w.status === 'failed').length,
    },
  };
}

export function listDurableWorkflows() {
  return loadWorkflows().sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
}

export function listAwaitingHumanInputWorkflows() {
  return listDurableWorkflows().filter((w) =>
    !w.archived &&
    (w.status === 'awaiting_human_input' || w.status === 'awaiting_human_captcha' || w.status === 'awaiting_human_review')
  );
}

export function isSandboxWorkflow(w) {
  const url = String(w?.jobUrl ?? w?.jobSnapshot?.url ?? '');
  // Legacy/invalid targets: aggregator search pages and social platforms are never valid
  // direct-apply destinations � runs pointing at them are pre-DBOS test noise by construction.
  const invalidTarget = /\b(linkedin\.com\/jobs\/search|x\.com|twitter\.com)\b/.test(url);
  return url.startsWith('/api/test-ats') || url.startsWith('test-ats') || /\bexample\.(com|org|net)\b/.test(url) || invalidTarget || /sandbox/i.test(String(w?.jobSnapshot?.source ?? ''));
}

/** Archive (never delete) workflows by scope � journal rows remain auditable but leave the operational view. */
export function archiveWorkflows(scope = 'finished') {
  const workflows = loadWorkflows();
  let archived = 0;
  const now = new Date().toISOString();
  const next = workflows.map((w) => {
    if (w.archived) return w;
    const isTest = isSandboxWorkflow(w);
    const isFinished = w.status === 'completed' || w.status === 'failed';
    const isQueued = w.status === 'queued' || w.status === 'deferred' || w.scheduler === 'deferred_daily_cap';
    const match = scope === 'all' || (scope === 'test' && isTest) || (scope === 'finished' && (isFinished || isTest)) || (scope === 'queued' && isQueued);
    if (match) {
      archived += 1;
      return { ...w, archived: true, archivedAt: now };
    }
    return w;
  });
  if (archived > 0) saveWorkflows(next);
  return { archived, scope };
}

export function getDurableWorkflow(workflowId) {
  return loadWorkflows().find((w) => w.workflowId === workflowId) ?? null;
}

export function newWorkflowId() {
  return `dbos-wf-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
}

function isPlaceholderEmail(email) {
  const e = String(email ?? '').trim().toLowerCase();
  if (!e) return true;
  return e === 'me@gmail.com' || e.endsWith('@example.com') || e.endsWith('@test.com') || e.endsWith('@localhost');
}

function baseWorkflowRecord({ workflowId = newWorkflowId(), job, profile, account, mode, status = 'running' }) {
  const safeJob = job && typeof job === 'object' ? job : {};
  // Email binding invariant: an application must never pause on a placeholder inbox.
  // If the account carries no real email, bind the profile's real email instead —
  // that is the inbox the candidate actually watches.
  let boundAccount = account;
  const profileEmail = String(profile?.email ?? '').trim();
  if (profileEmail && !isPlaceholderEmail(profileEmail)) {
    if (!boundAccount || typeof boundAccount !== 'object') {
      boundAccount = { id: 'profile-bound', label: profileEmail, email: profileEmail, provider: 'profile' };
    } else if (isPlaceholderEmail(boundAccount.email)) {
      boundAccount = { ...boundAccount, email: profileEmail };
    }
  }
  account = boundAccount;
  return {
    workflowId,
    jobId: safeJob.id ?? '',
    jobTitle: safeJob.title ?? '',
    company: safeJob.company ?? '',
    jobUrl: safeJob.url ?? '',
    jobSource: safeJob.source ?? 'Direct ATS',
    jobSnapshot: compactSnapshotValue({ ...safeJob }),
    matchScore: safeJob.matchScore ?? 0,
    accountId: account?.id ?? '',
    accountLabel: account?.label ?? '',
    accountSnapshot: snapshotAccountForWorkflow(account),
    profileSnapshot: snapshotProfileForWorkflow(profile),
    emailOtpGuard: false,
    formAnalysis: null,
    mode,
    status,
    steps: [],
    otpChallenge: null,
    humanInputChallenge: null,
    humanInputAnswers: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export function createDeferredWorkflow({ workflowId = newWorkflowId(), job, profile, account, mode, scheduledFor, reason = 'daily_cap' }) {
  const workflow = baseWorkflowRecord({ workflowId, job, profile, account, mode, status: 'deferred_daily_cap' });
  workflow.deferredReason = reason;
  workflow.scheduledFor = scheduledFor;
  checkpointStep(workflow, 'daily_cap_deferred', { scheduledFor, reason });
  return workflow;
}

async function finalizeWorkflowApplication(workflow, persistApplication) {
  const application = persistApplication({
    job: workflowJobSnapshot(workflow),
    profile: workflow.profileSnapshot,
    accountId: workflow.accountId,
    accountLabel: workflow.accountLabel,
    mode: workflow.mode === 'desktop-assisted' ? 'desktop-assisted' : 'auto',
    tailoredCoverNote: workflow.tailoredCoverNote ?? '',
  });

  workflow.status = 'completed';
  workflow.applicationId = application.id;
  workflow.updatedAt = new Date().toISOString();
  checkpointStep(workflow, 'finalize_submission', {
    applicationId: application.id,
    confirmationCode: application.confirmationCode,
  });
  upsertWorkflow(workflow);

  // Infra hook: immutable terminal snapshot. Reuse the exact tailored PDF bytes
  // written at fill time whenever available.
  try {
    let pdfBase64 = null;
    if (workflow.tailoredResumePdfPath && fs.existsSync(workflow.tailoredResumePdfPath)) {
      pdfBase64 = fs.readFileSync(workflow.tailoredResumePdfPath).toString('base64');
    }
    await persistApplicationSnapshot(application, {
      pdfBase64,
      coverLetter: workflow.tailoredCoverNote ?? '',
      confirmationCode: application.confirmationCode,
    });
  } catch (err) {
    console.warn('[dbos] terminal snapshot persist failed (non-fatal):', err instanceof Error ? err.message : err);
  }
  return application;
}

// ---------- Interactive OTP state machine ----------
// States: WAITING_FOR_OTP -> (SUBMIT_CODE valid) -> completed
//         WAITING_FOR_OTP -> (SUBMIT_CODE invalid) -> OTP_INVALID -> WAITING_FOR_OTP
//         WAITING_FOR_OTP|OTP_INVALID -> (RESEND_OTP, max 3) -> WAITING_FOR_OTP (fresh timer)
//         WAITING_FOR_OTP|OTP_INVALID -> (RESTART_STEP) -> rollback to fill checkpoint -> WAITING_FOR_OTP

const OTP_TTL_MS = 180_000;
const OTP_MAX_RESENDS = 3;

export function maskEmail(email) {
  const e = String(email ?? '');
  const at = e.indexOf('@');
  if (at < 0) return e ? e.slice(0, 1) + '***' : '';
  return e.slice(0, Math.min(5, Math.max(1, at))) + '***' + e.slice(at);
}

function sandboxPortalKeyForWorkflow(workflow) {
  const url = workflow?.jobSnapshot?.url ?? workflow?.jobUrl ?? '';
  const m = String(url).match(/\/api\/test-ats\/([a-z]+)/);
  return m ? m[1] : null;
}

function buildOtpState(workflow, { status = 'WAITING_FOR_OTP', invalidReason = null, resendCount = 0 } = {}) {
  const now = Date.now();
  return {
    status,
    companyName: workflow.company ?? workflow.jobSnapshot?.company ?? '',
    portalFamily: workflow.jobSource ?? workflow.otpChallenge?.provider ?? 'Direct ATS',
    maskedEmail: maskEmail(workflow.otpChallenge?.targetEmail ?? workflow.accountSnapshot?.email ?? workflow.profileSnapshot?.email ?? ''),
    expiresAt: now + OTP_TTL_MS,
    pausedAt: now,
    resendCount,
    invalidReason,
  };
}

/**
 * Verify an OTP code against the strongest available source of truth:
 *  - sandbox test-ats portals: the real portal OTP store (exact error text returned)
 *  - demo mode: the challenge's demoCode
 * Returns { ok, error } — error is the portal's exact rejection message.
 */
function verifyOtpCode(workflow, code) {
  const portal = sandboxPortalKeyForWorkflow(workflow);
  const email = workflow.otpChallenge?.targetEmail ?? workflow.accountSnapshot?.email ?? workflow.profileSnapshot?.email ?? '';
  if (portal) {
    const result = submitPortal(portal, { email, otpCode: code, verifyOnly: true });
    if (result.ok) return { ok: true, portal };
    return { ok: false, error: result.error ?? 'incorrect verification code', portal };
  }
  const expected = workflow.otpChallenge?.demoCode;
  if (expected) {
    return String(code).trim() === String(expected)
      ? { ok: true, portal: null }
      : { ok: false, error: 'incorrect verification code', portal: null };
  }
  // No verifiable source — accept structurally valid codes (live browser path inspects banners).
  return { ok: true, portal: null };
}

/** Regenerate + redeliver the OTP through the strongest available channel. */
function redeliverOtp(workflow) {
  const portal = sandboxPortalKeyForWorkflow(workflow);
  const email = workflow.otpChallenge?.targetEmail ?? workflow.accountSnapshot?.email ?? workflow.profileSnapshot?.email ?? '';
  if (portal && email) {
    const r = sendPortalOtp(portal, email);
    return { delivered: Boolean(r.ok), portal };
  }
  // demo path: rotate the demo code so expired codes genuinely stop working
  const fresh = String(Math.floor(100000 + Math.random() * 900000));
  workflow.otpChallenge = { ...(workflow.otpChallenge ?? {}), demoCode: fresh };
  return { delivered: true, portal: null };
}

/**
 * SUBMIT_CODE — verify and either complete the workflow or bounce back to OTP_INVALID.
 */
export async function submitOtpCodeAction(workflowId, { code, persistApplication }) {
  await initDbosEngine();
  const workflow = normalizeLoadedWorkflowForResume(getDurableWorkflow(workflowId));
  if (!workflow) return { error: 'workflow_not_found', workflow: null, application: null };
  if (workflow.status !== 'awaiting_email_otp' && !(workflow.status === 'awaiting_recovery' && workflow.otpChallenge)) {
    return { error: 'workflow_not_awaiting_otp (status=' + workflow.status + ')', workflow, application: null };
  }
  if (!code || String(code).trim().length < 4) {
    return { error: 'invalid_otp — code must be at least 4 characters', workflow, application: null };
  }

  const check = verifyOtpCode(workflow, String(code).trim());
  if (!check.ok) {
    // keep workflow durably paused — user may retry, resend, or restart
    const prior = workflow.otpState;
    workflow.otpState = buildOtpState(workflow, {
      status: 'OTP_INVALID',
      invalidReason: check.error,
      resendCount: prior?.resendCount ?? 0,
    });
    // invalid submissions do NOT reset the expiry window — the original code is still ticking
    if (prior?.expiresAt) workflow.otpState.expiresAt = prior.expiresAt;
    if (prior?.pausedAt) workflow.otpState.pausedAt = prior.pausedAt;
    workflow.updatedAt = new Date().toISOString();
    checkpointStep(workflow, 'otp_rejected', { reason: check.error });
    upsertWorkflow(workflow);
    return { error: null, rejected: true, reason: check.error, workflow, application: null };
  }

  // accepted — run the standard resume pipeline
  return resumeWorkflowWithEmailOtp(workflowId, { otpCode: String(code).trim(), persistApplication });
}

/**
 * RESEND_OTP — max 3 resends, resets the expiry window and invalidates older emails.
 */
export async function resendOtpAction(workflowId) {
  await initDbosEngine();
  const workflow = normalizeLoadedWorkflowForResume(getDurableWorkflow(workflowId));
  if (!workflow) return { error: 'workflow_not_found', workflow: null };
  if (workflow.status !== 'awaiting_email_otp') {
    return { error: 'workflow_not_awaiting_otp (status=' + workflow.status + ')', workflow: null };
  }
  const count = workflow.otpState?.resendCount ?? 0;
  if (count >= OTP_MAX_RESENDS) {
    return { error: 'resend_limit_reached (3/3) — use Restart Process for a fresh OTP session', workflow };
  }
  const delivery = redeliverOtp(workflow);
  workflow.otpState = buildOtpState(workflow, { resendCount: count + 1 });
  workflow.updatedAt = new Date().toISOString();
  checkpointStep(workflow, 'otp_resent', {
    resendCount: count + 1,
    maxResends: OTP_MAX_RESENDS,
    delivered: delivery.delivered,
    portal: delivery.portal ?? 'demo',
    note: 'pausedAt reset — OTP emails predating this checkpoint are ignored by scoped polling',
  });
  upsertWorkflow(workflow);
  return { error: null, workflow, resendCount: count + 1 };
}

/**
 * UPDATE_CONTACT � user edited their profile email/phone mid-run: rebind the
 * durable snapshot to the active profile's freshest contact, retarget the OTP
 * challenge, and redeliver a fresh code to the new inbox.
 */
export async function updateContactAndResendOtpAction(workflowId) {
  await initDbosEngine();
  const workflow = normalizeLoadedWorkflowForResume(getDurableWorkflow(workflowId));
  if (!workflow) return { error: 'workflow_not_found', workflow: null };
  if (workflow.status !== 'awaiting_email_otp') {
    return { error: 'workflow_not_awaiting_otp (status=' + workflow.status + ')', workflow: null };
  }
  const contact = await latestProfileContact();
  if (!contact?.email) return { error: 'active_profile_has_no_email', workflow: null };
  const previousEmail = workflow.otpChallenge?.targetEmail ?? workflow.profileSnapshot?.email ?? '';
  workflow.profileSnapshot = { ...(workflow.profileSnapshot ?? {}), ...contact };
  if (workflow.otpChallenge && typeof workflow.otpChallenge === 'object') {
    workflow.otpChallenge = { ...workflow.otpChallenge, targetEmail: contact.email };
  } else {
    workflow.otpChallenge = { targetEmail: contact.email };
  }
  const delivery = redeliverOtp(workflow);
  workflow.otpState = buildOtpState(workflow, { resendCount: 0 });
  workflow.updatedAt = new Date().toISOString();
  checkpointStep(workflow, 'contact_updated_otp_resent', {
    previousEmail: maskEmail(previousEmail),
    newEmail: maskEmail(contact.email),
    delivered: delivery.delivered,
    note: 'profile contact rebound at execution time � resend counter reset for the new inbox session',
  });
  upsertWorkflow(workflow);
  return { error: null, workflow };
}

/**
 * RESTART_STEP — roll execution back to the form-fill checkpoint: close stale browser
 * state, re-run the fill step from the durably stored form analysis, and mint a fresh
 * OTP session from scratch.
 */
export async function restartOtpStepAction(workflowId) {
  await initDbosEngine();
  const workflow = normalizeLoadedWorkflowForResume(getDurableWorkflow(workflowId));
  if (!workflow) return { error: 'workflow_not_found', workflow: null };
  if (workflow.status !== 'awaiting_email_otp' && workflow.status !== 'awaiting_recovery') {
    return { error: 'workflow_not_restartable (status=' + workflow.status + ')', workflow: null };
  }

  checkpointStep(workflow, 'restart_rollback_to_fill', {
    fromStatus: workflow.status,
    note: 'stale browser page discarded — rolling back to checkpoint #3 (navigate + upload + fill)',
  });

  // re-run the fill step with durable context (checkpoint #3 equivalent)
  // Dynamic binding: pull the freshest email/phone from the active profile so
  // mid-run profile edits take effect on restart.
  workflow.profileSnapshot = { ...(workflow.profileSnapshot ?? {}), ...((await latestProfileContact()) ?? {}) };
  const shResult = await runStagehandStep({
    job: workflowJobSnapshot(workflow),
    profile: workflow.profileSnapshot,
    account: workflow.accountSnapshot,
    tailoredCoverNote: workflow.tailoredCoverNote,
    mode: workflow.mode,
    emailOtpGuard: workflow.emailOtpGuard,
    formAnalysis: workflow.formAnalysis,
    tailoredResumePdfPath: workflow.tailoredResumePdfPath,
    workflowId: workflow.workflowId,
  });
  checkpointStep(workflow, 'stagehand_fill_form', {
    mode: shResult.mode,
    actions: shResult.actions,
    needsEmailVerification: shResult.needsEmailVerification,
    restarted: true,
  });

  // fresh OTP session: rotate/redeliver the code so the expired session is dead
  redeliverOtp(workflow);
  workflow.status = 'awaiting_email_otp';
  workflow.otpState = buildOtpState(workflow, { resendCount: 0 });
  workflow.updatedAt = new Date().toISOString();
  checkpointStep(workflow, 'otp_session_restarted', { note: 'fresh WAITING_FOR_OTP — resend counter reset to 0/3' });
  upsertWorkflow(workflow);
  return { error: null, workflow };
}

export async function startDurableApplyWorkflow({
  job,
  profile,
  account,
  mode,
  tailoredCoverNote,
  emailOtpGuard,
  persistApplication,
  formAnalysis,
  fields,
  html,
  humanInputAnswers,
  workflowId: providedWorkflowId,
}) {
  await initDbosEngine();
  profile = await mergeStoredHumanInputMemory(profile);
  profile = await withLatestProfileContact(profile);

  const workflowId = providedWorkflowId ?? newWorkflowId();
  const workflow = baseWorkflowRecord({ workflowId, job, profile, account, mode });
  workflow.tailoredCoverNote = tailoredCoverNote ?? '';
  workflow.emailOtpGuard = Boolean(emailOtpGuard);
  workflow.formAnalysis = snapshotFormAnalysisForWorkflow(formAnalysis);
  // The initial upsert is the pre-first-step durable checkpoint: every resume
  // path (human-input, OTP, crash rehydration) must have complete trimmed
  // profile/account/job context even if the process dies immediately after it.
  upsertWorkflow(workflow);

  // Step 1: wasm_tailor_note
  checkpointStep(workflow, 'wasm_tailor_note', {
    noteChars: (tailoredCoverNote ?? '').length,
    engine: 'assemblyscript-wasm',
  });

  // Step 2 artifact: persist the exact tailored resume PDF bytes at fill time.
  const artifact = persistTailoredResumePdf({ workflowId, profile, tailoredCoverNote });
  workflow.tailoredResumePdfPath = artifact.pdfPath;
  upsertWorkflow(workflow);

  // Step 2: stagehand_fill_form
  const shResult = await runStagehandStep({
    job,
    profile,
    account,
    tailoredCoverNote,
    mode,
    emailOtpGuard,
    formAnalysis,
    fields,
    html,
    humanInputAnswers,
    tailoredResumePdfPath: artifact.pdfPath,
    workflowId,
  });
  if (!workflow.formAnalysis && shResult.formAnalysis) {
    workflow.formAnalysis = snapshotFormAnalysisForWorkflow(shResult.formAnalysis);
  }
  checkpointStep(workflow, 'stagehand_fill_form', {
    mode: shResult.mode,
    actions: shResult.actions,
    needsEmailVerification: shResult.needsEmailVerification,
    needsHumanInput: Boolean(shResult.needsHumanInput),
    tailoredResumePdfPath: artifact.pdfPath,
    tailoredResumePdfBytes: artifact.byteLength,
  });

  if (shResult.needsHumanInput && shResult.humanInputChallenge) {
    // ONNX screening memory bank: auto-answer any question matching a saved answer
    // at cosine >= 0.84 before ever surfacing a human pause.
    const questions = shResult.humanInputChallenge.questions ?? [];
    const autoAnswers = [];
    const unresolved = [];
    try {
      const { lookupAnswer } = await import('../services/qaMemoryBank.mjs');
      for (const q of questions) {
        const hit = await lookupAnswer(q.label ?? q.fieldId ?? '');
        if (hit.matched) {
          autoAnswers.push({ fieldId: q.fieldId, label: q.label, answer: hit.answer, autoFilled: true, similarity: hit.similarity });
        } else {
          unresolved.push(q);
        }
      }
    } catch {
      unresolved.push(...questions.filter((q) => !autoAnswers.some((a) => a.fieldId === q.fieldId)));
    }

    if (autoAnswers.length > 0) {
      checkpointStep(workflow, 'qa_memory_autofill', {
        autoAnswered: autoAnswers.length,
        unresolvedCount: unresolved.length,
        similarities: autoAnswers.map((a) => Math.round((a.similarity ?? 0) * 100) / 100),
      });
    }

    if (unresolved.length === 0 && autoAnswers.length > 0) {
      // Full coverage — never pause: continue the workflow exactly as if a human answered.
      return continueWorkflowWithAnswers(workflow, autoAnswers, { persistApplication, autoFilled: true });
    }

    if (autoAnswers.length > 0) {
      // Partial coverage — bank answers ride along so they are not re-asked.
      workflow.humanInputAnswers = autoAnswers;
      workflow.humanInputChallenge = { ...shResult.humanInputChallenge, questions: unresolved };
    } else {
      workflow.humanInputChallenge = shResult.humanInputChallenge;
    }
    workflow.status = 'awaiting_human_input';
    workflow.updatedAt = new Date().toISOString();
    checkpointStep(workflow, 'human_input_required', {
      questionCount: (workflow.humanInputChallenge.questions ?? []).length,
      fields: (workflow.humanInputChallenge.questions ?? []).map((q) => q.fieldId),
      autoAnsweredByMemoryBank: autoAnswers.length,
    });
    upsertWorkflow(workflow);
    return { workflow, application: null };
  }

  if (shResult.needsEmailVerification && shResult.otpChallenge) {
    workflow.status = 'awaiting_email_otp';
    workflow.otpChallenge = shResult.otpChallenge;
    workflow.otpState = buildOtpState(workflow);
    workflow.tailoredCoverNote = tailoredCoverNote ?? '';
    workflow.updatedAt = new Date().toISOString();
    upsertWorkflow(workflow);
    return { workflow, application: null };
  }

  // Honesty gate — a workflow may only finalize on positive submission evidence:
  // the executor detected the portal's success confirmation, or this is a sandbox
  // portal the test harness itself verifies. A deterministic plan, a captcha
  // timeout, or any unverified outcome must NEVER write an application row —
  // it pauses for the human instead. This is the invariant that keeps the
  // application ledger truthful.
  const sandboxPortal = Boolean(sandboxPortalKeyForWorkflow(workflow));
  const hasSubmitEvidence = shResult.submitted === true || sandboxPortal;
  if (!hasSubmitEvidence) {
    workflow.status = shResult.captchaDetected ? 'awaiting_human_captcha' : 'awaiting_human_review';
    workflow.captchaDetected = Boolean(shResult.captchaDetected);
    workflow.updatedAt = new Date().toISOString();
    checkpointStep(workflow, 'submission_unverified_pause', {
      captchaDetected: Boolean(shResult.captchaDetected),
      executorMode: shResult.mode ?? null,
      reason: shResult.captchaDetected
        ? 'captcha-presented-not-solved-within-window'
        : 'no-positive-submit-evidence — execution did not reach a verified confirmation',
    });
    upsertWorkflow(workflow);
    return { workflow, application: null };
  }

  // Step 3: finalize_submission
  const application = await finalizeWorkflowApplication(workflow, persistApplication);
  return { workflow, application };
}

// resolve a human-review/captcha pause by explicit user attestation (#371):
// the workflow paused because the portal demanded a human; the user finished
// (or chose not to) in their own browser. both outcomes are attestations —
// recorded as checkpoints, never fabricated as portal evidence. without this
// the banner was a dead-end: the workflow surfaced forever with no close-out.
export async function resolveExternalWorkflow(workflowId, { outcome, persistApplicationFn }) {
  await initDbosEngine();
  const workflow = normalizeLoadedWorkflowForResume(getDurableWorkflow(workflowId));
  if (!workflow) {
    return { error: 'workflow_not_found', workflow: null };
  }
  if (workflow.status !== 'awaiting_human_review' && workflow.status !== 'awaiting_human_captcha') {
    return { error: `workflow_not_awaiting_review (status=${workflow.status})`, workflow };
  }
  if (outcome !== 'submitted' && outcome !== 'abandoned') {
    return { error: 'outcome must be submitted or abandoned', workflow };
  }
  workflow.status = outcome === 'submitted' ? 'completed' : 'failed';
  workflow.updatedAt = new Date().toISOString();
  checkpointStep(workflow, 'external_resolution', {
    outcome,
    attestation: outcome === 'submitted'
      ? 'user attested they completed the submission in their own browser — not portal-verified evidence'
      : 'user chose to abandon the application after review',
  });
  upsertWorkflow(workflow);
  // the tracker must reflect what the user attested — a workflow closed as
  // submitted without a ledger row leaves the funnel lying (the apply
  // 'happened' nowhere). profile/account ride the workflow snapshots, so
  // the row matches what the apply itself would have written. failures are
  // advisory: the attestation already landed in the checkpoint either way.
  let application = null;
  if (outcome === 'submitted' && typeof persistApplicationFn === 'function') {
    try {
      application = persistApplicationFn({
        job: workflowJobSnapshot(workflow),
        profile: workflow.profileSnapshot ?? {},
        accountId: workflow.accountId ?? '',
        accountLabel: workflow.accountLabel ?? '',
        mode: 'manual',
      });
    } catch { /* ledger write is best-effort — never blocks the resolution */ }
  }
  return { workflow, application };
}

export async function resumeWorkflowWithEmailOtp(workflowId, { otpCode, verifiedViaAccount, persistApplication }) {
  await initDbosEngine();

  const workflow = normalizeLoadedWorkflowForResume(getDurableWorkflow(workflowId));
  if (!workflow) {
    return { error: 'workflow_not_found', workflow: null, application: null };
  }
  const canResume = workflow.status === 'awaiting_email_otp' || (workflow.status === 'awaiting_recovery' && workflow.otpChallenge);
  if (!canResume) {
    return { error: `workflow_not_awaiting_otp (status=${workflow.status})`, workflow, application: null };
  }
  if (!otpCode || String(otpCode).trim().length < 4) {
    return { error: 'invalid_otp — code must be at least 4 characters', workflow, application: null };
  }

  workflow.status = 'running';
  checkpointStep(workflow, 'email_otp_received', {
    verifiedViaAccount: verifiedViaAccount ?? workflow.accountLabel,
    codeLength: String(otpCode).length,
  });

  // Browser sessions are ephemeral. Rehydrate before OTP submission even in
  // deterministic mode so the recovery step ordering is explicit and auditable.
  const rehydrationContext = await rehydrateWorkflowContext(workflow);
  workflow.tailoredResumePdfPath = rehydrationContext.pdfPath;
  checkpointStep(workflow, 'rehydrate_workflow_context', sanitizeRehydrationOutput(rehydrationContext));

  const otpResult = await completeStagehandOtpStep({
    job: workflowJobSnapshot(workflow),
    otpCode: String(otpCode).trim(),
    workflowId,
    rehydrationContext,
  });
  checkpointStep(workflow, 'stagehand_otp_submit', otpResult);

  // Same honesty invariant as the primary path: OTP completion only finalizes
  // when the verification was real — sandbox portals verify against their own
  // store, live sessions report actual submission. A demo-shaped code against
  // a non-portal URL is not evidence and must never book an application.
  const sandboxPortal = Boolean(sandboxPortalKeyForWorkflow(workflow));
  const liveVerified = otpResult.mode === 'otp-submit-live-rehydrated' && otpResult.otpAccepted;
  if (!sandboxPortal && !liveVerified) {
    workflow.status = 'awaiting_human_review';
    workflow.updatedAt = new Date().toISOString();
    checkpointStep(workflow, 'submission_unverified_pause', {
      executorMode: otpResult.mode ?? null,
      reason: 'otp-accepted-structurally-but-no-portal-verified-confirmation',
    });
    upsertWorkflow(workflow);
    return { workflow, application: null };
  }

  const application = await finalizeWorkflowApplication(workflow, persistApplication);
  return { workflow, application };
}

/**
 * Shared continuation: re-run the portal fill with human (or ONNX memory-bank
 * auto-filled) answers and finish the workflow. Extracted so the memory-bank
 * auto-fill path never has to surface a pause when every question is covered.
 */
async function continueWorkflowWithAnswers(workflow, answers, { persistApplication, autoFilled = false }) {
  if (!autoFilled) {
    // Persist answers as durable evidence before resuming. This makes memory
    // reuse available even if the process crashes immediately after this step.
    await storeHumanInputAnswers({ answers }, { challenge: workflow.humanInputChallenge, source: `workflow:${workflow.id ?? 'unknown'}` });
  }

  workflow.status = 'running';
  workflow.humanInputAnswers = [...(workflow.humanInputAnswers ?? []).filter((a) => a.autoFilled && !answers.some((x) => x.fieldId === a.fieldId)), ...answers];
  checkpointStep(workflow, autoFilled ? 'qa_memory_autofill_resume' : 'human_input_received', {
    answerCount: answers.length,
    fieldIds: answers.map((a) => a.fieldId).filter(Boolean),
    autoFilled,
  });

  const job = workflowJobSnapshot(workflow);
  const shResult = await runStagehandStep({
    job,
    profile: workflowProfileSnapshot(workflow),
    account: workflowAccountSnapshot(workflow),
    tailoredCoverNote: workflow.tailoredCoverNote ?? '',
    mode: workflow.mode,
    emailOtpGuard: workflow.emailOtpGuard,
    formAnalysis: workflow.formAnalysis,
    humanInputAnswers: answers,
    skipHumanInputGate: true,
    tailoredResumePdfPath: workflow.tailoredResumePdfPath ?? null,
    workflowId: workflow.workflowId,
  });
  checkpointStep(workflow, 'stagehand_fill_form_after_human_input', {
    mode: shResult.mode,
    actions: shResult.actions,
    needsEmailVerification: shResult.needsEmailVerification,
  });

  if (shResult.needsEmailVerification && shResult.otpChallenge) {
    workflow.status = 'awaiting_email_otp';
    workflow.otpChallenge = shResult.otpChallenge;
    workflow.updatedAt = new Date().toISOString();
    upsertWorkflow(workflow);
    return { workflow, application: null };
  }

  const application = await finalizeWorkflowApplication(workflow, persistApplication);
  return { workflow, application };
}

export async function resumeWorkflowWithHumanInput(workflowId, { answers, persistApplication }) {
  await initDbosEngine();

  const workflow = normalizeLoadedWorkflowForResume(getDurableWorkflow(workflowId));
  if (!workflow) {
    return { error: 'workflow_not_found', workflow: null, application: null };
  }
  if (workflow.status !== 'awaiting_human_input') {
    return { error: `workflow_not_awaiting_human_input (status=${workflow.status})`, workflow, application: null };
  }
  if (!Array.isArray(answers) || answers.length === 0) {
    return { error: 'answers_required', workflow, application: null };
  }
  return continueWorkflowWithAnswers(workflow, answers, { persistApplication });
}

/** Test support: reset runtime flags; does not delete durable workflow files. */
export function _resetDbosEngineForTests() {
  dbosReady = false;
  dbosMode = 'dbos-local-checkpoint';
  dbosPostgresAvailable = false;
}
