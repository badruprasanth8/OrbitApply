/**
 * resume-scan persistence layer.
 *
 * Async storage interface with two backends:
 *   - SQLite (better-sqlite3) — preferred, typed tables + blob-compatible workspace state
 *   - JSON file fallback — used automatically if better-sqlite3 fails to load,
 *     so the app never breaks on platforms without native build tools.
 *
 * Schema (SQLite):
 *   workspace(key TEXT PRIMARY KEY, value TEXT)               — whole-blob JSON state (HTTP contract compat)
 *   applications(id TEXT PK, jobId, jobTitle, company, source, matchScore INTEGER,
 *                accountId, status, appliedAt, confirmationCode, tailoredCoverNote, payload TEXT)
 *   snapshots(applicationId TEXT PK, pdfPath TEXT, coverLetter TEXT, confirmationCode TEXT, createdAt TEXT)
 *   workflow_steps(workflowId TEXT, stepName TEXT, status TEXT, output TEXT, updatedAt TEXT,
 *                  PRIMARY KEY(workflowId, stepName))
 *
 * Both backends expose the same function surface. All exported functions are async;
 * the SQLite core is synchronous under the hood (better-sqlite3 is sync), so calls
 * resolve immediately — safe to call fire-and-forget from workflow callbacks.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.ORBIT_DATA_DIR
  ? path.resolve(process.env.ORBIT_DATA_DIR)
  : path.join(__dirname, '..', '..', 'data');
const STATE_FILE = path.join(DATA_DIR, 'workspace-state.json');
const MIGRATED_BACKUP = `${STATE_FILE}.migrated-backup`;
const DB_FILE = path.join(DATA_DIR, 'orbit-state.db');
const SNAPSHOT_DIR = path.join(DATA_DIR, 'snapshots');
const WORKSPACE_KEY = 'workspace';

function ensureDirs() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(SNAPSHOT_DIR)) fs.mkdirSync(SNAPSHOT_DIR, { recursive: true });
}

// ---------------------------------------------------------------------------
// Backend: SQLite
// ---------------------------------------------------------------------------
function createSqliteBackend(Database) {
  ensureDirs();
  const db = new Database(DB_FILE);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('temp_store = MEMORY');
  db.exec(`
    CREATE TABLE IF NOT EXISTS workspace (
      key TEXT PRIMARY KEY,
      value TEXT
    );
    CREATE TABLE IF NOT EXISTS applications (
      id TEXT PRIMARY KEY,
      jobId TEXT,
      jobTitle TEXT,
      company TEXT,
      source TEXT,
      matchScore INTEGER,
      accountId TEXT,
      status TEXT,
      appliedAt TEXT,
      confirmationCode TEXT,
      tailoredCoverNote TEXT,
      payload TEXT
    );
    CREATE TABLE IF NOT EXISTS snapshots (
      applicationId TEXT PRIMARY KEY,
      pdfPath TEXT,
      coverLetter TEXT,
      confirmationCode TEXT,
      createdAt TEXT
    );
    CREATE TABLE IF NOT EXISTS workflow_steps (
      workflowId TEXT,
      stepName TEXT,
      status TEXT,
      output TEXT,
      updatedAt TEXT,
      PRIMARY KEY (workflowId, stepName)
    );
    CREATE INDEX IF NOT EXISTS idx_applications_status_time ON applications(status, appliedAt);
    CREATE INDEX IF NOT EXISTS idx_applications_company ON applications(company);
  `);

  const stmts = {
    getWorkspace: db.prepare('SELECT value FROM workspace WHERE key = ?'),
    putWorkspace: db.prepare('INSERT INTO workspace (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'),
    upsertApp: db.prepare(`INSERT INTO applications
      (id, jobId, jobTitle, company, source, matchScore, accountId, status, appliedAt, confirmationCode, tailoredCoverNote, payload)
      VALUES (@id, @jobId, @jobTitle, @company, @source, @matchScore, @accountId, @status, @appliedAt, @confirmationCode, @tailoredCoverNote, @payload)
      ON CONFLICT(id) DO UPDATE SET
        status = excluded.status,
        confirmationCode = excluded.confirmationCode,
        tailoredCoverNote = excluded.tailoredCoverNote,
        payload = excluded.payload`),
    listApps: db.prepare('SELECT payload FROM applications ORDER BY appliedAt ASC'),
    getApp: db.prepare('SELECT payload FROM applications WHERE id = ?'),
    countApps: db.prepare('SELECT COUNT(*) AS c FROM applications'),
    // Eviction order: rows with no appliedAt first (they sort as noise anyway),
    // then oldest-applied. Never evicts rows the blob still references often
    // enough to matter — the ceiling is far past the volume-job-search persona
    // (~10k applications over 6 months is the documented extreme).
    pruneApps: db.prepare(`DELETE FROM applications WHERE id IN (
      SELECT id FROM applications ORDER BY (appliedAt IS NULL) DESC, appliedAt ASC
      LIMIT ?
    )`),
    upsertSnapshot: db.prepare(`INSERT INTO snapshots (applicationId, pdfPath, coverLetter, confirmationCode, createdAt)
      VALUES (@applicationId, @pdfPath, @coverLetter, @confirmationCode, @createdAt)
      ON CONFLICT(applicationId) DO UPDATE SET
        pdfPath = excluded.pdfPath,
        coverLetter = excluded.coverLetter,
        confirmationCode = excluded.confirmationCode,
        createdAt = excluded.createdAt`),
    getSnapshot: db.prepare('SELECT * FROM snapshots WHERE applicationId = ?'),
    upsertStep: db.prepare(`INSERT INTO workflow_steps (workflowId, stepName, status, output, updatedAt)
      VALUES (@workflowId, @stepName, @status, @output, @updatedAt)
      ON CONFLICT(workflowId, stepName) DO UPDATE SET status = excluded.status, output = excluded.output, updatedAt = excluded.updatedAt`),
    listSteps: db.prepare('SELECT * FROM workflow_steps WHERE workflowId = ? ORDER BY updatedAt ASC'),
  };

  function appRowPayload(app) {
    return {
      id: String(app.id),
      jobId: app.jobId ?? null,
      jobTitle: app.jobTitle ?? null,
      company: app.company ?? null,
      source: app.source ?? null,
      matchScore: typeof app.matchScore === 'number' ? Math.round(app.matchScore) : null,
      accountId: app.accountId ?? null,
      status: app.status ?? null,
      appliedAt: app.appliedAt ?? null,
      confirmationCode: app.confirmationCode ?? null,
      tailoredCoverNote: app.tailoredCoverNote ?? null,
      payload: JSON.stringify(app),
    };
  }

  // Hard bound on the typed applications table: rows upsert by id but are never
  // deleted, so a tenant cycling ids through saves grew the table without limit
  // even with the 8 MB blob quota — unbounded disk growth on a shared host.
  // 25k rows is far past the documented volume-search extreme (~10k over six
  // months); eviction drops the least-useful rows first.
  const APPLICATIONS_CEILING = 25_000;
  function pruneApplications() {
    const count = stmts.countApps.get().c;
    if (count > APPLICATIONS_CEILING) stmts.pruneApps.run(count - APPLICATIONS_CEILING);
  }

  return {
    kind: 'sqlite',
    loadWorkspaceBlob() {
      const row = stmts.getWorkspace.get(WORKSPACE_KEY);
      if (!row) return null;
      try { return JSON.parse(row.value); } catch { return null; }
    },
    saveWorkspaceBlob(state) {
      const json = JSON.stringify(state);
      const write = db.transaction(() => {
        stmts.putWorkspace.run(WORKSPACE_KEY, json);
        // Keep typed applications table in sync as a projection of the blob.
        if (Array.isArray(state.applications)) {
          for (const app of state.applications) {
            if (app && app.id) stmts.upsertApp.run(appRowPayload(app));
          }
        }
        pruneApplications();
      });
      write();
    },
    insertApplication(app) {
      const write = db.transaction(() => {
        stmts.upsertApp.run(appRowPayload(app));
        pruneApplications();
      });
      write();
    },
    listApplications() {
      return stmts.listApps.all().map((r) => { try { return JSON.parse(r.payload); } catch { return null; } }).filter(Boolean);
    },
    getApplication(id) {
      const row = stmts.getApp.get(id);
      if (!row) return null;
      try { return JSON.parse(row.payload); } catch { return null; }
    },
    persistSnapshot({ applicationId, pdfPath, coverLetter, confirmationCode }) {
      stmts.upsertSnapshot.run({
        applicationId,
        pdfPath: pdfPath ?? null,
        coverLetter: coverLetter ?? null,
        confirmationCode: confirmationCode ?? null,
        createdAt: new Date().toISOString(),
      });
    },
    purgeSnapshots() {
      db.prepare('DELETE FROM snapshots').run();
    },
    getSnapshot(applicationId) {
      return stmts.getSnapshot.get(applicationId) ?? null;
    },
    upsertWorkflowStep(step) {
      stmts.upsertStep.run({ output: null, ...step, updatedAt: new Date().toISOString() });
    },
    listWorkflowSteps(workflowId) {
      return stmts.listSteps.all(workflowId);
    },
    isEmpty() {
      return !stmts.getWorkspace.get(WORKSPACE_KEY);
    },
  };
}

// ---------------------------------------------------------------------------
// Backend: JSON file fallback (same interface, no native deps)
// ---------------------------------------------------------------------------
function createJsonBackend() {
  ensureDirs();
  const APPS_FILE = path.join(DATA_DIR, 'applications.json');
  const SNAPSHOTS_FILE = path.join(DATA_DIR, 'snapshots.json');
  const STEPS_FILE = path.join(DATA_DIR, 'workflow-steps.json');

  function readJson(file, fallback) {
    try {
      if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch { /* corrupted — use fallback */ }
    return fallback;
  }
  function writeJson(file, data) {
    fs.writeFileSync(file, JSON.stringify(data, null, 2));
  }

  return {
    kind: 'json-fallback',
    loadWorkspaceBlob() {
      return readJson(STATE_FILE, null);
    },
    saveWorkspaceBlob(state) {
      writeJson(STATE_FILE, state);
      if (Array.isArray(state.applications)) {
        const apps = readJson(APPS_FILE, []);
        const byId = new Map(apps.map((a) => [a.id, a]));
        for (const app of state.applications) if (app && app.id) byId.set(app.id, app);
        writeJson(APPS_FILE, [...byId.values()]);
      }
    },
    insertApplication(app) {
      const apps = readJson(APPS_FILE, []);
      const idx = apps.findIndex((a) => a.id === app.id);
      if (idx >= 0) apps[idx] = app; else apps.push(app);
      writeJson(APPS_FILE, apps);
    },
    listApplications() {
      return readJson(APPS_FILE, []);
    },
    getApplication(id) {
      return readJson(APPS_FILE, []).find((a) => a.id === id) ?? null;
    },
    persistSnapshot(meta) {
      const rows = readJson(SNAPSHOTS_FILE, []);
      const idx = rows.findIndex((r) => r.applicationId === meta.applicationId);
      const row = { ...meta, createdAt: new Date().toISOString() };
      if (idx >= 0) rows[idx] = row; else rows.push(row);
      writeJson(SNAPSHOTS_FILE, rows);
    },
    purgeSnapshots() {
      writeJson(SNAPSHOTS_FILE, []);
    },
    getSnapshot(applicationId) {
      return readJson(SNAPSHOTS_FILE, []).find((r) => r.applicationId === applicationId) ?? null;
    },
    upsertWorkflowStep(step) {
      const rows = readJson(STEPS_FILE, []);
      const idx = rows.findIndex((r) => r.workflowId === step.workflowId && r.stepName === step.stepName);
      const row = { output: null, ...step, updatedAt: new Date().toISOString() };
      if (idx >= 0) rows[idx] = row; else rows.push(row);
      writeJson(STEPS_FILE, rows);
    },
    listWorkflowSteps(workflowId) {
      return readJson(STEPS_FILE, []).filter((r) => r.workflowId === workflowId);
    },
    isEmpty() {
      return !fs.existsSync(STATE_FILE) && readJson(APPS_FILE, []).length === 0;
    },
  };
}

// ---------------------------------------------------------------------------
// Backend selection + migration
// ---------------------------------------------------------------------------
let backend = null;

function selectBackend() {
  if (backend) return backend;
  try {
    const require = createRequire(import.meta.url);
    const Database = require('better-sqlite3');
    backend = createSqliteBackend(Database);
  } catch (err) {
    console.warn('[orbit-store] better-sqlite3 unavailable, using JSON fallback:', err?.message ?? err);
    backend = createJsonBackend();
  }
  migrateIfNeeded();
  return backend;
}

function migrateIfNeeded() {
  if (backend.kind !== 'sqlite') return; // JSON backend already reads the legacy file directly
  try {
    if (!backend.isEmpty()) return;
    if (!fs.existsSync(STATE_FILE)) return;
    const raw = fs.readFileSync(STATE_FILE, 'utf8');
    const legacy = JSON.parse(raw);
    backend.saveWorkspaceBlob(legacy);
    fs.renameSync(STATE_FILE, MIGRATED_BACKUP);
    console.log('[orbit-store] migrated workspace-state.json into SQLite (backup: workspace-state.json.migrated-backup)');
  } catch (err) {
    console.warn('[orbit-store] migration skipped:', err?.message ?? err);
  }
}

// ---------------------------------------------------------------------------
// Public async interface
// ---------------------------------------------------------------------------
export async function getStoreKind() {
  return selectBackend().kind;
}

/** Load the whole workspace state blob, or null if none persisted yet. */
export async function loadWorkspaceState() {
  return selectBackend().loadWorkspaceBlob();
}

/** Persist the whole workspace state blob (also projects applications rows). */
export async function saveWorkspaceState(state) {
  selectBackend().saveWorkspaceBlob(state);
}

/** Insert/upsert a single typed application row (parallel-worker safe). */
export async function insertApplication(application) {
  selectBackend().insertApplication(application);
}

export async function listApplications() {
  return selectBackend().listApplications();
}

export async function getApplication(id) {
  return selectBackend().getApplication(id);
}

/**
 * Immutable application snapshot. Call once when an application completes.
 * Writes PDF bytes to data/snapshots/<applicationId>.pdf (if provided) and a
 * metadata row into the snapshots table.
 *
 * @param {object} appRecord   the ApplicationRecord (needs at least { id })
 * @param {object} artifacts   { pdfBase64?, pdfBuffer?, coverLetter?, confirmationCode? }
 * @returns snapshot metadata row
 */
// Snapshot hardening: the id arrives from a URL path segment and is written
// into a filename — unvalidated, `../../` ids escape the snapshot directory
// into an arbitrary file write inside the container. And pdfBase64 is decoded
// to disk with no size ceiling: snapshots are per-application and unbounded in
// count, so one tenant could fill the shared host disk and corrupt every
// co-located tenant. Both bounds are far past legitimate use (apply pdfs are
// tens of KB; ids are app-generated slugs).
const SNAPSHOT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const SNAPSHOT_PDF_CEILING = 15 * 1024 * 1024;
// Aggregate ceiling: the per-file cap alone still allows 25k x 15MB of
// snapshots per tenant — on a shared host that IS the disk. 512MB of
// snapshots is far past any real volume-search workload (a 100KB apply
// pdf per application = 5,000 applications documented).
const SNAPSHOT_TOTAL_CEILING = 512 * 1024 * 1024;
function snapshotDirBytes() {
  try {
    return fs.readdirSync(SNAPSHOT_DIR).reduce((total, name) => {
      try { return total + fs.statSync(path.join(SNAPSHOT_DIR, name)).size; } catch { return total; }
    }, 0);
  } catch { return 0; }
}

export async function persistApplicationSnapshot(appRecord, artifacts = {}) {
  ensureDirs();
  const applicationId = String(appRecord?.id ?? '');
  if (!applicationId) throw new Error('persistApplicationSnapshot: appRecord.id required');
  if (!SNAPSHOT_ID_PATTERN.test(applicationId)) {
    throw new Error('invalid application id — letters, digits, dot, dash, underscore only');
  }
  let pdfPath = null;
  const bytes = artifacts.pdfBuffer
    ? Buffer.from(artifacts.pdfBuffer)
    : artifacts.pdfBase64
      ? Buffer.from(String(artifacts.pdfBase64), 'base64')
      : null;
  if (bytes && bytes.length > SNAPSHOT_PDF_CEILING) {
    const err = new Error('snapshot pdf exceeds the 15 MB ceiling');
    err.code = 'quota-exceeded';
    throw err;
  }
  if (bytes && bytes.length > 0) {
    // Replacements don't consume additional quota for the bytes they
    // overwrite — subtract any existing file for this id before the check.
    let replacingBytes = 0;
    try { replacingBytes = fs.statSync(path.join(SNAPSHOT_DIR, `${applicationId}.pdf`)).size; } catch { /* no prior file */ }
    if (snapshotDirBytes() - replacingBytes + bytes.length > SNAPSHOT_TOTAL_CEILING) {
      const err = new Error('snapshot storage is full (512 MB per workspace) — remove old application snapshots before saving more');
      err.code = 'quota-exceeded';
      throw err;
    }
  }
  if (bytes && bytes.length > 0) {
    const candidate = path.resolve(SNAPSHOT_DIR, `${applicationId}.pdf`);
    if (!candidate.startsWith(path.resolve(SNAPSHOT_DIR) + path.sep)) {
      throw new Error('snapshot path escapes the snapshot directory');
    }
    pdfPath = candidate;
    fs.writeFileSync(pdfPath, bytes);
  }
  const meta = {
    applicationId,
    pdfPath,
    coverLetter: artifacts.coverLetter ?? null,
    confirmationCode: artifacts.confirmationCode ?? appRecord?.confirmationCode ?? null,
  };
  selectBackend().persistSnapshot(meta);
  return selectBackend().getSnapshot(applicationId);
}

export async function getApplicationSnapshot(applicationId) {
  return selectBackend().getSnapshot(applicationId);
}

/** Purge every snapshot — files and rows. Used by the application-history
 * purge: without it the storage ceiling stays consumed forever and users
 * cannot save new snapshots even after clearing their entire history. */
export async function purgeApplicationSnapshots() {
  ensureDirs();
  let filesPurged = 0;
  try {
    for (const name of fs.readdirSync(SNAPSHOT_DIR)) {
      if (!name.endsWith('.pdf')) continue;
      try { fs.unlinkSync(path.join(SNAPSHOT_DIR, name)); filesPurged++; } catch { /* best-effort */ }
    }
  } catch { /* dir missing is fine */ }
  try {
    selectBackend().purgeSnapshots?.();
  } catch { /* backend without snapshot support */ }
  return filesPurged;
}

export function getSnapshotDir() {
  ensureDirs();
  return SNAPSHOT_DIR;
}

/** Cheap workflow-step checkpoint helpers for the DBOS track. */
export async function upsertWorkflowStep(step) {
  selectBackend().upsertWorkflowStep(step);
}
export async function listWorkflowSteps(workflowId) {
  return selectBackend().listWorkflowSteps(workflowId);
}

// ---------------------------------------------------------------------------
// Synchronous core exports — both backends are synchronous under the hood
// (better-sqlite3 sync API / sync fs). server/index.mjs uses these to preserve
// its exact pre-existing synchronous call shapes; the async interface above is
// the canonical surface for workflows and new code.
// ---------------------------------------------------------------------------
export function loadWorkspaceStateSync() {
  return selectBackend().loadWorkspaceBlob();
}
export function saveWorkspaceStateSync(state) {
  selectBackend().saveWorkspaceBlob(state);
}
export function insertApplicationSync(application) {
  selectBackend().insertApplication(application);
}

/** Test helper: reset cached backend (used with ORBIT_DATA_DIR override). */
export function _resetStoreForTests() {
  backend = null;
}
