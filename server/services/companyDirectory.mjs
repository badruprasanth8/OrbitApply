/**
 * Company Directory — Top-companies targeting database.
 *
 * SQLite table `company_directory` seeded with real companies (India GCCs,
 * startups, enterprises + global remote leaders). Supports filtered, paginated
 * queries and ONNX semantic resume-affinity scoring with cached embeddings
 * (embeddingBlob column — computed lazily once per company, cached forever;
 * profile embedding cached per profile hash).
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { buildCompanySeed } from '../data/companySeed.mjs';
import { loadEmployerRegistry } from './employerRegistry.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.ORBIT_DATA_DIR
  ? path.resolve(process.env.ORBIT_DATA_DIR)
  : path.join(__dirname, '..', '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'orbit-state.db');

const require = createRequire(import.meta.url);

import fs from 'node:fs';
import { createHash } from 'node:crypto';
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

/* Shared connection singleton — better-sqlite3 is synchronous within the
   process, so one warm connection serves every query. Opening+closing a
   connection per query cost ~5ms each time and defeated the OS page cache;
   at 10k-row scale that alone blew the 25ms query budget. */
let _db = null;
function openDb() {
  if (_db) return _db;
  const Database = require('better-sqlite3');
  const db = new Database(DB_FILE);
  db.pragma('journal_mode = WAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS company_directory (
      id TEXT PRIMARY KEY,
      name TEXT,
      city TEXT,
      country TEXT,
      industry TEXT,
      size TEXT,
      atsPortal TEXT,
      careersUrl TEXT,
      embeddingBlob BLOB,
      seededAt TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_company_city ON company_directory(city);
    CREATE INDEX IF NOT EXISTS idx_company_industry ON company_directory(industry);
    CREATE INDEX IF NOT EXISTS idx_company_portal ON company_directory(atsPortal);
    CREATE INDEX IF NOT EXISTS idx_company_name ON company_directory(name);
  `);
  _db = db;
  return db;
}

let seeded = false;
let _seededCount = 0;

/** Collision-free deterministic id � sha256 of the full (name, city) key. */
export function companyId(name, city) {
  return 'co-' + createHash('sha256').update(String(name) + '|' + String(city)).digest('hex').slice(0, 20);
}

/** Idempotent seed — upserts by (name, city) so reseeding never duplicates. Returns row count.
 * Cheap after first success: seeds are static build-time data, so a process that
 * already seeded skips the 1000-row upsert transaction (previously this ran on
 * EVERY /api/companies request and alone cost more than the 25ms query budget). */
export function seedCompanyDirectory() {
  if (seeded) return _seededCount;
  const db = openDb();
  const rows = buildCompanySeed();
  // Merge community employer registry (employers/*.json) — valid entries only,
  // deduped against the built-in seed by (name, city).
  const registry = loadEmployerRegistry();
  const seedKeys = new Set(rows.map((r) => r.name.toLowerCase() + '|' + r.city.toLowerCase()));
  for (const entry of registry.entries) {
    const key = entry.name.toLowerCase() + '|' + entry.city.toLowerCase();
    if (!seedKeys.has(key)) { rows.push(entry); seedKeys.add(key); }
  }
  if (registry.skipped.length) console.warn('[employer-registry] skipped invalid entries:', registry.skipped.map((x) => x.file).join(', '));
  // One-time migration: legacy truncated-base64 ids collided across distinct (name, city)
  // pairs (e.g. Schneider Electric Bengaluru vs Hyderabad). The table is purely seed-derived
  // with no user data, so legacy-scheme rows are regenerated under collision-free hash ids.
  const probe = db.prepare('SELECT 1 AS ok FROM company_directory WHERE id = ?').get(companyId('Razorpay', 'Bengaluru'));
  const existing = db.prepare('SELECT COUNT(*) AS n FROM company_directory').get().n;
  if (existing > 0 && !probe) {
    db.prepare('DELETE FROM company_directory').run();
  }
  const now = new Date().toISOString();
  const upsert = db.prepare(`INSERT INTO company_directory (id, name, city, country, industry, size, atsPortal, careersUrl, seededAt)
    VALUES (@id, @name, @city, @country, @industry, @size, @atsPortal, @careersUrl, @seededAt)
    ON CONFLICT(id) DO NOTHING`);
  const tx = db.transaction((items) => {
    for (const r of items) {
      const id = companyId(r.name, r.city);
      upsert.run({ id, ...r, seededAt: now });
    }
  });
  tx(rows);
  const count = db.prepare('SELECT COUNT(*) AS n FROM company_directory').get().n;

  seeded = true;
  _seededCount = count;
  return count;
}

export function companyCount() {
  const db = openDb();
  const n = db.prepare('SELECT COUNT(*) AS n FROM company_directory').get().n;

  return n;
}

/* ---------- filter-result cache (endpoint hot path) ---------- */

/** Cheap data-version probe: row count + latest seed watermark. Any directory
 * mutation changes the version, which invalidates every cached filter view. */
export function companyDirectoryVersion() {
  if (!seeded) seedCompanyDirectory();
  const db = openDb();
  // MAX(rowid) is index-instant; the directory is append-only in practice, so the
  // rowid watermark is an honest mutation detector. COUNT(*)/MAX(seededAt) full-scan
  // 10k+ rows and alone cost more than the entire 25ms query budget.
  const row = db.prepare('SELECT MAX(rowid) AS r, COUNT(*) AS n FROM company_directory').get();
  return `${row.n}:${row.r ?? 0}`;
}

const _resultCache = new Map();
const RESULT_CACHE_CAP = 40;

export function companyResultCacheGet(key) {
  const hit = _resultCache.get(key);
  if (!hit) return null;
  // LRU refresh
  _resultCache.delete(key);
  _resultCache.set(key, hit);
  return hit;
}

export function companyResultCacheSet(key, rows) {
  if (_resultCache.size >= RESULT_CACHE_CAP) {
    _resultCache.delete(_resultCache.keys().next().value);
  }
  _resultCache.set(key, rows);
}

/** Unpaginated filtered scan — every matching row, ordered by name. The endpoint
 * uses this so affinity scoring covers the full result set exactly once. */
export function queryCompanyRows({ search = '', city = '', industry = '', atsPortal = '', locations = [] } = {}) {
  if (!seeded) seedCompanyDirectory();
  const db = openDb();
  const where = [];
  const params = {};
  if (search) {
    where.push('(name LIKE @search OR industry LIKE @search OR city LIKE @search)');
    params.search = `%${search}%`;
  }
  if (city) {
    where.push('city = @city COLLATE NOCASE');
    params.city = city;
  }
  if (locations.length > 0) {
    const ph = locations.map((_, i) => `@loc${i}`).join(', ');
    locations.forEach((l, i) => { params[`loc${i}`] = l; });
    where.push(`city COLLATE NOCASE IN (${ph})`);
  }
  if (industry) {
    where.push('industry = @industry');
    params.industry = industry;
  }
  if (atsPortal) {
    where.push('atsPortal = @atsPortal');
    params.atsPortal = atsPortal;
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  // embeddingBlob deliberately excluded — at 10k rows the blobs are megabytes of
  // deserialization per query; affinity scoring reads vectors from the memory cache
  return db.prepare(`SELECT id, name, city, country, industry, size, atsPortal, careersUrl, seededAt FROM company_directory ${whereSql} ORDER BY name ASC`).all(params);
}

/**
 * Filtered + paginated query.
 * filters: { search, city, industry, atsPortal, minAffinity (requires affinityMap), page, pageSize, sortByAffinity, affinityMap }
 * affinityMap: optional Map<id, score 0-100> computed by the caller — filtering/sorting
 * by affinity happens post-query in SQL-incompatible ways, so this function accepts a
 * prefiltered ordered id list when affinity sorting is active.
 */
export function queryCompanies({
  search = '',
  city = '',
  industry = '',
  atsPortal = '',
  locations = [],
  page = 1,
  pageSize = 25,
  affinityMap = null,
  minAffinity = 0,
  sortByAffinity = false,
} = {}) {
  if (!seeded) seedCompanyDirectory();
  const db = openDb();
  const where = [];
  const params = {};
  if (search) {
    where.push('(name LIKE @search OR industry LIKE @search OR city LIKE @search)');
    params.search = `%${search}%`;
  }
  if (city) {
    where.push('city = @city COLLATE NOCASE');
    params.city = city;
  }
  if (locations.length > 0) {
    const ph = locations.map((_, i) => `@loc${i}`).join(', ');
    locations.forEach((l, i) => { params[`loc${i}`] = l; });
    where.push(`city COLLATE NOCASE IN (${ph})`);
  }
  if (industry) {
    where.push('industry = @industry');
    params.industry = industry;
  }
  if (atsPortal) {
    where.push('atsPortal = @atsPortal');
    params.atsPortal = atsPortal;
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  let rows = db.prepare(`SELECT * FROM company_directory ${whereSql} ORDER BY name ASC`).all(params);


  // attach affinity + filter/sort post-query (scores live outside SQL)
  if (affinityMap instanceof Map) {
    for (const r of rows) r.affinity = affinityMap.get(r.id) ?? 0;
    if (minAffinity > 0) rows = rows.filter((r) => r.affinity >= minAffinity);
    if (sortByAffinity) rows.sort((a, b) => b.affinity - a.affinity || a.name.localeCompare(b.name));
  } else if (minAffinity > 0) {
    rows = rows.filter((r) => (r.affinity ?? 0) >= minAffinity);
  }

  const total = rows.length;
  const safeSize = Math.min(100, Math.max(1, pageSize));
  const pages = Math.max(1, Math.ceil(total / safeSize));
  const safePage = Math.min(pages, Math.max(1, page));
  const start = (safePage - 1) * safeSize;
  return {
    rows: rows.slice(start, start + safeSize),
    total,
    page: safePage,
    pageSize: safeSize,
    pages,
  };
}

export function distinctCompanyFacets() {
  if (!seeded) seedCompanyDirectory();
  const db = openDb();
  const cities = db.prepare('SELECT DISTINCT city FROM company_directory ORDER BY city').all().map((r) => r.city);
  const industries = db.prepare('SELECT DISTINCT industry FROM company_directory ORDER BY industry').all().map((r) => r.industry);
  const portals = db.prepare('SELECT DISTINCT atsPortal FROM company_directory ORDER BY atsPortal').all().map((r) => r.atsPortal);

  return { cities, industries, portals };
}

export function getCompaniesByIds(ids) {
  if (!Array.isArray(ids) || ids.length === 0) return [];
  const db = openDb();
  const ph = ids.map(() => '?').join(',');
  const rows = db.prepare(`SELECT * FROM company_directory WHERE id IN (${ph})`).all(...ids);

  return rows;
}

/* ---------- ONNX semantic affinity (cached embeddings) ---------- */

let embedderPromise = null;
let embedderFailed = false;
let _profileVecCache = null;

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

export function __setAffinityEmbedderForTests(fn) {
  embedderPromise = Promise.resolve(fn);
  embedderFailed = false;
}

function cosine(a, b) {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot;
}

async function embedText(pipe, text) {
  const out = await pipe(String(text).slice(0, 512), { pooling: 'mean', normalize: true });
  return Array.from(out.data ?? out);
}

function companyText(c) {
  return `${c.name} — ${c.industry} company in ${c.city}, ${c.country}. Size: ${c.size}.`;
}

function profileText(profile) {
  const skills = Array.isArray(profile?.skills) ? profile.skills.join(', ') : '';
  return `${profile?.headline ?? ''} ${profile?.summary ?? ''} skills: ${skills} roles: ${(profile?.targetRoles ?? []).join(', ')}`;
}

/**
 * Semantic Resume Affinity % per company — cosine of profile vs company embedding,
 * scaled to 0-100 with a soft floor of heuristic skill/industry overlap so scores
 * stay interpretable. Company embeddings are cached in SQLite; profile embedding
 * is computed once per call batch.
 */
/* In-memory embedding cache — company embeddings are immutable once computed,
 * so they are loaded from the SQLite blobs exactly once per process and then
 * cosine scoring is pure arithmetic: no deserialization in the query path. */
let _vecCache = null;
function ensureVecCache() {
  if (_vecCache) return _vecCache;
  const db = openDb();
  _vecCache = new Map();
  for (const r of db.prepare('SELECT id, embeddingBlob FROM company_directory WHERE embeddingBlob IS NOT NULL').all()) {
    const buf = Buffer.isBuffer(r.embeddingBlob) ? r.embeddingBlob : Buffer.from(r.embeddingBlob);
    _vecCache.set(r.id, Array.from(new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 4))));
  }
  return _vecCache;
}

export async function computeAffinities(companies, profile) {
  const pipe = await getEmbedder();
  const result = new Map();
  if (!companies.length) return result;

  if (!pipe) {
    // heuristic fallback: overlap of profile skills with industry/name keywords
    const skills = (profile?.skills ?? []).map((s) => String(s).toLowerCase());
    for (const c of companies) {
      const hay = `${c.name} ${c.industry}`.toLowerCase();
      const hits = skills.filter((s) => s && hay.includes(s)).length;
      result.set(c.id, Math.min(88, 42 + hits * 14 + (String(profile?.headline ?? '').toLowerCase().includes(c.industry.toLowerCase().split(' ')[0]) ? 10 : 0)));
    }
    return result;
  }

  // profile embedding cached per content hash — the ONNX forward pass costs
  // 30-100ms, dwarfing the entire rest of the query path at 10k-row scale
  const ptext = profileText(profile);
  const phash = createHash('sha1').update(ptext).digest('hex');
  if (!_profileVecCache || _profileVecCache.hash !== phash) {
    _profileVecCache = { hash: phash, vec: await embedText(pipe, ptext) };
  }
  const profileVec = _profileVecCache.vec;
  const db = openDb();
  const updateBlob = db.prepare('UPDATE company_directory SET embeddingBlob = ? WHERE id = ?');
  const vecCache = ensureVecCache();

  // embed uncached companies in batches — sequential one-at-a-time inference
  // made first-touch scoring of large directories cost minutes; batched tensor
  // inference amortizes the ONNX session overhead across 24 rows at a time
  const missing = companies.filter((c) => !vecCache.has(c.id));
  for (let b = 0; b < missing.length; b += 24) {
    const chunk = missing.slice(b, b + 24);
    try {
      const out = await pipe(chunk.map((c) => companyText(c).slice(0, 512)), { pooling: 'mean', normalize: true });
      const dims = out.dims ?? [];
      const width = dims[dims.length - 1] || 384;
      for (let k = 0; k < chunk.length; k++) {
        const vec = Array.from(out.data.slice(k * width, (k + 1) * width));
        updateBlob.run(Buffer.from(Float32Array.from(vec).buffer), chunk[k].id);
        vecCache.set(chunk[k].id, vec);
      }
    } catch {
      // batch failed — fall back to per-row so one poisoned row can't sink the rest
      for (const c of chunk) {
        try {
          const vec = await embedText(pipe, companyText(c));
          updateBlob.run(Buffer.from(Float32Array.from(vec).buffer), c.id);
          vecCache.set(c.id, vec);
        } catch { /* row stays uncached — scored at the neutral floor below */ }
      }
    }
  }

  for (const c of companies) {
    const vec = vecCache.get(c.id) ?? null;
    if (!vec) {
      result.set(c.id, 50);
      continue;
    }
    // cosine of normalized vectors → map roughly [-0.1, 0.7] band into 30-98
    const sim = cosine(profileVec, vec);
    const score = Math.round(Math.max(30, Math.min(98, ((sim + 0.05) / 0.65) * 68 + 30)));
    result.set(c.id, score);
  }

  return result;
}
