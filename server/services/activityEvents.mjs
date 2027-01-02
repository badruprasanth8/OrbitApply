/**
 * Activity Events — durable, auditable log of every extension session
 * milestone and copilot lifecycle event.
 *
 * Distinct from the applications-derived timeline: applications are written
 * only at confirmed submission, while these events capture the FULL session
 * arc — page scanned, job pinned, draft tailored, guided fill paused for the
 * human, submission confirmed. The dashboard Activity tab merges both streams
 * so the user sees the complete honest history, and the SSE bus streams each
 * event live the moment it is logged.
 */
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { emitEvent } from './eventBus.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.ORBIT_DATA_DIR
  ? path.resolve(process.env.ORBIT_DATA_DIR)
  : path.join(__dirname, '..', '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'orbit-state.db');

const require = createRequire(import.meta.url);
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

function openDb() {
  const Database = require('better-sqlite3');
  const db = new Database(DB_FILE);
  db.pragma('journal_mode = WAL');
  db.exec(`CREATE TABLE IF NOT EXISTS activity_events (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    jobTitle TEXT,
    company TEXT,
    url TEXT,
    detail TEXT,
    at TEXT NOT NULL
  )`);
  return db;
}

// throttle identical scan events — a user sitting on one posting for 10
// minutes must not flood the timeline with duplicates
const recentSigs = new Map(); // sig -> timestamp

/**
 * Log a session milestone durably AND stream it live over SSE.
 * type: JOB_PAGE_SCANNED | JOB_PINNED | DRAFT_TAILORED_FOR_JOB |
 *       GUIDED_FILL_PAUSED_FOR_USER | USER_CONFIRMED_SUBMITTED | ...
 * Returns the logged event row.
 */
export function logActivityEvent(type, { jobTitle = '', company = '', url = '', detail = '', throttleMs = 0 } = {}) {
  const sig = `${type}|${url}|${jobTitle}|${detail}`;
  if (throttleMs > 0) {
    const last = recentSigs.get(sig) ?? 0;
    if (Date.now() - last < throttleMs) return null;
    recentSigs.set(sig, Date.now());
  }
  const db = openDb();
  const row = {
    id: 'evt-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8),
    type: String(type).toUpperCase(),
    jobTitle: String(jobTitle).slice(0, 200),
    company: String(company).slice(0, 120),
    url: String(url).slice(0, 500),
    detail: String(detail).slice(0, 500),
    at: new Date().toISOString(),
  };
  db.prepare('INSERT INTO activity_events (id, type, jobTitle, company, url, detail, at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(row.id, row.type, row.jobTitle, row.company, row.url, row.detail, row.at);
  db.close();
  // live fan-out — the dashboard Activity tab listens on /api/events
  emitEvent(row.type, { jobTitle: row.jobTitle, company: row.company, url: row.url, detail: row.detail, eventId: row.id });
  return row;
}

/** newest-first durable events, optionally filtered by type */
export function queryActivityEvents({ limit = 100, type = '' } = {}) {
  const db = openDb();
  const rows = type
    ? db.prepare('SELECT * FROM activity_events WHERE type = ? ORDER BY at DESC LIMIT ?').all(type, limit)
    : db.prepare('SELECT * FROM activity_events ORDER BY at DESC LIMIT ?').all(limit);
  db.close();
  return rows;
}

export function clearActivityEvents() {
  const db = openDb();
  const n = db.prepare('SELECT COUNT(*) AS n FROM activity_events').get().n;
  db.prepare('DELETE FROM activity_events').run();
  db.close();
  return n;
}
