import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { migrateHiringDb } from './schema.mjs';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
let cached;

export class HiringUnavailableError extends Error {
  constructor(reason) {
    super(reason);
    this.name = 'HiringUnavailableError';
  }
}

export function dataDir() {
  return process.env.ORBIT_DATA_DIR
    ? path.resolve(process.env.ORBIT_DATA_DIR)
    : path.join(__dirname, '..', '..', 'data');
}

export function hiringDbPath() {
  return path.join(dataDir(), 'hiring.db');
}

/**
 * Open (and migrate if needed) the hiring SQLite database. Kept separate from
 * the job-seeker store by design: employer-side data has different privacy
 * and audit requirements, and a corrupt or locked hiring db must never take
 * down the personal workspace — failures surface as HiringUnavailableError.
 */
export function getHiringDb() {
  if (cached?.available) return cached.db;
  if (cached && !cached.available) throw new HiringUnavailableError(cached.reason);
  const dbPath = hiringDbPath();
  try {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    const Database = require('better-sqlite3');
    const db = new Database(dbPath);
    migrateHiringDb(db);
    cached = { available: true, db, dbPath };
    return db;
  } catch (error) {
    cached = {
      available: false,
      reason: error instanceof Error ? error.message : String(error),
      dbPath,
    };
    throw new HiringUnavailableError(cached.reason);
  }
}

export function hiringStatus() {
  try {
    getHiringDb();
    return { ok: true, available: true, dbPath: cached.dbPath };
  } catch (error) {
    return {
      ok: true,
      available: false,
      reason: error instanceof Error ? error.message : String(error),
      dbPath: cached?.dbPath ?? hiringDbPath(),
    };
  }
}

export function closeHiringDb() {
  if (cached?.available) cached.db.close();
  cached = undefined;
}

export const _resetHiringDbForTests = closeHiringDb;

export function audit(db, action, entityType, entityId, detail = {}) {
  db.prepare('INSERT INTO audit_log (at, action, entityType, entityId, detail) VALUES (?, ?, ?, ?, ?)')
    .run(new Date().toISOString(), action, entityType, entityId, JSON.stringify(detail));
}

export function newId(prefix) {
  return `${prefix}_${crypto.randomUUID()}`;
}

export function now() {
  return new Date().toISOString();
}
