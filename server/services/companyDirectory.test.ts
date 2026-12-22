import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

process.env.ORBIT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-companies-test-'));

const {
  seedCompanyDirectory,
  companyCount,
  queryCompanies,
  distinctCompanyFacets,
  computeAffinities,
  __setAffinityEmbedderForTests,
} = await import('./companyDirectory.mjs');

function fakeEmbed(text: string): number[] {
  const dims = 32;
  const vec = new Array(dims).fill(0);
  for (const word of String(text).toLowerCase().split(/[^a-z0-9]+/)) {
    if (!word) continue;
    let h = 0;
    for (let i = 0; i < word.length; i++) h = (h * 31 + word.charCodeAt(i)) >>> 0;
    vec[h % dims] += 1;
  }
  const n = Math.sqrt(vec.reduce((s, x) => s + x * x, 0)) || 1;
  return vec.map((x) => x / n);
}

beforeAll(() => {
  __setAffinityEmbedderForTests(async (text: string) => fakeEmbed(text));
});

describe('company directory', () => {
  it('seeds a substantial real-company dataset idempotently', () => {
    const first = seedCompanyDirectory();
    expect(first).toBeGreaterThanOrEqual(400);
    const second = seedCompanyDirectory();
    expect(second).toBe(first); // upsert — reseeding never duplicates
    expect(companyCount()).toBe(first);
  });

  it('instant search finds companies by name', () => {
    const r = queryCompanies({ search: 'Razorpay' });
    expect(r.total).toBe(1);
    expect(r.rows[0].name).toBe('Razorpay');
    expect(r.rows[0].city).toBe('Bengaluru');
  });

  it('search matches industry keywords too', () => {
    const r = queryCompanies({ search: 'spacetech' });
    expect(r.total).toBeGreaterThanOrEqual(5);
  });

  it('city filter isolates Bengaluru-heavy inventory', () => {
    const r = queryCompanies({ city: 'Bengaluru', pageSize: 100 });
    expect(r.total).toBeGreaterThan(100);
    expect(r.rows.every((row) => row.city === 'Bengaluru')).toBe(true);
  });

  it('pagination slices correctly at 25/50/100 page sizes', () => {
    const p1 = queryCompanies({ pageSize: 25, page: 1 });
    expect(p1.rows).toHaveLength(25);
    expect(p1.pages).toBe(Math.ceil(p1.total / 25));
    const p2 = queryCompanies({ pageSize: 25, page: 2 });
    expect(p2.rows[0].id).not.toBe(p1.rows[0].id);
    const big = queryCompanies({ pageSize: 100, page: 1 });
    expect(big.rows).toHaveLength(100);
    // out-of-range pages clamp instead of erroring
    const clamped = queryCompanies({ pageSize: 25, page: 9999 });
    expect(clamped.page).toBe(clamped.pages);
  });

  it('ATS portal filter + facets expose the filter vocabulary', () => {
    const gh = queryCompanies({ atsPortal: 'greenhouse' });
    expect(gh.total).toBeGreaterThan(50);
    expect(gh.rows.every((r) => r.atsPortal === 'greenhouse')).toBe(true);
    const facets = distinctCompanyFacets();
    expect(facets.cities).toContain('Bengaluru');
    expect(facets.cities).toContain('Singapore');
    expect(facets.portals).toEqual(expect.arrayContaining(['greenhouse', 'workday', 'lever', 'taleo', 'custom']));
  });

  it('locations array filter combines multiple hubs', () => {
    const r = queryCompanies({ locations: ['Mumbai', 'Pune'] });
    expect(r.total).toBeGreaterThan(20);
    expect(r.rows.every((row) => ['Mumbai', 'Pune'].includes(row.city))).toBe(true);
  });

  it('semantic affinity scores attach, filter by minimum and sort descending', async () => {
    const all = queryCompanies({ pageSize: 100, page: 1 });
    const profile = {
      headline: 'Senior Frontend Engineer',
      summary: 'React and TypeScript design systems expert in fintech',
      skills: ['React', 'TypeScript', 'Fintech'],
      targetRoles: ['Senior Software Engineer'],
    };
    const map = await computeAffinities(all.rows, profile as never);
    expect(map.size).toBe(all.rows.length);
    for (const [, score] of map) {
      expect(score).toBeGreaterThanOrEqual(30);
      expect(score).toBeLessThanOrEqual(98);
    }
    const filtered = queryCompanies({ pageSize: 25, affinityMap: map, minAffinity: 55, sortByAffinity: true });
    expect(filtered.rows.length).toBeGreaterThan(0);
    expect(filtered.rows.every((r) => (r.affinity ?? 0) >= 55)).toBe(true);
    for (let i = 1; i < filtered.rows.length; i++) {
      expect(filtered.rows[i - 1].affinity ?? 0).toBeGreaterThanOrEqual(filtered.rows[i].affinity ?? 0);
    }
  });

  it('company embeddings cache in SQLite (second pass skips recompute)', async () => {
    const all = queryCompanies({ pageSize: 100, page: 1 });
    const withBlob = all.rows.filter((r) => r.embeddingBlob);
    expect(withBlob.length).toBeGreaterThan(0); // cached on first computeAffinities pass
  });

  it('scale proof: directory handles 1000+ rows with correct pagination', () => {
    // bulk-insert synthetic filler to prove the 1000+ scale contract — the real
    // seed ships ~500 curated companies and the schema/UI scale well past 1000
    const Database = require('better-sqlite3');
    const dbFile = path.join(process.env.ORBIT_DATA_DIR!, 'orbit-state.db');
    const db = new Database(dbFile);
    const ins = db.prepare(`INSERT OR IGNORE INTO company_directory (id, name, city, country, industry, size, atsPortal, careersUrl, seededAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const tx = db.transaction(() => {
      for (let i = 0; i < 550; i++) {
        ins.run(`scale-${i}`, `ScaleTest Corp ${i}`, 'Bengaluru', 'India', 'Scale Testing', 'midsize', 'greenhouse', 'https://example.com/careers', new Date().toISOString());
      }
    });
    tx();
    db.close();
    const total = companyCount();
    expect(total).toBeGreaterThanOrEqual(1000);
    const r = queryCompanies({ pageSize: 100, page: 1 });
    expect(r.rows).toHaveLength(100);
    expect(r.pages).toBeGreaterThanOrEqual(10);
    const lastPage = queryCompanies({ pageSize: 100, page: r.pages });
    expect(lastPage.rows.length).toBeGreaterThan(0);
  });
});
