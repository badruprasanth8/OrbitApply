/**
 * resume-scan Open-Core — cloud adapter interfaces.
 *
 * The open-source desktop engine (MIT/Apache-2.0) implements these interfaces with
 * local backends (better-sqlite3 + Electron Chromium). The managed cloud swaps in
 * Postgres + remote browser infrastructure WITHOUT touching core logic:
 *
 *   packages/core (graphology KG, WASM ATS scorer, .hbs engine, prompt builders)
 *   is adapter-agnostic and shared 100% between both distributions.
 */

/* ---------- StorageAdapter: SQLite (local) ↔ Postgres (cloud) ---------- */

export interface ApplicationRecordRow {
  id: string;
  jobId: string;
  jobTitle: string;
  company: string;
  status: string;
  appliedAt: string;
  confirmationCode: string;
  payload: string;
}

export interface SnapshotRow {
  applicationId: string;
  pdfPath: string;
  coverLetter: string;
  confirmationCode: string;
  createdAt: string;
}

export interface VaultCredentialRow {
  id: string;
  portalHost: string;
  portalFamily: string;
  company: string;
  username: string;
  /** Never plaintext in transit — decrypted only inside the worker that fills the form. */
  passwordEnc: string;
  iv: string;
  authTag: string;
  createdAt: string;
  lastUsedAt: string;
  status: string;
}

export interface StorageAdapter {
  readonly kind: 'sqlite' | 'postgres';
  getWorkspaceState(): Promise<unknown | null>;
  putWorkspaceState(state: unknown): Promise<void>;
  upsertApplication(row: ApplicationRecordRow): Promise<void>;
  listApplications(): Promise<ApplicationRecordRow[]>;
  upsertSnapshot(row: SnapshotRow): Promise<void>;
  getSnapshot(applicationId: string): Promise<SnapshotRow | null>;
  upsertWorkflowStep(workflowId: string, stepName: string, status: string, output: string): Promise<void>;
  listWorkflowSteps(workflowId: string): Promise<Array<{ stepName: string; status: string; output: string }>>;
  storeVaultCredential(row: VaultCredentialRow): Promise<void>;
  getVaultCredentialForHost(portalHost: string): Promise<VaultCredentialRow | null>;
}

/* ---------- BrowserAdapter: local Chromium ↔ managed cloud browser ---------- */

export interface BrowserWorkerConfig {
  workerId: number;
  /** Cloud only: residential proxy endpoint pinned per-worker for IP diversity. */
  proxyUrl?: string;
  /** Cloud only: inbound OTP forwarding webhook so codes arrive without mailbox polling. */
  otpForwardUrl?: string;
  typingPacingMsPerChar: { min: number; max: number };
}

export interface BrowserSession {
  navigate(url: string): Promise<void>;
  fillField(selector: string, value: string, opts?: { humanPacing?: boolean }): Promise<void>;
  uploadFile(selector: string, filePath: string): Promise<void>;
  click(selector: string): Promise<void>;
  evaluate<T>(fn: string): Promise<T>;
  screenshot(): Promise<Uint8Array>;
  close(): Promise<void>;
}

export interface BrowserAdapter {
  readonly kind: 'local-electron-chromium' | 'managed-cloud';
  launchWorker(config: BrowserWorkerConfig): Promise<BrowserSession>;
  /** Max parallel workers this adapter may safely run on the current hardware/plan. */
  recommendedWorkerCeiling(): Promise<number>;
}

/* ---------- Binding helper ---------- */

export interface OrbitAdapters {
  storage: StorageAdapter;
  browser: BrowserAdapter;
}

/**
 * The desktop distribution binds `sqlite` + `local-electron-chromium`.
 * The cloud distribution binds `postgres` + `managed-cloud` with residential proxies
 * and inbound OTP forwarding. Core pipeline code only ever sees `OrbitAdapters`.
 */
export function assertAdapters(a: OrbitAdapters): OrbitAdapters {
  if (!a.storage || !a.browser) throw new Error('resume-scan adapters incompletely bound');
  return a;
}
