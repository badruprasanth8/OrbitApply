import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _resetHiringDbForTests, audit, getHiringDb, now } from '../server/hiring/store.mjs';
import { ENGINE_VERSION, matchResume } from '../server/hiring/match.mjs';

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hiring-bench-'));
process.env.ORBIT_DATA_DIR = directory;
const db = getHiringDb();
const skills = ['React', 'Java', 'Go', 'Kafka', 'AWS', 'Kubernetes', 'Terraform', 'Python', 'SQL', 'Docker'];
const requirements = skills.map((skill, index) => ({ skill, level: index < 6 ? 'must' : 'nice' }));
const count = 10_000;
const timestamp = now();
const requisitionId = 'bench_requisition';

try {
  db.transaction(() => {
    db.prepare('INSERT INTO clients (id,name,createdAt,updatedAt) VALUES (?,?,?,?)')
      .run('bench_client', 'Benchmark client', timestamp, timestamp);
    db.prepare('INSERT INTO projects (id,clientId,name,createdAt,updatedAt) VALUES (?,?,?,?,?)')
      .run('bench_project', 'bench_client', 'Benchmark project', timestamp, timestamp);
    db.prepare(`INSERT INTO requisitions (id,projectId,title,jdText,requirements,gates,status,createdAt,updatedAt)
      VALUES (?,?,?,?,?,'{}','open',?,?)`)
      .run(requisitionId, 'bench_project', 'Benchmark role', 'Synthetic JD', JSON.stringify(requirements), timestamp, timestamp);

    const candidate = db.prepare(`INSERT INTO candidates (id,displayName,nameKey,createdAt,updatedAt)
      VALUES (?,?,?,?,?)`);
    const document = db.prepare(`INSERT INTO documents (id,candidateId,sha256,fileName,fileType,text,createdAt)
      VALUES (?,?,?,'benchmark.txt','text',?,?)`);
    for (let index = 0; index < count; index += 1) {
      const candidateId = `bench_candidate_${String(index).padStart(5, '0')}`;
      const displayName = `Person ${String(index).padStart(5, '0')}`;
      const selected = skills.filter((_, skillIndex) => (index * 7 + skillIndex * skillIndex) % 3 === 0);
      const text = `${displayName}\nSkills: ${selected.join(', ')}\n`
        + Array.from({ length: 50 }, (_, line) =>
          `- Delivered ${skills[(index + line) % skills.length]} service number ${line} across several regions`).join('\n');
      candidate.run(candidateId, displayName, displayName.toLowerCase(), timestamp, timestamp);
      document.run(`bench_doc_${index}`, candidateId, `sha256-${index}`, text, timestamp);
    }
  })();

  const candidates = db.prepare(`SELECT c.id AS candidateId, c.facts, d.id AS documentId, d.text
    FROM candidates c JOIN documents d ON d.candidateId = c.id AND d.rowid = (
      SELECT current.rowid FROM documents current WHERE current.candidateId = c.id
      ORDER BY current.createdAt DESC, current.rowid DESC LIMIT 1
    ) WHERE c.archivedAt IS NULL`).all();
  const startMatch = performance.now();
  const calculated = candidates.map((candidate) => ({
    ...candidate,
    result: matchResume({ text: candidate.text, requirements, gates: {}, facts: JSON.parse(candidate.facts), rate: null }),
  }));
  console.log(`match ${count.toLocaleString()} x 1: ${Math.round(performance.now() - startMatch)} ms`);

  const startWrite = performance.now();
  db.transaction(() => {
    const insert = db.prepare(`INSERT INTO matches
      (requisitionId,candidateId,documentId,requisitionRevision,engineVersion,score,gateRank,result,createdAt)
      VALUES (?,?,?,1,?,?,?,?,?)`);
    for (let offset = 0; offset < calculated.length; offset += 500) {
      for (const row of calculated.slice(offset, offset + 500)) {
        const gateRank = row.result.gateStatus === 'pass' ? 0 : row.result.gateStatus === 'unknown' ? 1 : 2;
        insert.run(requisitionId, row.candidateId, row.documentId, ENGINE_VERSION, row.result.score, gateRank,
          JSON.stringify(row.result), timestamp);
      }
    }
    audit(db, 'match.run', 'requisition', requisitionId, { computed: calculated.length, reused: 0, total: calculated.length });
  })();
  console.log(`write ${count.toLocaleString()} match rows: ${Math.round(performance.now() - startWrite)} ms`);

  const firstPage = db.prepare(`SELECT candidateId,gateRank,score FROM matches WHERE requisitionId = ?
    ORDER BY gateRank ASC,score DESC,candidateId ASC LIMIT ?`);
  const afterCursor = db.prepare(`SELECT candidateId,gateRank,score FROM matches WHERE requisitionId = ?
    AND (gateRank > ? OR (gateRank = ? AND (score < ? OR (score = ? AND candidateId > ?))))
    ORDER BY gateRank ASC,score DESC,candidateId ASC LIMIT ?`);
  const ranked = db.prepare(`SELECT candidateId,gateRank,score FROM matches WHERE requisitionId = ?
    ORDER BY gateRank ASC,score DESC,candidateId ASC`).all(requisitionId);
  const lastCursor = ranked.at(-51);
  const measureP95 = (label, query) => {
    const durations = [];
    for (let iteration = 0; iteration < 50; iteration += 1) {
      const started = performance.now();
      query();
      durations.push(performance.now() - started);
    }
    durations.sort((a, b) => a - b);
    console.log(`${label} p95: ${durations[47].toFixed(1)} ms`);
  };
  measureP95('keyset page first', () => firstPage.all(requisitionId, 50));
  measureP95('keyset page last', () => afterCursor.all(
    requisitionId, lastCursor.gateRank, lastCursor.gateRank, lastCursor.score, lastCursor.score, lastCursor.candidateId, 50,
  ));
  const search = db.prepare(`SELECT documents.id FROM documents_fts
    JOIN documents ON documents.rowid = documents_fts.rowid
    WHERE documents_fts MATCH ? LIMIT 50`);
  measureP95('FTS search', () => search.all('"kafka" "terraform"'));
} finally {
  _resetHiringDbForTests();
  fs.rmSync(directory, { recursive: true, force: true });
}
