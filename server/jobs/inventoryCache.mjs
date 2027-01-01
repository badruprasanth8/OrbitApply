// scan inventory cache — the structural answer to per-IP edge throttling
// (#351). workday's edge throttles cumulatively across all tenants, so a scan
// that live-probes ~100 workday majors loses most of them to 429s every time.
// the cache inverts the economics: an employer probed once stays visible for
// hours, repeat scans cost zero edge pressure, and the background refresher
// spreads what pressure remains across time instead of concentrating it in
// the seconds a scan runs.
//
// correctness rules that shaped the design:
// - rows are cached AFTER withMeta, role-filtered again at read time — a row
//   cached under one role search must never surface as noise in another
//   (the head-noun precision fix regresses otherwise).
// - empty results cache with a short TTL: a throttled employer must not be
//   hammered every scan, but must recover fast when the ban lifts.
// - the store is per-workspace: desktop/self-host scans stop re-probing
//   entirely; hosted tenants each hold their own (the fleet-wide shared
//   cache is the cloud-layer follow-up).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.ORBIT_DATA_DIR ? path.resolve(process.env.ORBIT_DATA_DIR) : path.join(__dirname, '..', '..', 'data');
const CACHE_FILE = path.join(DATA_DIR, 'inventory-cache.json');

// postings live for weeks; 12h freshness halves edge pressure per day at
// worst while never showing meaningfully stale inventory. empties recover
// fast — a 429 ban lifting should surface the employer within the hour.
const FRESH_TTL_MS = 12 * 60 * 60 * 1000;
const EMPTY_TTL_MS = 45 * 60 * 1000;

function readStore() {
  try {
    const raw = fs.readFileSync(CACHE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && parsed.companies ? parsed : { companies: {} };
  } catch {
    return { companies: {} };
  }
}

function writeStore(store) {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = CACHE_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(store));
    fs.renameSync(tmp, CACHE_FILE);
  } catch { /* a cache that cannot persist degrades to live-only scanning — never fatal */ }
}

export function cacheKeyFor(entry) {
  return `${entry.ats}:${entry.company}`;
}

/** rows for an employer if the cache holds them fresh — fresh empties count
 * (they suppress re-probing within the ban window). returns null on miss or
 * staleness so the caller live-probes. */
export function readCachedRows(entry, now = Date.now()) {
  const hit = readStore().companies[cacheKeyFor(entry)];
  if (!hit || !Number.isFinite(hit.fetchedAt)) return null;
  const ttl = hit.rows.length > 0 ? FRESH_TTL_MS : EMPTY_TTL_MS;
  if (now - hit.fetchedAt > ttl) return null;
  return hit.rows;
}

export function writeCachedRows(entry, rows, now = Date.now()) {
  const store = readStore();
  const key = cacheKeyFor(entry);
  const existing = store.companies[key];
  // throttling-poisoning guard (production-verified 2027-01-01): workday edge
  // throttles per-ip cumulatively, so probes randomly return empty for boards
  // that are actually full — and those empties were overwriting good cached
  // inventory, making employers (adobe, verified live with 116 open architect
  // roles) vanish from scans for hours at a time. an empty probe result is
  // evidence of throttling, never of closure: when the cache holds rows, the
  // empty write is refused and the existing inventory survives with its
  // original freshness timestamp (it still expires naturally and re-probes).
  // first-time empties DO write — a genuinely empty board must suppress
  // re-probing within the ban window.
  if (rows.length === 0 && existing && Array.isArray(existing.rows) && existing.rows.length > 0) {
    return { refused: true, kept: existing.rows.length };
  }
  store.companies[key] = { rows, fetchedAt: rows.length === 0 && existing ? existing.fetchedAt : now };
  writeStore(store);
  return { refused: false };
}

/** test isolation + user-facing 'scan fresh' controls need a way to drop
 * cached inventory; without it a test suite (or a user debugging a thin
 * scan) is at the mercy of whatever a previous run cached. */
export function clearInventoryCache() {
  writeStore({ companies: {} });
}

export function cacheStats() {
  const companies = Object.values(readStore().companies);
  return {
    employers: companies.length,
    rows: companies.reduce((n, c) => n + (c.rows?.length ?? 0), 0),
  };
}
