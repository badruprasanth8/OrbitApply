import { describe, expect, it } from 'vitest';
// @ts-ignore — plain-ESM module without type declarations
import { buildRequisitionAnalytics, explainPool } from './analytics.mjs';
// @ts-ignore
import { getHiringDb, closeHiringDb } from './store.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function seededDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hiring-analytics-'));
  process.env.ORBIT_DATA_DIR = dir;
  const db = getHiringDb();
  const now = new Date().toISOString();
  db.prepare('INSERT INTO clients (id, name, createdAt, updatedAt) VALUES (?, ?, ?, ?)').run('cli1', 'Client', now, now);
  db.prepare('INSERT INTO projects (id, clientId, name, status, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?)').run('prj1', 'cli1', 'Project', 'active', now, now);
  db.prepare('INSERT INTO vendors (id, name, createdAt, updatedAt) VALUES (?, ?, ?, ?)').run('ven1', 'Vendor A', now, now);
  db.prepare(`INSERT INTO requisitions (id, projectId, title, jdText, requirements, status, createdAt, updatedAt)
    VALUES (?, ?, ?, ?, ?, 'open', ?, ?)`).run(
    'req1', 'prj1', 'Platform Engineer', 'jd',
    JSON.stringify([{ skill: 'Kubernetes', level: 'must' }, { skill: 'Go', level: 'nice' }]),
    now, now,
  );
  const insertCandidate = db.prepare('INSERT INTO candidates (id, displayName, nameKey, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?)');
  const insertDoc = db.prepare('INSERT INTO documents (id, candidateId, sha256, fileName, fileType, text, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const insertMatch = db.prepare(`INSERT INTO matches (requisitionId, candidateId, documentId, requisitionRevision, engineVersion, score, gateRank, result, createdAt)
    VALUES ('req1', ?, ?, 1, 'rules-1', ?, 0, ?, ?)`);
  const rows = [
    { id: 'c1', score: 90, items: [{ skill: 'Kubernetes', found: true }, { skill: 'Go', found: true }] },
    { id: 'c2', score: 50, items: [{ skill: 'Kubernetes', found: true }, { skill: 'Go', found: false }] },
    { id: 'c3', score: 30, items: [{ skill: 'Kubernetes', found: false }, { skill: 'Go', found: false }] },
  ];
  for (const row of rows) {
    insertCandidate.run(row.id, `Person ${row.id}`, row.id, now, now);
    insertDoc.run(`d${row.id}`, row.id, `sha-${row.id}`, 'r.txt', 'txt', 'resume text', now);
    insertMatch.run(row.id, `d${row.id}`, row.score, JSON.stringify({ items: row.items }), now);
  }
  db.prepare(`INSERT INTO submissions (id, candidateId, requisitionId, vendorId, stage, isOwner, submittedAt, updatedAt)
    VALUES ('sub1', 'c1', 'req1', 'ven1', 'interview', 1, '2026-12-20T10:00:00Z', ?)`).run(now);
  db.prepare(`INSERT INTO submissions (id, candidateId, requisitionId, vendorId, stage, isOwner, submittedAt, updatedAt)
    VALUES ('sub2', 'c2', 'req1', 'ven1', 'received', 0, '2026-12-22T10:00:00Z', ?)`).run(now);
  return db;
}

describe('buildRequisitionAnalytics', () => {
  it('aggregates scores, coverage, funnel and vendors from real records', () => {
    const db = seededDb();
    // @ts-ignore
    const analytics = buildRequisitionAnalytics(db, 'req1');
    expect(analytics.totals.candidatesMatched).toBe(3);
    expect(analytics.totals.topScore).toBe(90);
    expect(analytics.totals.avgScore).toBe(57);
    const bucket = analytics.scoreDistribution.find((b: any) => b.range === '80–100');
    expect(bucket.count).toBe(1);
    const kube = analytics.requirementCoverage.find((r: any) => r.skill === 'Kubernetes');
    expect(kube.candidates).toBe(2);
    expect(kube.percent).toBe(67);
    const interview = analytics.funnel.find((f: any) => f.stage === 'interview');
    expect(interview.count).toBe(1);
    expect(analytics.vendors[0].name).toBe('Vendor A');
    expect(analytics.vendors[0].submissions).toBe(2);
    expect(analytics.weeklySubmissions.length).toBeGreaterThan(0);
    closeHiringDb();
  });

  it('counts gate statuses from the true stored status — unknowns never read as passes', () => {
    const db = seededDb();
    const now = new Date().toISOString();
    // gateRank deliberately tiers unknown with pass for ordering; counting by
    // rank inflated pass-counts. seed one of each true status sharing rank 0.
    db.prepare('INSERT INTO candidates (id, displayName, nameKey, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?)').run('c4', 'Person c4', 'c4', now, now);
    db.prepare('INSERT INTO documents (id, candidateId, sha256, fileName, fileType, text, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)').run('dc4', 'c4', 'sha-c4', 'r.txt', 'txt', 'resume text', now);
    db.prepare(`INSERT INTO matches (requisitionId, candidateId, documentId, requisitionRevision, engineVersion, score, gateRank, result, createdAt)
      VALUES ('req1', 'c4', 'dc4', 1, 'rules-1', 70, 2, ?, ?)`).run(JSON.stringify({ gateStatus: 'fail', items: [] }), now);
    db.prepare(`UPDATE matches SET result = ? WHERE candidateId = 'c1'`).run(JSON.stringify({ gateStatus: 'pass', items: [{ skill: 'Kubernetes', found: true }, { skill: 'Go', found: true }] }));
    db.prepare(`UPDATE matches SET result = ? WHERE candidateId = 'c2'`).run(JSON.stringify({ gateStatus: 'unknown', items: [{ skill: 'Kubernetes', found: true }, { skill: 'Go', found: false }] }));
    db.prepare(`UPDATE matches SET result = ? WHERE candidateId = 'c3'`).run(JSON.stringify({ gateStatus: 'unknown', items: [{ skill: 'Kubernetes', found: false }, { skill: 'Go', found: false }] }));
    // @ts-ignore
    const analytics = buildRequisitionAnalytics(db, 'req1');
    expect(analytics.totals.gateCounts).toEqual({ pass: 1, unknown: 2, fail: 1 });
    closeHiringDb();
  });

  it('returns null for an unknown requisition', () => {
    const db = seededDb();
    // @ts-ignore
    expect(buildRequisitionAnalytics(db, 'nope')).toBeNull();
    closeHiringDb();
  });
});

const baseAnalytics = {
  title: 'Platform Engineer',
  totals: { candidatesMatched: 3, avgScore: 57, topScore: 90, activeSubmissions: 2, gateCounts: { pass: 3, unknown: 0, fail: 0 } },
  scoreDistribution: [{ range: '80–100', count: 1 }],
  requirementCoverage: [
    { skill: 'Kubernetes', level: 'must', candidates: 2, percent: 67 },
    { skill: 'Go', level: 'nice', candidates: 1, percent: 33 },
  ],
  funnel: [{ stage: 'received', count: 1 }, { stage: 'interview', count: 1 }],
  vendors: [{ name: 'Vendor A', submissions: 2, avgScore: 70 }],
  weeklySubmissions: [],
};

describe('explainPool trust shield', () => {
  it('accepts a well-formed llm narrative', async () => {
    const chat = async () => ({
      ok: true,
      provider: 'test',
      content: JSON.stringify({
        summary: 'The pool of 3 candidates averages 57 out of 100. Kubernetes coverage is strong at 67 percent while Go lags at 33 percent.',
        mentionedSkills: ['kubernetes', 'go'],
      }),
    });
    // @ts-ignore
    const out = await explainPool(baseAnalytics, { chat });
    expect(out.source).toBe('llm');
  });

  it('rejects invented numbers', async () => {
    const chat = async () => ({
      ok: true,
      provider: 'test',
      content: JSON.stringify({ summary: 'An impressive 12 candidates averaging 95.', mentionedSkills: [] }),
    });
    // @ts-ignore
    const out = await explainPool(baseAnalytics, { chat });
    expect(out.source).toBe('rules');
    expect(out.llmError).toContain('number-not-in-evidence');
  });

  it('rejects out-of-scope skills', async () => {
    const chat = async () => ({
      ok: true,
      provider: 'test',
      content: JSON.stringify({ summary: 'Candidates average 57 with strong Rust depth.', mentionedSkills: ['rust'] }),
    });
    // @ts-ignore
    const out = await explainPool(baseAnalytics, { chat });
    expect(out.source).toBe('rules');
  });

  it('falls back honestly when the provider is down', async () => {
    const chat = async () => ({ ok: false, error: 'connection refused' });
    // @ts-ignore
    const out = await explainPool(baseAnalytics, { chat });
    expect(out.source).toBe('rules');
    expect(out.summary).toContain('3 candidates matched');
    expect(out.summary).toContain('Kubernetes 67%');
  });

  it('rejects undeclared invented skills in the prose', async () => {
    const chat = async () => ({
      ok: true,
      provider: 'test',
      // Rust never appears in mentionedSkills — the scan must catch it in prose
      content: JSON.stringify({ summary: 'Candidates averaging 57 show Rust depth.', mentionedSkills: [] }),
    });
    // @ts-ignore
    const out = await explainPool(baseAnalytics, { chat });
    expect(out.source).toBe('rules');
    expect(out.llmError).toContain('skill-not-in-evidence');
  });

  it('rejects a correct-but-misattached candidate count', async () => {
    const chat = async () => ({
      ok: true,
      provider: 'test',
      // 90 exists in the facts as the top score — but not as the pool size
      content: JSON.stringify({ summary: 'All 90 candidates average 57.', mentionedSkills: [] }),
    });
    // @ts-ignore
    const out = await explainPool(baseAnalytics, { chat });
    expect(out.source).toBe('rules');
    expect(out.llmError).toContain('wrong-candidate-count');
  });

  it('accepts legitimate subgroup counts and vendor averages', async () => {
    const chat = async () => ({
      ok: true,
      provider: 'test',
      // 1 candidate in interview and vendor avg 70 are valid subgroup figures
      content: JSON.stringify({
        summary: 'The pool of 3 candidates averages 57 out of 100. 1 candidate is in interview, and Vendor A averaging 70 sends quality.',
        mentionedSkills: [],
      }),
    });
    // @ts-ignore
    const out = await explainPool(baseAnalytics, { chat });
    expect(out.source).toBe('llm');
  });

  it('rejects a strongest-coverage claim that contradicts the data', async () => {
    const chat = async () => ({
      ok: true,
      provider: 'test',
      // Go at 33% is the weakest coverage — calling it strongest must fall back
      content: JSON.stringify({ summary: 'The pool of 3 candidates averages 57 out of 100. Strongest coverage was Go at 33%.', mentionedSkills: ['go'] }),
    });
    // @ts-ignore
    const out = await explainPool(baseAnalytics, { chat });
    expect(out.source).toBe('rules');
    expect(out.llmError).toContain('strongest-claim-mismatch');
  });

  it('accepts a correct strongest/weakest ordering', async () => {
    const chat = async () => ({
      ok: true,
      provider: 'test',
      content: JSON.stringify({ summary: 'The pool of 3 candidates averages 57 out of 100. Strongest coverage was Kubernetes at 67%, weakest was Go at 33%.', mentionedSkills: ['kubernetes', 'go'] }),
    });
    // @ts-ignore
    const out = await explainPool(baseAnalytics, { chat });
    expect(out.source).toBe('llm');
  });

  it('does not reject correct rankings phrased with the percentage first', async () => {
    const chat = async () => ({
      ok: true,
      provider: 'test',
      // percentage precedes 'strongest'; the next sentence's weakest figure
      // must not be misread as the strongest claim
      content: JSON.stringify({ summary: 'Coverage of 67% for Kubernetes is the strongest in the pool of 3 candidates. Weakest was Go at 33%. Average score of 57.', mentionedSkills: ['kubernetes', 'go'] }),
    });
    // @ts-ignore
    const out = await explainPool(baseAnalytics, { chat });
    expect(out.source).toBe('llm');
  });

  it('validates ranking claims naming dotted skills like Node.js', async () => {
    // fixture with a dotted skill as the strongest requirement
    const dotted = {
      ...baseAnalytics,
      requirementCoverage: [
        { skill: 'Node.js', level: 'must', candidates: 2, percent: 67 },
        { skill: 'Go', level: 'nice', candidates: 1, percent: 33 },
      ],
    };
    // correct claim must pass — the dot in Node.js must not act as a
    // sentence break that silently skips validation or misreads the figure
    const good = async () => ({
      ok: true,
      provider: 'test',
      content: JSON.stringify({ summary: 'Node.js is the strongest at 67% coverage among the 3 candidates matched. Weakest was Go at 33%. Average score of 57.', mentionedSkills: ['node.js', 'go'] }),
    });
    // @ts-ignore
    const outGood = await explainPool(dotted, { chat: good });
    expect(outGood.source).toBe('llm');

    // wrong claim must still be rejected
    const bad = async () => ({
      ok: true,
      provider: 'test',
      content: JSON.stringify({ summary: 'Node.js is the strongest at 33% coverage among the 3 candidates matched. Average score of 57.', mentionedSkills: ['node.js', 'go'] }),
    });
    // @ts-ignore
    const outBad = await explainPool(dotted, { chat: bad });
    expect(outBad.source).toBe('rules');
  });

  it('accepts multi-clause sentences carrying both extremes', async () => {
    const chat = async () => ({
      ok: true,
      provider: 'test',
      content: JSON.stringify({ summary: 'At 67% Kubernetes is the strongest in the pool of 3 candidates, while Go is the weakest at 33%. Average score of 57.', mentionedSkills: ['kubernetes', 'go'] }),
    });
    // @ts-ignore
    const out = await explainPool(baseAnalytics, { chat });
    expect(out.source).toBe('llm');
  });

  it('rejects a contradiction hidden behind a correct opening claim', async () => {
    const chat = async () => ({
      ok: true,
      provider: 'test',
      // first strongest claim correct; second one contradicts
      content: JSON.stringify({ summary: 'Kubernetes is the strongest at 67% among the 3 candidates matched. Go is also the strongest at 33%. Average score of 57.', mentionedSkills: ['kubernetes', 'go'] }),
    });
    // @ts-ignore
    const out = await explainPool(baseAnalytics, { chat });
    expect(out.source).toBe('rules');
  });

  it('flags analytics stale when matches predate the current revision', () => {
    const db = seededDb();
    db.prepare("UPDATE requisitions SET revision = 3 WHERE id = 'req1'").run();
    // @ts-ignore
    const analytics = buildRequisitionAnalytics(db, 'req1');
    expect(analytics.stale).toBe(true);
    closeHiringDb();
  });
});
