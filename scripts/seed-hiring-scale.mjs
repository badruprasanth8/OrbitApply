// Scale-validation seed: realistic multi-department hiring data at volume.
// Direct-DB seeding (same write paths as the API) into a fresh ORBIT_DATA_DIR,
// then latency measurements of the hot read paths at scale.
// Usage: ORBIT_DATA_DIR=/tmp/hiring-scale-data node scripts/seed-hiring-scale.mjs
import fs from 'node:fs';
import path from 'node:path';
import { audit, getHiringDb, now } from '../server/hiring/store.mjs';
import { ENGINE_VERSION, matchResume } from '../server/hiring/match.mjs';

const directory = process.env.ORBIT_DATA_DIR ?? '/tmp/hiring-scale-data';
fs.mkdirSync(directory, { recursive: true });
const db = getHiringDb();
const timestamp = now();

const DEPARTMENTS = [
  {
    client: 'Northstar Labs', project: 'Platform Refresh', teams: ['Application Engineering', 'Developer Experience'],
    jds: [
      { title: 'Senior Product Engineer', skills: ['React', 'TypeScript', 'Node.js', 'PostgreSQL', 'GraphQL'], nice: ['Docker', 'AWS'] },
      { title: 'Staff Backend Engineer', skills: ['Go', 'Kafka', 'PostgreSQL', 'Kubernetes', 'gRPC'], nice: ['Terraform', 'AWS'] },
      { title: 'DevOps Engineer', skills: ['Kubernetes', 'Terraform', 'AWS', 'Docker', 'CI/CD'], nice: ['Python', 'Go'] },
    ],
  },
  {
    client: 'Northstar Labs', project: 'Data Foundations', teams: ['Data Platform', 'Analytics Engineering'],
    jds: [
      { title: 'Data Platform Engineer', skills: ['Python', 'Kafka', 'Kubernetes', 'PostgreSQL', 'Spark'], nice: ['Terraform', 'Airflow'] },
      { title: 'ML Engineer', skills: ['Python', 'PyTorch', 'MLflow', 'Docker', 'SQL'], nice: ['Kubernetes', 'AWS'] },
    ],
  },
  {
    client: 'Cedar Grove Health', project: 'Member Experience', teams: ['Product Engineering', 'Mobile'],
    jds: [
      { title: 'React Native Engineer', skills: ['React Native', 'TypeScript', 'GraphQL', 'Jest'], nice: ['Swift', 'Kotlin'] },
      { title: 'QA Automation Engineer', skills: ['Cypress', 'Playwright', 'TypeScript', 'CI/CD'], nice: ['Python', 'Docker'] },
    ],
  },
  {
    client: 'Cedar Grove Health', project: 'Clinical Analytics', teams: ['Research Data', 'Security'],
    jds: [
      { title: 'Clinical Data Analyst', skills: ['SQL', 'Python', 'Tableau', 'Statistics'], nice: ['R', 'dbt'] },
      { title: 'Security Engineer', skills: ['SIEM', 'Python', 'Network Security', 'Incident Response'], nice: ['AWS', 'Go'] },
      { title: 'Site Reliability Engineer', skills: ['Kubernetes', 'AWS', 'Terraform', 'Python', 'Observability'], nice: ['Go', 'Kafka'] },
    ],
  },
];

// archetype skill pools per department flavour — resumes draw from these with noise
const ARCHETYPES = {
  frontend: ['React', 'TypeScript', 'JavaScript', 'CSS', 'GraphQL', 'Jest', 'Node.js', 'Next.js', 'Redux', 'Webpack'],
  backend: ['Go', 'Kafka', 'PostgreSQL', 'Kubernetes', 'gRPC', 'Docker', 'Redis', 'SQL', 'AWS', 'Terraform'],
  devops: ['Kubernetes', 'Terraform', 'AWS', 'Docker', 'CI/CD', 'Python', 'Bash', 'Observability', 'Ansible', 'Linux'],
  data: ['Python', 'SQL', 'Spark', 'Kafka', 'Airflow', 'dbt', 'Tableau', 'Statistics', 'PostgreSQL', 'Kubernetes'],
  ml: ['Python', 'PyTorch', 'MLflow', 'Docker', 'SQL', 'TensorFlow', 'Kubernetes', 'AWS', 'Statistics', 'Spark'],
  mobile: ['React Native', 'TypeScript', 'GraphQL', 'Jest', 'Swift', 'Kotlin', 'Redux', 'CI/CD'],
  qa: ['Cypress', 'Playwright', 'TypeScript', 'CI/CD', 'Python', 'Docker', 'Jest', 'Selenium'],
  security: ['SIEM', 'Python', 'Network Security', 'Incident Response', 'AWS', 'Linux', 'Go', 'Docker'],
};
const archetypeKeys = Object.keys(ARCHETYPES);
const FIRST = ['Aarav', 'Meera', 'Kiran', 'Priya', 'Rohan', 'Anaya', 'Vikram', 'Sara', 'Dev', 'Isha', 'Arjun', 'Nina', 'Kabir', 'Tara', 'Aditya', 'Lena'];
const LAST = ['Sharma', 'Patel', 'Nguyen', 'Garcia', 'Kim', 'Singh', 'Brown', 'Khan', 'Lopez', 'Iyer', 'Chen', 'Das'];
const VENDORS = ['Harbor Talent', 'Pinecone Recruiting', 'Summit Search'];
const STAGES = ['received', 'received', 'received', 'shortlisted', 'shortlisted', 'interview', 'offer', 'placed', 'rejected'];

const mulberry = (seed) => () => {
  seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const rand = mulberry(42);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const pickN = (arr, n) => {
  const copy = [...arr];
  const out = [];
  while (out.length < n && copy.length > 0) out.push(copy.splice(Math.floor(rand() * copy.length), 1)[0]);
  return out;
};

function resumeText(name, skills, archetype, index) {
  const lines = [
    `${name}`,
    `Skills: ${skills.join(', ')}`,
    '',
    'Experience',
  ];
  const years = 3 + Math.floor(rand() * 12);
  for (let i = 0; i < 3; i += 1) {
    const skill = pick(skills);
    lines.push(`- ${2015 + i * 3}-${2018 + i * 3}: ${pick(['Senior', 'Lead', ''])} ${archetype} engineer at ${pick(['Initech', 'Globex', 'Umbrella', 'Hooli', 'Stark Industries'])} — built ${skill} systems serving ${1 + Math.floor(rand() * 40)}k users`);
  }
  lines.push(`- ${years} years of professional experience`);
  for (let filler = 0; filler < 30; filler += 1) {
    lines.push(`- Delivered project milestone ${filler + 1} for index ${index} across ${pick(['two', 'three', 'four'])} teams`);
  }
  return lines.join('\n');
}

const counts = { requisitions: 0, candidates: 0, documents: 0, matches: 0, submissions: 0 };
const started = performance.now();

db.transaction(() => {
  const ts = timestamp;
  const insClient = db.prepare('INSERT INTO clients (id,name,createdAt,updatedAt) VALUES (?,?,?,?)');
  const insProject = db.prepare('INSERT INTO projects (id,clientId,name,createdAt,updatedAt) VALUES (?,?,?,?,?)');
  const insTeam = db.prepare('INSERT INTO teams (id,projectId,name,leadName,createdAt,updatedAt) VALUES (?,?,?,?,?,?)');
  const insReq = db.prepare(`INSERT INTO requisitions (id,projectId,teamId,title,jdText,requirements,gates,status,revision,createdAt,updatedAt)
    VALUES (?,?,?,?,?,?,'{}','open',1,?,?)`);
  const insVendor = db.prepare('INSERT INTO vendors (id,name,contactName,contactEmail,createdAt,updatedAt) VALUES (?,?,?,?,?,?)');
  const insCandidate = db.prepare('INSERT INTO candidates (id,displayName,nameKey,facts,createdAt,updatedAt) VALUES (?,?,?,?,?,?)');
  const insDoc = db.prepare(`INSERT INTO documents (id,candidateId,sha256,fileName,fileType,text,createdAt)
    VALUES (?,?,?,'resume.txt','text',?,?)`);
  const insMatch = db.prepare(`INSERT INTO matches
    (requisitionId,candidateId,documentId,requisitionRevision,engineVersion,score,gateRank,result,createdAt)
    VALUES (?,?,?,1,?,?,?,?,?)`);
  const insSub = db.prepare(`INSERT INTO submissions
    (id,candidateId,requisitionId,vendorId,stage,isOwner,submittedAt,updatedAt)
    VALUES (?,?,?,?,?,0,?,?)`);

  const requisitions = [];
  const teamRows = [];
  let di = 0;
  for (const dept of DEPARTMENTS) {
    di += 1;
    const clientId = `scale_client_${di}`;
    insClient.run(clientId, dept.client, ts, ts);
    const projectId = `scale_project_${di}`;
    insProject.run(projectId, clientId, dept.project, ts, ts);
    dept.teams.forEach((teamName, ti) => {
      const teamId = `scale_team_${di}_${ti}`;
      insTeam.run(teamId, projectId, teamName, pick(FIRST) + ' ' + pick(LAST), ts, ts);
      teamRows.push({ teamId, projectId });
    });
    dept.jds.forEach((jd, ji) => {
      const reqId = `scale_req_${di}_${ji}`;
      const requirements = [
        ...jd.skills.map((skill) => ({ skill, level: 'must', aliases: [] })),
        ...jd.nice.map((skill) => ({ skill, level: 'nice', aliases: [] })),
      ];
      const teamId = teamRows.filter((t) => t.projectId === projectId).map((t) => t.teamId)[ji % dept.teams.length];
      insReq.run(reqId, projectId, teamId, jd.title, `${jd.title} — ${jd.skills.join(', ')}`, JSON.stringify(requirements), ts, ts);
      requisitions.push({ id: reqId, requirements, title: jd.title });
      counts.requisitions += 1;
    });
  }
  const vendorIds = VENDORS.map((name, vi) => {
    const id = `scale_vendor_${vi}`;
    insVendor.run(id, name, pick(FIRST), `${name.split(' ')[0].toLowerCase()}@example.test`, ts, ts);
    return id;
  });

  // 150 crafted candidates across archetypes + bulk to 2000 total
  const CRAFTED = 150;
  const TOTAL = 2000;
  const candidates = [];
  for (let index = 0; index < TOTAL; index += 1) {
    const crafted = index < CRAFTED;
    const archetype = pick(archetypeKeys);
    const pool = ARCHETYPES[archetype];
    const skills = crafted ? pickN(pool, 3 + Math.floor(rand() * (pool.length - 3))) : pickN(pool, 2 + Math.floor(rand() * 3));
    const name = `${pick(FIRST)} ${pick(LAST)}`;
    const candidateId = `scale_cand_${String(index).padStart(5, '0')}`;
    const text = resumeText(name, skills, archetype, index);
    insCandidate.run(candidateId, name, name.toLowerCase(), '{}', ts, ts);
    insDoc.run(`scale_doc_${index}`, candidateId, `sha-scale-${index}`, text, ts);
    candidates.push({ candidateId, documentId: `scale_doc_${index}`, text });
    counts.candidates += 1;
    counts.documents += 1;
  }

  // match every requisition against every candidate — the realistic pool scan
  for (const req of requisitions) {
    for (const cand of candidates) {
      const result = matchResume({ text: cand.text, requirements: req.requirements, gates: {}, facts: {}, rate: null });
      const gateRank = result.gateStatus === 'pass' ? 0 : result.gateStatus === 'unknown' ? 1 : 2;
      insMatch.run(req.id, cand.candidateId, cand.documentId, ENGINE_VERSION, result.score, gateRank, JSON.stringify(result), ts);
      counts.matches += 1;
    }
    audit(db, 'match.run', 'requisition', req.id, { computed: candidates.length, reused: 0, total: candidates.length });
  }

  // submissions spread across funnel stages and vendors, biased to higher scorers
  let subIndex = 0;
  for (const req of requisitions) {
    const top = db.prepare(`SELECT candidateId, score FROM matches WHERE requisitionId = ? ORDER BY score DESC LIMIT 60`).all(req.id);
    for (const row of top.slice(0, 20 + Math.floor(rand() * 30))) {
      const stage = pick(STAGES);
      const created = new Date(Date.now() - Math.floor(rand() * 8) * 7 * 86400000).toISOString();
      insSub.run(`scale_sub_${subIndex}`, row.candidateId, req.id, pick(vendorIds), stage, created, ts);
      subIndex += 1;
      counts.submissions += 1;
    }
  }
})();

console.log(`seeded in ${Math.round(performance.now() - started)} ms`);
console.log(JSON.stringify(counts, null, 1));

// latency measurements at scale
const measure = (label, fn) => {
  const durations = [];
  for (let i = 0; i < 30; i += 1) {
    const start = performance.now();
    fn();
    durations.push(performance.now() - start);
  }
  durations.sort((a, b) => a - b);
  console.log(`${label}: p50 ${durations[15].toFixed(1)} ms, p95 ${durations[28].toFixed(1)} ms`);
};

const firstReq = 'scale_req_1_0';
measure('matches page-1 keyset (2000 pool)', () =>
  db.prepare(`SELECT candidateId FROM matches WHERE requisitionId = ? ORDER BY gateRank ASC, score DESC, candidateId ASC LIMIT 50`).all(firstReq));
measure('FTS search kubernetes+terraform', () =>
  db.prepare(`SELECT documents.id FROM documents_fts JOIN documents ON documents.rowid = documents_fts.rowid WHERE documents_fts MATCH ? LIMIT 50`).all('"kubernetes" "terraform"'));
measure('candidates keyset page', () =>
  db.prepare(`SELECT id FROM candidates WHERE archivedAt IS NULL ORDER BY id LIMIT 50`).all());

const { buildRequisitionAnalytics } = await import('../server/hiring/analytics.mjs');
measure('cockpit analytics aggregation', () => buildRequisitionAnalytics(db, firstReq));
const analytics = buildRequisitionAnalytics(db, firstReq);
console.log(`cockpit sample: matched=${analytics.totals.candidatesMatched} avg=${analytics.totals.avgScore} top=${analytics.totals.topScore} coverage rows=${analytics.requirementCoverage.length} funnel rows=${analytics.funnel.length} vendors=${analytics.vendors.length} weeks=${analytics.weeklySubmissions.length}`);
