/**
 * Profile Activity Timeline — chronological event feed.
 *
 * Aggregates application records into timeline events with faceted filtering
 * (status / portal / location / target-mode / date-range), instant search and
 * server-backed pagination. Events are derived from the applications SQLite
 * table joined with their immutable snapshots — the same source of truth the
 * tracker uses, so the timeline can never disagree with it.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.ORBIT_DATA_DIR
  ? path.resolve(process.env.ORBIT_DATA_DIR)
  : path.join(__dirname, '..', '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'orbit-state.db');

const require = createRequire(import.meta.url);

import fs from 'node:fs';
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

function openDb() {
  const Database = require('better-sqlite3');
  const db = new Database(DB_FILE);
  db.pragma('journal_mode = WAL');
  // tolerate fresh/experimental data dirs � canonical schema lives in state/store.mjs
  db.exec('CREATE TABLE IF NOT EXISTS applications (id TEXT PRIMARY KEY, jobId TEXT, jobTitle TEXT, company TEXT, source TEXT, matchScore INTEGER, accountId TEXT, status TEXT, appliedAt TEXT, confirmationCode TEXT, tailoredCoverNote TEXT, payload TEXT)');
  db.exec('CREATE TABLE IF NOT EXISTS snapshots (applicationId TEXT PRIMARY KEY, pdfPath TEXT, coverLetter TEXT, confirmationCode TEXT, createdAt TEXT)');
  return db;
}

export function normalizeStatus(status) {
  const s = String(status ?? '').toLowerCase();
  if (/interview/.test(s)) return 'interviewing';
  if (/fail|error|reject/.test(s)) return 'failed';
  if (/pause|await|defer|queue/.test(s)) return 'paused';
  if (/submit|applied|complet|success/.test(s)) return 'applied';
  return 'applied';
}

function rowToEvent(row, snapshot) {
  const payload = (() => {
    try { return JSON.parse(row.payload ?? '{}'); } catch { return {}; }
  })();
  const status = normalizeStatus(row.status ?? payload.status);
  return {
    id: row.id,
    type: 'Application Submitted',
    company: row.company ?? payload.company ?? '',
    jobTitle: row.jobTitle ?? payload.jobTitle ?? '',
    portal: row.source ?? payload.source ?? 'unknown',
    location: payload.location ?? payload.jobLocation ?? '',
    targetMode: payload.targetMode ?? 'job',
    status,
    timestamp: row.appliedAt ?? payload.appliedAt ?? '',
    confirmationCode: row.confirmationCode ?? payload.confirmationCode ?? '',
    matchScore: row.matchScore ?? payload.matchScore ?? null,
    matchDelta: payload.matchDelta ?? null,
    accountLabel: payload.accountLabel ?? '',
    snapshot: snapshot
      ? {
          pdfPath: snapshot.pdfPath ?? null,
          coverLetter: snapshot.coverLetter ?? null,
          confirmationCode: snapshot.confirmationCode ?? null,
        }
      : null,
  };
}

/**
 * Filtered + paginated activity query.
 * opts: { search, status, portal, location, mode, dateFrom, dateTo, page, pageSize }
 */
export function queryActivity({
  search = '',
  status = '',
  portal = '',
  location = '',
  mode = '',
  dateFrom = '',
  dateTo = '',
  page = 1,
  pageSize = 25,
} = {}) {
  const db = openDb();
  const rows = db.prepare('SELECT * FROM applications ORDER BY appliedAt DESC').all();
  const snapStmt = db.prepare('SELECT * FROM snapshots WHERE applicationId = ?');
  const events = rows.map((r) => rowToEvent(r, snapStmt.get(r.id)));
  db.close();

  let filtered = events;
  if (search) {
    const q = search.toLowerCase();
    filtered = filtered.filter((e) =>
      [e.company, e.jobTitle, e.confirmationCode, e.portal, e.location]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }
  if (status) filtered = filtered.filter((e) => e.status === status);
  if (portal) filtered = filtered.filter((e) => String(e.portal).toLowerCase() === portal.toLowerCase());
  if (location) filtered = filtered.filter((e) => String(e.location).toLowerCase().includes(location.toLowerCase()));
  if (mode) filtered = filtered.filter((e) => e.targetMode === mode);
  if (dateFrom) filtered = filtered.filter((e) => e.timestamp >= dateFrom);
  if (dateTo) filtered = filtered.filter((e) => e.timestamp <= dateTo + 'T23:59:59');

  const total = filtered.length;
  const safeSize = Math.min(100, Math.max(1, pageSize));
  const pages = Math.max(1, Math.ceil(total / safeSize));
  const safePage = Math.min(pages, Math.max(1, page));
  const start = (safePage - 1) * safeSize;

  const portals = [...new Set(events.map((e) => e.portal).filter(Boolean))].sort();
  const locations = [...new Set(events.map((e) => e.location).filter(Boolean))].sort();

  return {
    events: filtered.slice(start, start + safeSize),
    total,
    page: safePage,
    pageSize: safeSize,
    pages,
    facets: { portals, locations },
  };
}

export function clearApplicationsTimeline() {
  const db = openDb();
  const n = db.prepare('SELECT COUNT(*) AS n FROM applications').get().n;
  db.prepare('DELETE FROM snapshots').run();
  db.prepare('DELETE FROM applications').run();
  db.close();
  return n;
}
