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

const require = createRequire(import.meta.url);

function loadKey() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(KEY_FILE)) {
    return Buffer.from(fs.readFileSync(KEY_FILE, 'utf8').trim(), 'hex');
  }
  const key = crypto.randomBytes(32);
  fs.writeFileSync(KEY_FILE, key.toString('hex'), { mode: 0o600 });
  return key;
}

function openDb() {
  const Database = require('better-sqlite3');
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
  return db;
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

let dbInstance = null;
function db() {
  if (!dbInstance) dbInstance = openDb();
  return dbInstance;
}

/** Store (or rotate) credentials for a portal host. Returns the redacted record (no password). */
export async function storeCredential({ portalHost, company, username, password }) {
  const key = loadKey();
  const enc = encrypt(key, password);
  const id = `cred-${Date.now().toString(36)}-${crypto.randomInt(1e6).toString(36)}`;
  const now = new Date().toISOString();
  const family = detectPortalFamilyFromHost(portalHost);
  db().prepare(`INSERT INTO ats_credentials (id, portalHost, portalFamily, company, username, passwordEnc, iv, authTag, createdAt, lastUsedAt, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`)
    .run(id, portalHost, family, company ?? '', username, enc.passwordEnc, enc.iv, enc.authTag, now, now);
  return { id, portalHost, portalFamily: family, company, username, createdAt: now, status: 'active' };
}

/** List credentials — redacted by default; `reveal: true` decrypts (local trusted use only). */
export async function listCredentials({ reveal = false } = {}) {
  const rows = db().prepare('SELECT * FROM ats_credentials ORDER BY createdAt DESC').all();
  if (!reveal) {
    return rows.map(({ passwordEnc, iv, authTag, ...rest }) => ({ ...rest, password: '••••••••' }));
  }
  const key = loadKey();
  return rows.map((row) => ({ ...row, password: decrypt(key, row), passwordEnc: undefined, iv: undefined, authTag: undefined }));
}

/** Fetch + decrypt the credential for a portal host (used by the auto-apply workflow). */
export async function getCredentialForHost(portalHost) {
  const row = db().prepare('SELECT * FROM ats_credentials WHERE portalHost = ? AND status = ? ORDER BY createdAt DESC LIMIT 1').get(portalHost, 'active');
  if (!row) return null;
  const key = loadKey();
  db().prepare('UPDATE ats_credentials SET lastUsedAt = ? WHERE id = ?').run(new Date().toISOString(), row.id);
  return { id: row.id, portalHost: row.portalHost, portalFamily: row.portalFamily, company: row.company, username: row.username, password: decrypt(key, row) };
}

/** Rotate: generate a fresh strong password for an existing credential (by id or portalHost). */
export async function rotateCredential({ portalHost, id } = {}) {
  const row = id
    ? db().prepare('SELECT * FROM ats_credentials WHERE id = ?').get(id)
    : db().prepare('SELECT * FROM ats_credentials WHERE portalHost = ? ORDER BY createdAt DESC LIMIT 1').get(portalHost);
  if (!row) return null;
  const key = loadKey();
  const fresh = generateAtsPassword();
  const enc = encrypt(key, fresh);
  db().prepare('UPDATE ats_credentials SET passwordEnc = ?, iv = ?, authTag = ?, lastUsedAt = ?, status = ? WHERE id = ?')
    .run(enc.passwordEnc, enc.iv, enc.authTag, new Date().toISOString(), 'active', row.id);
  return { id: row.id, portalHost: row.portalHost, portalFamily: row.portalFamily, company: row.company, username: row.username, rotatedAt: new Date().toISOString(), status: 'active' };
}

/** Delete a single credential row by id. */
export async function deleteCredential(id) {
  const info = db().prepare('DELETE FROM ats_credentials WHERE id = ?').run(id);
  return { deleted: info.changes > 0 };
}

/** Purge sandbox/test credentials — anything minted for the local temp-email
 * sandbox inboxes. Real user credentials are never matched. Returns count. */
export async function purgeSandboxCredentials() {
  const info = db().prepare("DELETE FROM ats_credentials WHERE username LIKE '%@temp.orbitapply.local'").run();
  return { purged: info.changes };
}

/** Round-trip helper used by tests: encrypt then decrypt must reproduce the input. */
export function vaultRoundTrip(plaintext) {
  const key = loadKey();
  return decrypt(key, encrypt(key, plaintext));
}
