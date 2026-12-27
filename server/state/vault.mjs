/**
 * ATS Credential Vault — Gap-Closer 1.
 *
 * Stores auto-generated Workday/Taleo/portal account credentials encrypted at rest
 * with AES-256-GCM. The data key lives in a local key file (0600-ish, never committed);
 * in the managed cloud adapter this module is swapped for a KMS-backed implementation.
 *
 * Schema: ats_credentials(id PK, portalHost, portalFamily, company, username,
 *                        passwordEnc, iv, authTag, createdAt, lastUsedAt, status)
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.ORBIT_DATA_DIR
  ? path.resolve(process.env.ORBIT_DATA_DIR)
  : path.join(__dirname, '..', '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'orbit-state.db');
const KEY_FILE = path.join(DATA_DIR, '.vault-key');
const JSON_FILE = path.join(DATA_DIR, 'vault-credentials.json');

function loadKey() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(KEY_FILE)) {
    return Buffer.from(fs.readFileSync(KEY_FILE, 'utf8').trim(), 'hex');
  }
  const key = crypto.randomBytes(32);
  fs.writeFileSync(KEY_FILE, key.toString('hex'), { mode: 0o600 });
  return key;
}

// ---------------------------------------------------------------------------
// Row store: better-sqlite3 when available, JSON file fallback otherwise —
// mirrors server/state/store.mjs so the vault keeps working (and the UI keeps
// telling the truth) on platforms where the native binding is missing.
// ---------------------------------------------------------------------------
function createSqliteStore() {
  const Database = createRequire(import.meta.url)('better-sqlite3');
  const db = new Database(DB_FILE);
  db.pragma('journal_mode = WAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS ats_credentials (
      id TEXT PRIMARY KEY,
      portalHost TEXT,
      portalFamily TEXT,
      company TEXT,
      username TEXT,
      passwordEnc TEXT,
      iv TEXT,
      authTag TEXT,
      createdAt TEXT,
      lastUsedAt TEXT,
      status TEXT
    );
  `);
  return {
    all() {
      return db.prepare('SELECT * FROM ats_credentials ORDER BY createdAt DESC').all();
    },
    insert(row) {
      db.prepare(`INSERT INTO ats_credentials (id, portalHost, portalFamily, company, username, passwordEnc, iv, authTag, createdAt, lastUsedAt, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(row.id, row.portalHost, row.portalFamily, row.company, row.username, row.passwordEnc, row.iv, row.authTag, row.createdAt, row.lastUsedAt, row.status);
    },
    get(id) {
      return db.prepare('SELECT * FROM ats_credentials WHERE id = ?').get(id);
    },
    latestForHost(portalHost) {
      return db.prepare('SELECT * FROM ats_credentials WHERE portalHost = ? ORDER BY createdAt DESC LIMIT 1').get(portalHost);
    },
    latestActiveForHost(portalHost) {
      return db.prepare('SELECT * FROM ats_credentials WHERE portalHost = ? AND status = ? ORDER BY createdAt DESC LIMIT 1').get(portalHost, 'active');
    },
    update(id, patch) {
      const cols = Object.keys(patch).map((k) => `${k} = ?`).join(', ');
      db.prepare(`UPDATE ats_credentials SET ${cols} WHERE id = ?`).run(...Object.values(patch), id);
    },
    delete(id) {
      return db.prepare('DELETE FROM ats_credentials WHERE id = ?').run(id).changes;
    },
    deleteWhere(pred) {
      const ids = this.all().filter(pred).map((r) => r.id);
      for (const id of ids) this.delete(id);
      return ids.length;
    },
  };
}

function createJsonStore() {
  const read = () => {
    try {
      if (fs.existsSync(JSON_FILE)) return JSON.parse(fs.readFileSync(JSON_FILE, 'utf8'));
    } catch { /* corrupted — start clean rather than crash */ }
    return [];
  };
  const write = (rows) => {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(JSON_FILE, JSON.stringify(rows, null, 2));
  };
  const byCreatedDesc = (a, b) => String(b.createdAt).localeCompare(String(a.createdAt));
  return {
    all() {
      return read().slice().sort(byCreatedDesc);
    },
    insert(row) {
      const rows = read();
      rows.push(row);
      write(rows);
    },
    get(id) {
      return read().find((r) => r.id === id);
    },
    latestForHost(portalHost) {
      return this.all().find((r) => r.portalHost === portalHost);
    },
    latestActiveForHost(portalHost) {
      return this.all().find((r) => r.portalHost === portalHost && r.status === 'active');
    },
    update(id, patch) {
      const rows = read();
      const idx = rows.findIndex((r) => r.id === id);
      if (idx >= 0) {
        rows[idx] = { ...rows[idx], ...patch };
        write(rows);
      }
    },
    delete(id) {
      const rows = read();
      const next = rows.filter((r) => r.id !== id);
      write(next);
      return rows.length - next.length;
    },
    deleteWhere(pred) {
      const rows = read();
      const next = rows.filter((r) => !pred(r));
      write(next);
      return rows.length - next.length;
    },
  };
}

// One-shot import for upgrades from builds where the native binding was
// unavailable: credentials written to the JSON fallback must not become
// invisible when SQLite starts loading. Runs once — the JSON file is
// renamed afterwards so the import never repeats.
function migrateJsonToSqlite(sqliteStore) {
  try {
    if (!fs.existsSync(JSON_FILE)) return;
    // No "table already has rows" gate: an interrupted import must resume on
    // the next boot. Per-row existence checks make the import idempotent, so
    // the only completion signal is the file rename after every row is in.
    const rows = JSON.parse(fs.readFileSync(JSON_FILE, 'utf8'));
    if (!Array.isArray(rows) || rows.length === 0) return;
    let imported = 0;
    for (const row of rows) {
      if (!row?.id || sqliteStore.get(row.id)) continue;
      sqliteStore.insert(row);
      imported += 1;
    }
    fs.renameSync(JSON_FILE, `${JSON_FILE}.migrated-backup`);
    if (imported > 0) console.log(`[orbit-vault] migrated ${imported} credential(s) from JSON fallback into SQLite`);
  } catch (err) {
    console.warn('[orbit-vault] JSON-to-SQLite migration skipped:', err?.message ?? err);
  }
}

let storeInstance = null;
function store() {
  if (storeInstance) return storeInstance;
  try {
    storeInstance = createSqliteStore();
    migrateJsonToSqlite(storeInstance);
  } catch (err) {
    console.warn('[orbit-vault] better-sqlite3 unavailable, using JSON fallback:', err?.message ?? err);
    storeInstance = createJsonStore();
  }
  return storeInstance;
}

function encrypt(key, plaintext) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return { passwordEnc: enc.toString('base64'), iv: iv.toString('base64'), authTag: cipher.getAuthTag().toString('base64') };
}

function decrypt(key, row) {
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(row.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(row.authTag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(row.passwordEnc, 'base64')), decipher.final()]).toString('utf8');
}

/** Strong password satisfying typical ATS complexity rules (upper+lower+digit+symbol, 16 chars). */
export function generateAtsPassword(length = 16) {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghjkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*?';
  const all = upper + lower + digits + symbols;
  const pick = (set) => set[crypto.randomInt(set.length)];
  const required = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  const rest = Array.from({ length: length - 4 }, () => pick(all));
  // Fisher–Yates shuffle so required chars aren't always at the front
  const chars = [...required, ...rest];
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

export function detectPortalFamilyFromHost(host) {
  const h = host.toLowerCase();
  if (h.includes('myworkdayjobs.com')) return 'workday';
  if (h.includes('taleo.net')) return 'taleo';
  if (h.includes('greenhouse.io')) return 'greenhouse';
  if (h.includes('lever.co')) return 'lever';
  if (h.includes('icims.com')) return 'icims';
  if (h.includes('servicenow.com')) return 'servicenow';
  return 'other';
}

/** Store (or rotate) credentials for a portal host. Returns the redacted record (no password). */
export async function storeCredential({ portalHost, company, username, password }) {
  const key = loadKey();
  const enc = encrypt(key, password);
  const id = `cred-${Date.now().toString(36)}-${crypto.randomInt(1e6).toString(36)}`;
  const now = new Date().toISOString();
  const family = detectPortalFamilyFromHost(portalHost);
  store().insert({
    id, portalHost, portalFamily: family, company: company ?? '', username,
    passwordEnc: enc.passwordEnc, iv: enc.iv, authTag: enc.authTag,
    createdAt: now, lastUsedAt: now, status: 'active',
  });
  return { id, portalHost, portalFamily: family, company, username, createdAt: now, status: 'active' };
}

/** List credentials — redacted by default; `reveal: true` decrypts (local trusted use only). */
export async function listCredentials({ reveal = false } = {}) {
  const rows = store().all();
  if (!reveal) {
    return rows.map(({ passwordEnc, iv, authTag, ...rest }) => ({ ...rest, password: '••••••••' }));
  }
  const key = loadKey();
  return rows.map((row) => ({ ...row, password: decrypt(key, row), passwordEnc: undefined, iv: undefined, authTag: undefined }));
}

/** Fetch + decrypt the credential for a portal host (used by the auto-apply workflow). */
export async function getCredentialForHost(portalHost) {
  const row = store().latestActiveForHost(portalHost);
  if (!row) return null;
  const key = loadKey();
  store().update(row.id, { lastUsedAt: new Date().toISOString() });
  return { id: row.id, portalHost: row.portalHost, portalFamily: row.portalFamily, company: row.company, username: row.username, password: decrypt(key, row) };
}

/** Rotate: generate a fresh strong password for an existing credential (by id or portalHost). */
export async function rotateCredential({ portalHost, id } = {}) {
  const row = id ? store().get(id) : store().latestForHost(portalHost);
  if (!row) return null;
  const key = loadKey();
  const fresh = generateAtsPassword();
  const enc = encrypt(key, fresh);
  store().update(row.id, { passwordEnc: enc.passwordEnc, iv: enc.iv, authTag: enc.authTag, lastUsedAt: new Date().toISOString(), status: 'active' });
  return { id: row.id, portalHost: row.portalHost, portalFamily: row.portalFamily, company: row.company, username: row.username, rotatedAt: new Date().toISOString(), status: 'active' };
}

/** Delete a single credential row by id. */
export async function deleteCredential(id) {
  return { deleted: store().delete(id) > 0 };
}

/** Purge sandbox/test credentials — anything minted for the local temp-email
 * sandbox inboxes. Real user credentials are never matched. Returns count. */
export async function purgeSandboxCredentials() {
  return { purged: store().deleteWhere((r) => String(r.username ?? '').endsWith('@temp.resume-scan.local')) };
}

/** Round-trip helper used by tests: encrypt then decrypt must reproduce the input. */
export function vaultRoundTrip(plaintext) {
  const key = loadKey();
  return decrypt(key, encrypt(key, plaintext));
}
