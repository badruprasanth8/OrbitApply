/**
 * Screening Q&A Memory Bank — Gap-Closer 2.
 *
 * SQLite table `screening_qa_memory` storing answers to recurring ATS screening
 * questions (visa sponsorship, notice period, salary, relocation, EEO, behavioral).
 * Questions are embedded locally with Xenova/all-MiniLM-L6-v2 (quantized ONNX);
 * a cosine similarity >= 0.84 against a saved question auto-fills the answer
 * instead of pausing the worker for human input.
 *
 * Schema: screening_qa_memory(id PK, questionText, normalizedText, embeddingBlob,
 *                             answerText, category, usageCount, createdAt, updatedAt)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.ORBIT_DATA_DIR
  ? path.resolve(process.env.ORBIT_DATA_DIR)
  : path.join(__dirname, '..', '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'orbit-state.db');
const JSON_FILE = path.join(DATA_DIR, 'qa-memory.json');

const require = createRequire(import.meta.url);

export const QA_MATCH_THRESHOLD = 0.84;

function openDb() {
  const Database = require('better-sqlite3');
  const db = new Database(DB_FILE);
  db.pragma('journal_mode = WAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS screening_qa_memory (
      id TEXT PRIMARY KEY,
      questionText TEXT,
      normalizedText TEXT,
      embeddingBlob BLOB,
      answerText TEXT,
      category TEXT,
      usageCount INTEGER DEFAULT 1,
      createdAt TEXT,
      updatedAt TEXT
    );
  `);
  return db;
}

/* ---------- storage backend ---------- */
// better-sqlite3's native binding is unavailable on some platforms (e.g.
// Android/Termux) — fall back to a JSON file like store.mjs/vault.mjs do so
// the bank stays functional instead of 500ing every qa-memory endpoint.
let backend = null;

// One-shot import for upgrades from builds where the native binding was
// unavailable: answers written to the JSON fallback must not become
// invisible when SQLite starts loading. Runs once — the JSON file is
// renamed afterwards so the import never repeats.
function migrateJsonToSqlite() {
  try {
    if (!fs.existsSync(JSON_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(JSON_FILE, 'utf8'));
    const entries = raw.entries ?? [];
    if (entries.length === 0) return;
    const db = openDb();
    // No "table already has rows" gate: an interrupted import must resume on
    // the next boot. INSERT OR IGNORE makes each row idempotent, so the only
    // completion signal is the file rename after every row is in.
    const insert = db.prepare(`INSERT OR IGNORE INTO screening_qa_memory
      (id, questionText, normalizedText, embeddingBlob, answerText, category, usageCount, createdAt, updatedAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    // The same question may already live in SQLite under a different id —
    // both stores accumulated answers independently. The JSON copy always
    // reflects the later era: it was written while SQLite was unreachable,
    // i.e. after every SQLite-era answer. So on conflict the JSON answer
    // text wins — updatedAt is useless as a freshness signal here because
    // incrementUsage bumps it for mere autofill reuse of a stale answer.
    // The SQLite row is not wasted though: if the JSON row never got an
    // embedding (offline era), the migrated row inherits the SQLite one so
    // paraphrase matching keeps working.
    const findByNorm = db.prepare('SELECT id, embeddingBlob FROM screening_qa_memory WHERE normalizedText = ?');
    const deleteById = db.prepare('DELETE FROM screening_qa_memory WHERE id = ?');
    let imported = 0;
    for (const row of entries.map(deserializeRow)) {
      if (!row?.id) continue;
      if (row.normalizedText) {
        const dup = findByNorm.get(row.normalizedText);
        if (dup && dup.id !== row.id) {
          if (!row.embeddingBlob && dup.embeddingBlob) row.embeddingBlob = dup.embeddingBlob;
          deleteById.run(dup.id);
        }
      }
      insert.run(row.id, row.questionText ?? null, row.normalizedText ?? null,
        row.embeddingBlob ?? null, row.answerText ?? null, row.category ?? null,
        row.usageCount ?? 1, row.createdAt ?? null, row.updatedAt ?? null);
      imported += 1;
    }
    db.close();
    fs.renameSync(JSON_FILE, `${JSON_FILE}.migrated-backup`);
    if (imported > 0) console.log(`[qa-memory] migrated ${imported} answer(s) from JSON fallback into SQLite`);
  } catch (err) {
    console.warn('[qa-memory] JSON-to-SQLite migration skipped:', err?.message ?? err);
  }
}

function storage() {
  if (!backend) {
    try {
      openDb().close();
      backend = 'sqlite';
      migrateJsonToSqlite();
    } catch {
      backend = 'json';
    }
  }
  return backend;
}

const serializeRow = (row) => ({
  ...row,
  embeddingBlob: row.embeddingBlob ? Buffer.from(row.embeddingBlob).toString('base64') : null,
});
const deserializeRow = (row) => ({
  ...row,
  embeddingBlob: row.embeddingBlob ? Buffer.from(row.embeddingBlob, 'base64') : null,
});

function readRows() {
  if (storage() === 'sqlite') {
    const db = openDb();
    const rows = db.prepare('SELECT * FROM screening_qa_memory').all();
    db.close();
    return rows;
  }
  try {
    const raw = JSON.parse(fs.readFileSync(JSON_FILE, 'utf8'));
    return (raw.entries ?? []).map(deserializeRow);
  } catch {
    return [];
  }
}

function writeRows(rows) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${JSON_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ entries: rows.map(serializeRow) }, null, 2));
  fs.renameSync(tmp, JSON_FILE);
}

const QUESTION_STOPWORDS = new Set([
  'what', 'is', 'are', 'your', 'yours', 'the', 'a', 'an', 'please', 'specify', 'currently',
  'current', 'do', 'does', 'you', 'have', 'has', 'in', 'for', 'of', 'to', 'enter',
  'indicate', 'provide', 'how', 'many', 'much', 'will', 'would', 'be', 'been', 'or',
  'and', 'if', 'any', 'kindly', 'state', 'select', 'choose', 'when', 'can', 'could',
]);

export function normalizeQuestion(text) {
  // punctuation-bearing language tokens must survive the strip: 'c++' and
  // 'c#' both collapse to 'c' otherwise, so an applicant's answers about two
  // different skills would overwrite each other. canonicalize first — the
  // same transform applies on save and lookup, so matching stays consistent
  const base = String(text ?? '')
    .toLowerCase()
    .replace(/c\+\+/g, 'cplusplus')
    .replace(/c#/g, 'csharp')
    .replace(/f#/g, 'fsharp')
    .replace(/[*]+/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
  const tokens = base.split(' ').filter((t) => t && !QUESTION_STOPWORDS.has(t));
  // join version digits only to canonicalized language tokens: 'c++ 17' and
  // 'c++17' both become cplusplus17 while distinct versions stay distinct.
  // arbitrary words must NOT join ('lift 50 pounds' is not a version) —
  // anything broader would re-key ordinary questions and orphan the answers
  // already stored under them
  return (tokens.length > 0 ? tokens.join(' ') : base)
    .replace(/\b(cplusplus|csharp|fsharp) (\d)/g, '$1$2');
}

/** Pure cosine similarity — exported for unit tests. */
export function cosineSimilarity(a, b) {
  if (!a || !b || a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

export function embeddingToBlob(vec) {
  return Buffer.from(Float32Array.from(vec).buffer);
}

export function blobToEmbedding(blob) {
  const buf = Buffer.isBuffer(blob) ? blob : Buffer.from(blob);
  return new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 4));
}

/* ---------- ONNX embedder (lazy singleton, shared model with form intelligence) ---------- */

let embedderPromise = null;
let embedderFailed = false;

async function getEmbedder() {
  if (embedderFailed) return null;
  if (!embedderPromise) {
    embedderPromise = (async () => {
      try {
        const { pipeline } = await import('@huggingface/transformers');
        return await pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2', { dtype: 'q8' });
      } catch {
        embedderFailed = true;
        return null;
      }
    })();
  }
  return embedderPromise;
}

/** Embed a question into a normalized mean-pooled vector. Returns null when the model is unavailable. */
export async function embedQuestion(text) {
  const pipe = await getEmbedder();
  if (!pipe) return null;
  try {
    const out = await pipe(String(text), { pooling: 'mean', normalize: true });
    const data = out.data ?? out;
    return Float32Array.from(data);
  } catch {
    return null;
  }
}

/** Test hook — override the embedder (avoids loading ONNX in unit tests). */
export function __setEmbedderForTests(fn) {
  embedderPromise = Promise.resolve(fn);
  embedderFailed = false;
}

/** Test hook � clear the override so the real ONNX lazy-loader runs. */
export function __resetEmbedderForTests() {
  embedderPromise = null;
  embedderFailed = false;
}

function categorize(questionText) {
  const q = normalizeQuestion(questionText);
  if (/visa|sponsor|h1b|immigration|work authori/.test(q)) return 'visa-work-auth';
  if (/notice period|notice in|joining|start date|availability/.test(q)) return 'notice-period';
  if (/salary|compensation|ctc|pay expectation/.test(q)) return 'compensation';
  if (/relocat|willing to move|move to/.test(q)) return 'relocation';
  if (/eeo|gender|ethnicity|disability|veteran|diversity/.test(q)) return 'eeo';
  if (/why|tell us|describe|behavioral|strength|weakness/.test(q)) return 'behavioral';
  return 'general';
}

/**
 * Look up the best matching saved answer for an incoming screening question.
 * Returns { matched, answer, similarity, entry } — matched=true only at >= 0.84.
 * Embedding blobs are compared with cosine similarity; exact normalized-text
 * equality short-circuits at similarity 1.
 */
export async function lookupAnswer(questionText, { threshold = QA_MATCH_THRESHOLD, embedding = null } = {}) {
  const rows = readRows();
  if (rows.length === 0) return { matched: false, answer: null, similarity: 0, entry: null };

  const normalized = normalizeQuestion(questionText);
  const exact = rows.find((r) => r.normalizedText === normalized);
  if (exact) {
    incrementUsage(exact.id);
    return { matched: true, answer: exact.answerText, similarity: 1, entry: publicEntry(exact) };
  }

  const vec = embedding ?? (await embedQuestion(normalized));
  if (!vec) return { matched: false, answer: null, similarity: 0, entry: null, degraded: 'embedder_unavailable' };

  let best = { similarity: 0, row: null };
  for (const row of rows) {
    if (!row.embeddingBlob) continue;
    const sim = cosineSimilarity(vec, blobToEmbedding(row.embeddingBlob));
    if (sim > best.similarity) best = { similarity: sim, row };
  }
  if (best.row && best.similarity >= threshold) {
    incrementUsage(best.row.id);
    return { matched: true, answer: best.row.answerText, similarity: best.similarity, entry: publicEntry(best.row) };
  }
  return { matched: false, answer: null, similarity: best.similarity, entry: best.row ? publicEntry(best.row) : null };
}

function publicEntry(row) {
  return {
    id: row.id,
    questionText: row.questionText,
    answerText: row.answerText,
    category: row.category,
    usageCount: row.usageCount,
    updatedAt: row.updatedAt,
  };
}

function incrementUsage(id) {
  try {
    const now = new Date().toISOString();
    if (storage() === 'sqlite') {
      const db = openDb();
      db.prepare('UPDATE screening_qa_memory SET usageCount = usageCount + 1, updatedAt = ? WHERE id = ?').run(now, id);
      db.close();
      return;
    }
    const rows = readRows();
    const row = rows.find((r) => r.id === id);
    if (row) {
      row.usageCount = (row.usageCount ?? 0) + 1;
      row.updatedAt = now;
      writeRows(rows);
    }
  } catch {
    /* non-critical */
  }
}

/**
 * Save a human-verified answer into the memory bank. If the same normalized
 * question already exists, the answer is updated (latest wins) and usageCount
 * is preserved. Embedding is stored as a Float32Array blob.
 */
export async function saveAnswer(questionText, answerText, { category = null, embedding = null } = {}) {
  const normalized = normalizeQuestion(questionText);
  const now = new Date().toISOString();
  const vec = embedding ?? (await embedQuestion(normalized));
  const blob = vec ? embeddingToBlob(vec) : null;

  if (storage() === 'sqlite') {
    const db = openDb();
    const existing = db.prepare('SELECT * FROM screening_qa_memory WHERE normalizedText = ?').get(normalized);
    if (existing) {
      db.prepare('UPDATE screening_qa_memory SET questionText = ?, answerText = ?, embeddingBlob = COALESCE(?, embeddingBlob), category = ?, updatedAt = ? WHERE id = ?')
        .run(String(questionText), String(answerText), blob, category ?? existing.category ?? categorize(questionText), now, existing.id);
      const row = db.prepare('SELECT * FROM screening_qa_memory WHERE id = ?').get(existing.id);
      db.close();
      return { entry: publicEntry(row), updated: true };
    }
    const id = newId();
    db.prepare('INSERT INTO screening_qa_memory (id, questionText, normalizedText, embeddingBlob, answerText, category, usageCount, createdAt, updatedAt) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(id, String(questionText), normalized, blob, String(answerText), category ?? categorize(questionText), 1, now, now);
    const row = db.prepare('SELECT * FROM screening_qa_memory WHERE id = ?').get(id);
    db.close();
    return { entry: publicEntry(row), updated: false };
  }

  const rows = readRows();
  const existing = rows.find((r) => r.normalizedText === normalized);
  if (existing) {
    existing.questionText = String(questionText);
    existing.answerText = String(answerText);
    if (blob) existing.embeddingBlob = blob;
    existing.category = category ?? existing.category ?? categorize(questionText);
    existing.updatedAt = now;
    writeRows(rows);
    return { entry: publicEntry(existing), updated: true };
  }
  const row = {
    id: newId(),
    questionText: String(questionText),
    normalizedText: normalized,
    embeddingBlob: blob,
    answerText: String(answerText),
    category: category ?? categorize(questionText),
    usageCount: 1,
    createdAt: now,
    updatedAt: now,
  };
  rows.push(row);
  writeRows(rows);
  return { entry: publicEntry(row), updated: false };
}

const newId = () => 'qa-' + Math.random().toString(36).slice(2, 10) + '-' + Date.now().toString(36);

const byUsageThenRecency = (a, b) =>
  (b.usageCount ?? 0) - (a.usageCount ?? 0) || String(b.updatedAt).localeCompare(String(a.updatedAt));

export async function listMemory() {
  const rows = storage() === 'sqlite'
    ? (() => { const db = openDb(); const r = db.prepare('SELECT * FROM screening_qa_memory ORDER BY usageCount DESC, updatedAt DESC').all(); db.close(); return r; })()
    : readRows().sort(byUsageThenRecency);
  return rows.map(publicEntry);
}

export async function deleteMemoryEntry(id) {
  if (storage() === 'sqlite') {
    const db = openDb();
    const info = db.prepare('DELETE FROM screening_qa_memory WHERE id = ?').run(id);
    db.close();
    return { deleted: info.changes > 0 };
  }
  const rows = readRows();
  const kept = rows.filter((r) => r.id !== id);
  if (kept.length === rows.length) return { deleted: false };
  writeRows(kept);
  return { deleted: true };
}

export async function clearMemory() {
  if (storage() === 'sqlite') {
    const db = openDb();
    const info = db.prepare('DELETE FROM screening_qa_memory').run();
    db.close();
    return { purged: info.changes };
  }
  const purged = readRows().length;
  writeRows([]);
  return { purged };
}
