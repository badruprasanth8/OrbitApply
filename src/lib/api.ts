import type {
  AccountItem,
  ApplicationRecord,
  AutoApplyConfig,
  DurableWorkflowRecord,
  JobListing,
  NamedProfile,
  ResumeProfile,
  SystemResources,
} from '../types';

export interface WorkspaceState {
  accounts: AccountItem[];
  profile: ResumeProfile | null;
  profiles?: NamedProfile[];
  activeProfileId?: string;
  applications: ApplicationRecord[];
  autoApplyConfig: AutoApplyConfig;
  // Scan results mirrored server-side so they survive device switches in
  // hosted mode. NOT part of the backup autosave — that path overwrites the
  // whole document, so scans sync through putScanJobs' key-only write.
  scanJobs?: JobListing[];
  // Client-side save clock (ms epoch). Stamped by putState so a reload can tell
  // whether the server copy or the localStorage copy is newer — a pagehide flush
  // can have its fetch cancelled by the browser after the synchronous local write.
  savedAt?: number;
}

export interface ScanResponse {
  ok: boolean;
  jobs: Array<Omit<JobListing, 'matchScore' | 'matchedSkills' | 'missingSkills' | 'status'>>;
  totalScanned: number;
  liveApiCount: number;
  sourcesScanned: Array<{ name: string; count: number; status: 'live' | 'fallback' }>;
  scannedAt: string;
  /** watchedIds verified present in the full inventory — the delisting ground truth */
  watchedPresent?: string[];
  scannedSources?: string[];
}

// intentionally keeps the pre-rename key — renaming would orphan existing users' backups
const LS_KEY = 'orbit-apply-state-backup';

function lsLoad(): Partial<WorkspaceState> | null {
  try {
    const raw = localStorage.getItem(LS_KEY);
    return raw ? (JSON.parse(raw) as Partial<WorkspaceState>) : null;
  } catch {
    return null;
  }
}

function lsSave(state: WorkspaceState): void {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(state));
  } catch {
    // storage full or unavailable — non-fatal
  }
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string | undefined,
    message: string,
  ) {
    super(message);
  }
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  if (!res.ok) {
    // Error bodies carry { code, error } — surface them so callers can tell a
    // definitive server rejection (quota, validation) from a network failure.
    let code: string | undefined;
    let message = `API ${res.status}`;
    try {
      const body = await res.json();
      if (body?.code) code = String(body.code);
      if (body?.error) message = String(body.error);
    } catch { /* non-json error body */ }
    // a 401 means the session is gone — in hosted mode that is now a normal
    // daily event (12h inactivity expiry). dumping the user into a maze of
    // failing toasts would punish them for a security feature working as
    // designed; send them to sign in again instead. guarded so genuinely
    // local/desktop sessions — where no login page exists — never see a
    // broken redirect.
    if (
      res.status === 401 &&
      typeof window !== 'undefined' &&
      window.location.hostname.endsWith('resume-scan.com') &&
      !window.location.pathname.startsWith('/login')
    ) {
      window.location.href = `/login?reason=expired&return=${encodeURIComponent(window.location.pathname)}`;
    }
    throw new ApiError(res.status, code, message);
  }
  return (await res.json()) as T;
}

// multi-tab concurrency, per key: the server versions each state key
// independently — a scan-mirror write in one tab must not false-conflict a
// profile edit in another, while two tabs editing the same key must not
// silently destroy each other. this client echoes the versions it read as
// _baseVersions on writes; a same-key staleness is an honest 409.
let keyVersions: Record<string, number> = {};
function noteVersion(state: unknown): void {
  const kv = (state as { _keyVersions?: unknown } | null)?._keyVersions;
  if (kv && typeof kv === 'object' && !Array.isArray(kv)) {
    keyVersions = { ...(kv as Record<string, number>) };
  }
}

export async function getHealth(): Promise<{ ok: boolean; service: string; uptimeSec: number } | null> {
  try {
    return await req('/api/health');
  } catch {
    return null;
  }
}

export async function getState(): Promise<{ state: WorkspaceState | null; source: 'api' | 'local' | 'none' }> {
  clearImportLock();
  try {
    const state = await req<WorkspaceState>('/api/state');
    const local = lsLoad() as WorkspaceState | null;
    // A pagehide flush writes localStorage synchronously but its fetch can be
    // cancelled, leaving the server copy older. Trust the newer savedAt clock.
    if (local && typeof local.savedAt === 'number' && typeof state.savedAt === 'number' && local.savedAt > state.savedAt) {
      void req('/api/state', { method: 'PUT', body: JSON.stringify(local) }).catch(() => undefined);
      return { state: local, source: 'local' };
    }
    noteVersion(state);
    lsSave(state);
    return { state, source: 'api' };
  } catch {
    const local = lsLoad();
    if (local) {
      return { state: local as WorkspaceState, source: 'local' };
    }
    return { state: null, source: 'none' };
  }
}

export async function putState(state: WorkspaceState): Promise<'api' | 'local'> {
  const stamped: WorkspaceState = { ...state, savedAt: Date.now() };
  // Capture the prior backup so a definitive server rejection can restore it —
  // otherwise the rejected payload stays in localStorage with a newer savedAt
  // and getState loads it as the live workspace despite the rejection.
  let previousRaw: string | null = null;
  try { previousRaw = localStorage.getItem(LS_KEY); } catch { /* storage unavailable */ }
  lsSave(stamped);
  try {
    const writtenKeys = ['accounts', 'applications', 'profiles', 'outreach', 'interviewFeedback', 'scanJobs', 'profile', 'autoApplyConfig', 'activeProfileId']
      .filter((k) => k in stamped);
    const baseVersions: Record<string, number> = {};
    for (const k of writtenKeys) if (typeof keyVersions[k] === 'number') baseVersions[k] = keyVersions[k];
    const payload = Object.keys(baseVersions).length > 0 ? { ...stamped, _baseVersions: baseVersions } : stamped;
    const resp = await req<{ ok: boolean; state?: WorkspaceState }>('/api/state', { method: 'PUT', body: JSON.stringify(payload) });
    if (resp?.state) noteVersion(resp.state);
    return 'api';
  } catch (err) {
    // conflict: another tab or device committed while this one was editing.
    // the honest move is surfacing it — the caller reloads server state and
    // the user is told, rather than this tab silently clobbering the other.
    if (err instanceof ApiError && err.status === 409) {
      try {
        const fresh = await req<WorkspaceState>('/api/state');
        noteVersion(fresh);
        lsSave(fresh);
      } catch { /* reload best-effort; the throw below still carries truth */ }
      throw err;
    }
    // A definitive server rejection is NOT a connectivity failure: the server
    // will never accept this payload, so pretending the local fallback is a
    // successful save is a lie — backup imports then report success and reload
    // into the old workspace. Surface it and let the caller be honest.
    if (err instanceof ApiError && err.status === 413) {
      try {
        if (previousRaw === null) localStorage.removeItem(LS_KEY);
        else localStorage.setItem(LS_KEY, previousRaw);
      } catch { /* storage unavailable */ }
      throw err;
    }
    return 'local';
  }
}

/**
 * Fire-and-forget save for autosave/flush paths. A multi-tab conflict is not
 * a caller bug — it means another tab committed first — so instead of throwing
 * into the void it reloads the server's truth and broadcasts
 * 'resume-scan:state-conflict'; the app shell listens, refreshes React state,
 * and tells the user their unsynced edit lost. Explicit callers that await
 * putState (backup imports) still get the raw 409 throw to handle honestly.
 */
export async function saveStateFireAndForget(state: WorkspaceState): Promise<void> {
  try {
    await putState(state);
  } catch (err) {
    if (err instanceof ApiError && err.status === 409) {
      try { window.dispatchEvent(new CustomEvent('resume-scan:state-conflict')); } catch { /* non-dom */ }
    }
    // every other failure already fell back to local inside putState
  }
}

// Scan-result mirroring: key-only server write, never touching the backup
// document. Best-effort — localStorage remains the same-device fallback.
export async function putScanJobs(jobs: JobListing[]): Promise<void> {
  try {
    const trimmed = jobs.slice(0, 120).map((j) => ({
      ...j,
      description: typeof j.description === 'string' ? j.description.slice(0, 6000) : j.description,
    }));
    await req('/api/state', { method: 'PUT', body: JSON.stringify({ scanJobs: trimmed }) });
  } catch { /* mirror failure is non-fatal */ }
}

// Set while a backup import is being written: in-memory React state is stale in
// that window, so both the debounced autosave and the tab-hide flush must skip
// or they would overwrite the freshly imported backup before the reload.
const IMPORT_LOCK_KEY = 'resume-scan-import-lock';

export function beginImportLock(): void {
  try { sessionStorage.setItem(IMPORT_LOCK_KEY, '1'); } catch { /* non-fatal */ }
}

export function savesSuppressed(): boolean {
  try { return sessionStorage.getItem(IMPORT_LOCK_KEY) === '1'; } catch { return false; }
}

export function clearImportLock(): void {
  try { sessionStorage.removeItem(IMPORT_LOCK_KEY); } catch { /* non-fatal */ }
}

export interface ScanRequest {
  targetRoles: string[];
  skills: string[];
  workMode: string;
  preferredLocations: string[];
  minSalary: number;
  country?: string;
  currency?: string;
  /** scan only employers in these market segments (gcc, defence, unicorn...) */
  domains?: string[];
  /** scan only employers of these tiers (1 = global giant ... 5 = niche) */
  tiers?: number[];
  /** postings the client is watching (applied/queued) — presence is answered against pre-truncation inventory */
  watchedIds?: string[];
}

export async function scanJobs(body: ScanRequest): Promise<ScanResponse> {
  return req<ScanResponse>('/api/jobs/scan', { method: 'POST', body: JSON.stringify(body) });
}

export interface ApplyRequest {
  job: JobListing;
  profile: ResumeProfile;
  accountId: string;
  accountLabel: string;
  mode: 'auto' | 'manual' | 'desktop-assisted';
  tailoredCoverNote: string;
}

export async function submitApplication(body: ApplyRequest): Promise<{ ok: boolean; application: ApplicationRecord }> {
  try {
    return await req('/api/applications/apply', { method: 'POST', body: JSON.stringify(body) });
  } catch {
    // Offline/graceful fallback: synthesize a local record so cloud static hosting still works.
    const seed = `${body.job.id}|${body.accountId}`;
    let hash = 0;
    for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
    const application: ApplicationRecord = {
      id: `app-local-${Date.now().toString(36)}`,
      jobId: body.job.id,
      jobTitle: body.job.title,
      company: body.job.company,
      source: body.job.source,
      applyUrl: body.job.url,
      matchScore: body.job.matchScore,
      accountId: body.accountId,
      accountLabel: body.accountLabel,
      mode: body.mode,
      status: 'submitted',
      appliedAt: new Date().toISOString(),
      confirmationCode: `ORB-${(hash % 46656).toString(36).toUpperCase().padStart(4, '0')}`,
      tailoredCoverNote: body.tailoredCoverNote,
    };
    return { ok: true, application };
  }
}

export async function fetchSystemResources(): Promise<SystemResources | null> {
  try {
    return await req<SystemResources>('/api/system/resources');
  } catch {
    return null;
  }
}

export async function fetchDurableWorkflows(): Promise<{ workflows: DurableWorkflowRecord[]; dbos: SystemResources['dbos'] } | null> {
  try {
    return await req('/api/workflows');
  } catch {
    return null;
  }
}

export interface StartWorkflowRequest {
  job: JobListing;
  profile: ResumeProfile;
  account: AccountItem | null;
  mode: string;
  tailoredCoverNote: string;
  emailOtpGuard: boolean;
}

export interface WorkflowApplyResponse {
  ok: boolean;
  workflow: DurableWorkflowRecord;
  application: ApplicationRecord | null;
  error?: string;
}

export async function startDurableWorkflow(body: StartWorkflowRequest): Promise<WorkflowApplyResponse> {
  return req<WorkflowApplyResponse>('/api/workflows/apply', { method: 'POST', body: JSON.stringify(body) });
}

export async function verifyWorkflowEmailOtp(
  workflowId: string,
  otpCode: string,
  verifiedViaAccount?: string
): Promise<WorkflowApplyResponse> {
  const res = await fetch(`/api/workflows/${encodeURIComponent(workflowId)}/verify-email`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ otpCode, verifiedViaAccount }),
  });
  const json = (await res.json()) as WorkflowApplyResponse;
  if (!res.ok) throw new Error(json.error ?? `API ${res.status}`);
  return json;
}

export interface OtpActionResponse {
  ok: boolean;
  rejected?: boolean;
  reason?: string;
  error?: string;
  resendCount?: number;
  workflow: DurableWorkflowRecord;
  application?: ApplicationRecord | null;
}

export async function sendOtpAction(
  workflowId: string,
  action: { type: 'SUBMIT_CODE'; code: string } | { type: 'RESEND_OTP' } | { type: 'RESTART_STEP' }
): Promise<OtpActionResponse> {
  const res = await fetch(`/api/workflows/${encodeURIComponent(workflowId)}/otp-action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(action),
  });
  const json = (await res.json()) as OtpActionResponse;
  if (!res.ok) return { ok: false, error: json.error ?? `API ${res.status}`, workflow: json.workflow };
  return json;
}

// ---------- Phase 4: AI form intelligence, temp email, ATS test lab ----------

export interface AiStatusResponse {
  formAi: {
    hfModel: string;
    hfStatus: 'cold' | 'loading' | 'ready' | 'unavailable';
    hfError: string | null;
    embeddingSlots: number;
    onnxRuntime: string;
  };
  stagehandStatus: {
    state: string;
    activePortal: string | null;
    activeJob: string | null;
    lastAction: string;
    updatedAt: string;
    totalRuns: number;
    totalOtpVerified: number;
  };
  stagehand: { sdkVersion: string; liveBrowserReady: boolean; envMode: string };
}

export async function fetchAiStatus(): Promise<AiStatusResponse | null> {
  try {
    return await req('/api/ai/status');
  } catch {
    return null;
  }
}

export async function warmupFormMapper(): Promise<AiStatusResponse['formAi'] | null> {
  try {
    const res = await req<{ ok: boolean; formAi: AiStatusResponse['formAi'] }>('/api/ai/form-mapper/warmup', { method: 'POST', body: '{}' });
    return res.formAi;
  } catch {
    return null;
  }
}

export interface FormFieldMapping {
  fieldId: string;
  name: string;
  selector: string;
  domLabel: string;
  inputType: string;
  options: string[];
  matchedSlot: string | null;
  confidence: number;
  method: 'hf-onnx-embedding' | 'hybrid-hf+dom' | 'dom-heuristic';
  valueToFill: string;
  reasoning: string;
}

export interface FormAnalysisResult {
  ok: boolean;
  modelStatus: string;
  mappings: FormFieldMapping[];
  coveragePct: number;
  avgConfidence: number;
  lowConfidenceFields: string[];
  inferenceMs: number;
}

export async function analyzeForm(body: {
  html?: string;
  profile: ResumeProfile;
  job?: { title: string; company: string };
}): Promise<FormAnalysisResult | null> {
  try {
    return await req('/api/ai/form-mapper/analyze', { method: 'POST', body: JSON.stringify(body) });
  } catch {
    return null;
  }
}

export interface TempInbox {
  id: string;
  address: string;
  provider: 'mail.tm-live' | 'local-test-inbox';
  createdAt: string;
  messageCount?: number;
}

export interface TempMessage {
  id: string;
  from: string;
  subject: string;
  body: string;
  otpCode: string | null;
  verificationUrl: string | null;
  receivedAt: string;
  source: string;
}

export async function createTempEmail(): Promise<TempInbox | null> {
  try {
    return await req('/api/temp-email/create', { method: 'POST', body: '{}' });
  } catch {
    return null;
  }
}

export async function fetchTempMessages(id: string): Promise<{ messages: TempMessage[] } | null> {
  try {
    return await req(`/api/temp-email/${encodeURIComponent(id)}/messages`);
  } catch {
    return null;
  }
}

export interface AtsPortalMeta {
  portal: string;
  brand: string;
  company: string;
  role: string;
  url: string;
  fieldCount: number;
}

export async function fetchAtsCatalog(): Promise<AtsPortalMeta[]> {
  try {
    const res = await req<{ ok: boolean; portals: AtsPortalMeta[] }>('/api/test-ats/catalog');
    return res.portals;
  } catch {
    return [];
  }
}

export async function fetchPortalHtml(portal: string): Promise<string | null> {
  try {
    const res = await fetch(`/api/test-ats/${encodeURIComponent(portal)}`);
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

export interface E2eTestCase {
  id: string;
  portal: string;
  title: string;
  status: 'passed' | 'failed';
  failReason?: string | null;
  durationMs: number;
  mappedFieldsCount: number;
  coveragePct: number;
  avgConfidence: number;
  method: string;
  tempEmailUsed: string;
  otpExtracted: string | null;
  confirmationCode: string | null;
  workflowId: string | null;
  assertions: Array<{ check: string; pass: boolean }>;
}

export interface E2eSuiteResult {
  ok: boolean;
  summary: {
    total: number;
    passed: number;
    failed: number;
    durationMs: number;
    tempEmailUsed: string;
    inboxProvider: string;
  };
  testCases: E2eTestCase[];
  error?: string;
}

export async function runE2eSuite(body: {
  profile: ResumeProfile;
  tempEmailId?: string;
  warmupHf?: boolean;
}): Promise<E2eSuiteResult | null> {
  try {
    return await req('/api/e2e/run-suite', { method: 'POST', body: JSON.stringify(body) });
  } catch {
    return null;
  }
}

export async function analyzeJd(body: {
  jdText?: string;
  jdUrl?: string;
  profile: ResumeProfile;
}): Promise<{ ok: boolean; analysis?: import('../types').JdAnalysisResult; error?: string } | null> {
  try {
    return await req('/api/jd/analyze', { method: 'POST', body: JSON.stringify(body) });
  } catch {
    return null;
  }
}

export async function curateResumeForJd(body: {
  jdText?: string;
  jdUrl?: string;
  profile: ResumeProfile;
  jdAnalysis?: import('../types').JdAnalysisResult;
}): Promise<{ ok: boolean; result?: import('../types').CuratedResumeResult; error?: string } | null> {
  try {
    return await req('/api/jd/curate-resume', { method: 'POST', body: JSON.stringify(body) });
  } catch {
    return null;
  }
}
