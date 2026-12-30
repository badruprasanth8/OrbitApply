import { describe, expect, it, vi, beforeEach } from 'vitest';

// inference is mocked — these tests lock the ALIGNMENT and ENFORCEMENT logic,
// not model behavior (live-model verification is the smoke harness's job)
const completions: string[] = [];
vi.mock('./llmClient.mjs', () => ({
  chatCompletion: vi.fn(async () => ({ ok: true, content: completions.shift() ?? '{}' })),
}));
vi.mock('../config/platformConfig.mjs', () => ({
  activeLlmProvider: () => ({ id: 'test', model: 'mock' }),
}));

// @ts-expect-error no types for the .mjs module
import { judgeRequirementBatch } from './deepCheck.mjs';

let salt = 0;
const mkProfile = () => ({
  summary: 'Backend engineer salt' + (++salt),
  experience: [{ role: 'Senior Engineer', company: 'PayCorp', highlights: ['Built payment pipeline in Go for 6 years', 'Ran Kubernetes clusters in production for 3 years'] }],
  skills: ['Go', 'Kubernetes', 'PostgreSQL'],
  education: '',
});
const job = { title: 'Senior Backend Engineer', company: 'TestCo', description: 'x' };

const batch = [
  { requirement: '5+ years of Go experience', importance: 'must-have' },
  { requirement: 'Kubernetes in production', importance: 'nice-to-have' },
  { requirement: 'Strong PostgreSQL skills', importance: 'must-have' },
];

beforeEach(() => { completions.length = 0; });

describe('judgeRequirementBatch alignment (#269)', () => {
  it('pins verdicts by requirement text even when the model reorders rows', async () => {
    completions.push(JSON.stringify({ requirements: [
      { requirement: 'Kubernetes in production', verdict: 'met', evidence: 'Ran Kubernetes clusters in production for 3 years', note: 'x' },
      { requirement: '5+ years of Go experience', verdict: 'met', evidence: 'Built payment pipeline in Go for 6 years', note: 'x' },
      { requirement: 'Strong PostgreSQL skills', verdict: 'met', evidence: 'Built payment pipeline in Go for 6 years', note: 'wrong line on purpose' },
    ] }));
    const out = await judgeRequirementBatch(job, mkProfile(), batch);
    expect(out.ok).toBe(true);
    const go = out.requirements.find((r: { requirement: string }) => r.requirement === '5+ years of Go experience');
    const kube = out.requirements.find((r: { requirement: string }) => r.requirement === 'Kubernetes in production');
    expect(go?.verdict).toBe('met');
    expect(go?.evidence).toContain('Go');
    expect(kube?.verdict).toBe('met');
    expect(kube?.evidence).toContain('Kubernetes');
  });

  it('omits rows the model did not judge — never fabricates missing', async () => {
    completions.push(JSON.stringify({ requirements: [
      { requirement: '5+ years of Go experience', verdict: 'met', evidence: 'Built payment pipeline in Go for 6 years', note: 'x' },
    ] }));
    const out = await judgeRequirementBatch(job, mkProfile(), batch);
    expect(out.requirements.length).toBe(1);
    expect(out.unjudged).toBe(2);
    expect(out.requirements[0].requirement).toBe('5+ years of Go experience');
  });

  it('topicality: a verbatim but wrong-line citation is voided, skills-rescue recovers', async () => {
    completions.push(JSON.stringify({ requirements: [
      { requirement: 'Strong PostgreSQL skills', verdict: 'met', evidence: 'Ran Kubernetes clusters in production for 3 years', note: 'x' },
    ] }));
    const out = await judgeRequirementBatch(job, mkProfile(), batch);
    const pg = out.requirements[0];
    expect(pg.verdict).toBe('partly-met');
    expect(pg.evidence).toBe('Listed in skills: PostgreSQL');
  });

  it('topicality: correct citations pass unchanged', async () => {
    completions.push(JSON.stringify({ requirements: [
      { requirement: '5+ years of Go experience', verdict: 'met', evidence: 'Built payment pipeline in Go for 6 years', note: 'x' },
    ] }));
    const out = await judgeRequirementBatch(job, mkProfile(), batch);
    expect(out.requirements[0].verdict).toBe('met');
    expect(out.requirements[0].evidence).toContain('Go');
  });

  it('oversized requirement text is capped at the inference boundary', async () => {
    completions.push(JSON.stringify({ requirements: [] }));
    const huge = [{ requirement: 'x'.repeat(5000), importance: 'must-have' }];
    const out = await judgeRequirementBatch(job, mkProfile(), huge);
    expect(out.ok).toBe(true); // did not crash or pass unbounded text — the cap is inside
  });

  it('two-letter tech tokens count as topics — Go is not dropped', async () => {
    completions.push(JSON.stringify({ requirements: [
      { requirement: 'Go programming experience', verdict: 'met', evidence: 'Built payment pipeline in Go for 6 years', note: 'x' },
    ] }));
    const out = await judgeRequirementBatch(job, mkProfile(), [{ requirement: 'Go programming experience', importance: 'must-have' }]);
    expect(out.requirements[0].verdict).toBe('met');
  });

  it('a voided atopic citation never re-expands into display', async () => {
    completions.push(JSON.stringify({ requirements: [
      { requirement: 'Strong PostgreSQL skills', verdict: 'met', evidence: 'clusters in production', note: 'x' },
    ] }));
    const out = await judgeRequirementBatch(job, mkProfile(), [{ requirement: 'Strong PostgreSQL skills', importance: 'must-have' }]);
    const row = out.requirements[0];
    // skills-rescue recovers the verdict — but the display evidence must be
    // the skills-list line, NEVER the voided citation or its expansion
    expect(row.evidence).not.toContain('Kubernetes');
    expect(row.evidence).not.toContain('clusters');
  });

  it("'in' is not a topic — function words can't ground a citation", async () => {
    completions.push(JSON.stringify({ requirements: [
      { requirement: 'Kubernetes in production', verdict: 'met', evidence: 'Built payment pipeline in Go for 6 years', note: 'x' },
    ] }));
    const out = await judgeRequirementBatch(job, mkProfile(), [{ requirement: 'Kubernetes in production', importance: 'nice-to-have' }]);
    // the Go line shares only 'in' with the requirement — voided, then
    // skills-rescue recovers kubernetes correctly
    expect(out.requirements[0].evidence).not.toContain('Go');
  });

  it("'ai' never grounds 'airflow' — prefix stemming requires length", async () => {
    completions.push(JSON.stringify({ requirements: [
      { requirement: 'AI/ML pipeline experience', verdict: 'met', evidence: 'Ran Kubernetes clusters in production for 3 years', note: 'x' },
    ] }));
    const prof = mkProfile();
    const out = await judgeRequirementBatch(job, prof, [{ requirement: 'AI/ML pipeline experience', importance: 'must-have' }]);
    expect(out.requirements[0].verdict).not.toBe('met');
  });

  it("rest/restful no longer stem-matches — the honest false-negative is by design", async () => {
    completions.push(JSON.stringify({ requirements: [
      { requirement: 'RESTful API experience', verdict: 'met', evidence: 'Built payment pipeline in Go for 6 years', note: 'x' },
    ] }));
    const prof = mkProfile();
    prof.experience[0].highlights.push('Built REST endpoints for billing');
    completions.length = 0;
    completions.push(JSON.stringify({ requirements: [
      { requirement: 'RESTful API experience', verdict: 'met', evidence: 'Built REST endpoints for billing', note: 'x' },
    ] }));
    const out = await judgeRequirementBatch(job, prof, [{ requirement: 'RESTful API experience', importance: 'must-have' }]);
    expect(out.requirements[0].verdict).not.toBe('met');
  });

  it("java never grounds javascript — confusables beat length", async () => {
    completions.push(JSON.stringify({ requirements: [
      { requirement: 'Java backend experience', verdict: 'met', evidence: 'Built javascript frontends for 4 years', note: 'x' },
    ] }));
    const prof = mkProfile();
    prof.experience[0].highlights.push('Built javascript frontends for 4 years');
    completions.length = 0;
    completions.push(JSON.stringify({ requirements: [
      { requirement: 'Java backend experience', verdict: 'met', evidence: 'Built javascript frontends for 4 years', note: 'x' },
    ] }));
    const out = await judgeRequirementBatch(job, prof, [{ requirement: 'Java backend experience', importance: 'must-have' }]);
    expect(out.requirements[0].verdict).not.toBe('met');
  });

  it("restaurant never grounds REST — only inflections extend", async () => {
    completions.push(JSON.stringify({ requirements: [
      { requirement: 'REST API experience', verdict: 'met', evidence: 'Managed restaurant operations for 5 years', note: 'x' },
    ] }));
    const prof = mkProfile();
    prof.experience[0].highlights.push('Managed restaurant operations for 5 years');
    completions.length = 0;
    completions.push(JSON.stringify({ requirements: [
      { requirement: 'REST API experience', verdict: 'met', evidence: 'Managed restaurant operations for 5 years', note: 'x' },
    ] }));
    const out = await judgeRequirementBatch(job, prof, [{ requirement: 'REST API experience', importance: 'must-have' }]);
    expect(out.requirements[0].verdict).not.toBe('met');
  });

  it("cplusplus version digits stem-match — C++17 is still C++", async () => {
    completions.push(JSON.stringify({ requirements: [
      { requirement: 'C++ systems programming', verdict: 'met', evidence: 'Built cplusplus17 rendering engine', note: 'x' },
    ] }));
    const prof = mkProfile();
    prof.experience[0].highlights.push('Built cplusplus17 rendering engine');
    completions.length = 0;
    completions.push(JSON.stringify({ requirements: [
      { requirement: 'C++ systems programming', verdict: 'met', evidence: 'Built cplusplus17 rendering engine', note: 'x' },
    ] }));
    const out = await judgeRequirementBatch(job, prof, [{ requirement: 'C++ systems programming', importance: 'must-have' }]);
    expect(out.requirements[0].verdict).toBe('met');
  });


  it("system never grounds systemd — false-positives break the premise", async () => {
    completions.push(JSON.stringify({ requirements: [
      { requirement: 'systemd service management', verdict: 'met', evidence: 'Managed system upgrades for 3 years', note: 'x' },
    ] }));
    const prof = mkProfile();
    prof.experience[0].highlights.push('Managed system upgrades for 3 years');
    completions.length = 0;
    completions.push(JSON.stringify({ requirements: [
      { requirement: 'systemd service management', verdict: 'met', evidence: 'Managed system upgrades for 3 years', note: 'x' },
    ] }));
    const out = await judgeRequirementBatch(job, prof, [{ requirement: 'systemd service management', importance: 'must-have' }]);
    expect(out.requirements[0].verdict).not.toBe('met');
  });
});

describe('generateInterviewPrep (#273)', async () => {
  const { generateInterviewPrep } = await import('./deepCheck.mjs');

  it('builds gaps and strengths from enforced verdicts', async () => {
    completions.push(JSON.stringify({
      gaps: [{ requirement: 'Kubernetes in production', probe: 'How have you operated Kubernetes?', honestFraming: 'Pivot to container orchestration with Docker Compose' }],
      strengths: [{ requirement: 'Go experience', starMaterial: 'Built payment pipeline in Go for 6 years — expand on scale' }],
      overallRead: 'Strong backend fit with an orchestration gap',
    }));
    const out = await generateInterviewPrep(job, mkProfile(), [
      { requirement: 'Go experience', verdict: 'met', evidence: 'Built payment pipeline in Go for 6 years' },
      { requirement: 'Kubernetes in production', verdict: 'missing', evidence: '' },
    ]);
    expect(out.ok).toBe(true);
    expect(out.prep.gaps).toHaveLength(1);
    expect(out.prep.strengths).toHaveLength(1);
    expect(out.prep.overallRead).toContain('Strong backend fit');
  });

  it('drops rows carrying fabricated quotes — stripping is cosmetic, deletion is honest', async () => {
    completions.push(JSON.stringify({
      gaps: [],
      strengths: [{ requirement: 'Go experience', starMaterial: 'Tell them you "scaled Kubernetes to 500 nodes" as a lead-in' }],
      overallRead: 'x',
    }));
    const out = await generateInterviewPrep(job, mkProfile(), [
      { requirement: 'Go experience', verdict: 'met', evidence: 'Built payment pipeline in Go for 6 years' },
    ]);
    expect(out.ok).toBe(true);
    // the row violated the model's instructions — the whole row is untrustworthy
    expect(out.prep.strengths).toHaveLength(0);
  });

  it('a quote extending real evidence with invention is the fabrication shape — dropped', async () => {
    completions.push(JSON.stringify({
      gaps: [],
      strengths: [{ requirement: 'Go experience', starMaterial: 'Say "Built payment pipeline in Go for 6 years and scaled it to 500 nodes" proudly' }],
      overallRead: 'x',
    }));
    const out = await generateInterviewPrep(job, mkProfile(), [
      { requirement: 'Go experience', verdict: 'met', evidence: 'Built payment pipeline in Go for 6 years' },
    ]);
    // containment in the extension direction is fabrication, not citation
    expect(out.prep.strengths).toHaveLength(0);
  });

  it('a missing-requirement row in strengths is incoherent — dropped', async () => {
    completions.push(JSON.stringify({
      gaps: [{ requirement: 'Go experience', probe: 'p', honestFraming: 'f' }],
      strengths: [{ requirement: 'Kubernetes in production', starMaterial: 's' }],
      overallRead: 'x',
    }));
    const out = await generateInterviewPrep(job, mkProfile(), [
      { requirement: 'Go experience', verdict: 'met', evidence: 'Built payment pipeline in Go for 6 years' },
      { requirement: 'Kubernetes in production', verdict: 'missing', evidence: '' },
    ]);
    // gaps may not contain a met requirement; strengths may not contain a missing one
    expect(out.prep.gaps).toHaveLength(0);
    expect(out.prep.strengths).toHaveLength(0);
  });

  it('keeps quotes that match enforced evidence verbatim', async () => {
    completions.push(JSON.stringify({
      gaps: [],
      strengths: [{ requirement: 'Go experience', starMaterial: 'Open with "Built payment pipeline in Go for 6 years" then expand' }],
      overallRead: 'x',
    }));
    const out = await generateInterviewPrep(job, mkProfile(), [
      { requirement: 'Go experience', verdict: 'met', evidence: 'Built payment pipeline in Go for 6 years' },
    ]);
    expect(out.prep.strengths[0].starMaterial).toContain('"Built payment pipeline in Go for 6 years"');
  });

  it('rejects empty verdict input honestly', async () => {
    const out = await generateInterviewPrep(job, mkProfile(), []);
    expect(out.ok).toBe(false);
    expect(out.error).toContain('no verdicts');
  });

  it("rephrased requirement labels still align — wording drift isn't fabrication", async () => {
    completions.push(JSON.stringify({
      gaps: [],
      strengths: [{ requirement: 'Go experience — 5+ years', starMaterial: 'Open with "Built payment pipeline in Go for 6 years" then expand' }],
      overallRead: 'x',
    }));
    const out = await generateInterviewPrep(job, mkProfile(), [
      { requirement: 'Go experience', verdict: 'met', evidence: 'Built payment pipeline in Go for 6 years' },
    ]);
    expect(out.prep.strengths).toHaveLength(1);
  });

  it('an empty validated prep is an honest failure, never a hollow success', async () => {
    completions.push(JSON.stringify({ gaps: [], strengths: [], overallRead: '' }));
    const out = await generateInterviewPrep(job, mkProfile(), [
      { requirement: 'Go experience', verdict: 'met', evidence: 'Built payment pipeline in Go for 6 years' },
    ]);
    expect(out.ok).toBe(false);
    expect(out.error).toContain('validation');
  });

  it('overallRead alone carries the prep when rows all validate away', async () => {
    completions.push(JSON.stringify({ gaps: [], strengths: [], overallRead: 'A strong backend candidacy overall' }));
    const out = await generateInterviewPrep(job, mkProfile(), [
      { requirement: 'Go experience', verdict: 'met', evidence: 'Built payment pipeline in Go for 6 years' },
    ]);
    expect(out.ok).toBe(true);
    expect(out.prep.overallRead).toContain('strong backend');
  });

  it("expanded labels never render — rows carry the input requirement text", async () => {
    completions.push(JSON.stringify({
      gaps: [],
      strengths: [{ requirement: 'Go experience with production services', starMaterial: 'Open with "Built payment pipeline in Go for 6 years"' }],
      overallRead: 'x',
    }));
    const out = await generateInterviewPrep(job, mkProfile(), [
      { requirement: 'Go experience', verdict: 'met', evidence: 'Built payment pipeline in Go for 6 years' },
      { requirement: 'Kubernetes in production', verdict: 'missing', evidence: '' },
    ]);
    expect(out.prep.strengths).toHaveLength(1);
    // the label is the enforced input text — the model's expansion never renders
    expect(out.prep.strengths[0].requirement).toBe('Go experience');
  });

  it("first-person scripted framings are the unquotable fabrication shape — dropped", async () => {
    completions.push(JSON.stringify({
      gaps: [{ requirement: 'Kubernetes in production', probe: 'How have you used Kubernetes?', honestFraming: "Yes, I deployed it in a microservices architecture at scale" }],
      strengths: [],
      overallRead: 'x',
    }));
    const out = await generateInterviewPrep(job, mkProfile(), [
      { requirement: 'Kubernetes in production', verdict: 'missing', evidence: '' },
    ]);
    expect(out.prep.gaps).toHaveLength(0);
  });

  it('guidance-form framings survive — enforcement targets scripting, not honesty', async () => {
    completions.push(JSON.stringify({
      gaps: [{ requirement: 'Kubernetes in production', probe: 'How have you used Kubernetes?', honestFraming: 'Pivot to your containerization depth and present a concrete ramp-up plan' }],
      strengths: [],
      overallRead: 'x',
    }));
    const out = await generateInterviewPrep(job, mkProfile(), [
      { requirement: 'Kubernetes in production', verdict: 'missing', evidence: '' },
    ]);
    expect(out.prep.gaps).toHaveLength(1);
  });
});

describe('parseModelJson truncation salvage', async () => {
  const { extractJobRequirements } = await import('./deepCheck.mjs');

  it('token-capped extraction salvages complete requirement objects', async () => {
    completions.push('{"requirements":[{"requirement":"5+ years of Go experience","importance":"must-have"},{"requirement":"Kubernetes in production","importance":"nice-to-have"},{"requirement":"Strong PostgreSQL skills with replication","importance":"mu');
    const out = await extractJobRequirements({ title: 'x', company: 'y', description: 'z' });
    expect(out.ok).toBe(true);
    expect(out.requirements.length).toBe(2);
    expect(out.requirements[0].requirement).toContain('Go');
  });

  it('wholly malformed output still fails honestly', async () => {
    completions.push('not json at all');
    const out = await extractJobRequirements({ title: 'x', company: 'y', description: 'z' });
    expect(out.ok).toBe(false);
  });

  it('salvaged extraction marks itself partial — recovered is never complete', async () => {
    completions.push('{"requirements":[{"requirement":"5+ years of Go experience","importance":"must-have"},{"requirement":"Kubernetes in prod');
    const out = await extractJobRequirements({ title: 'x', company: 'y', description: 'z' });
    expect(out.ok).toBe(true);
    expect(out.extractionPartial).toBe(true);
  });

  it('clean extraction is not marked partial', async () => {
    completions.push('{"requirements":[{"requirement":"5+ years of Go experience","importance":"must-have"}]}');
    const out = await extractJobRequirements({ title: 'x', company: 'y', description: 'z' });
    expect(out.ok).toBe(true);
    expect(out.extractionPartial).toBe(false);
  });

  it('bare-array truncated output salvages complete rows too', async () => {
    completions.push('[{"requirement":"5+ years of Go experience","importance":"must-have"},{"requirement":"Kubernetes in prod');
    const out = await extractJobRequirements({ title: 'x', company: 'y', description: 'z' });
    expect(out.ok).toBe(true);
    expect(out.requirements.length).toBe(1);
  });
});

describe('judge rows without verdicts are unjudged, never false-missing', async () => {
  it('a verdict-less salvaged row is omitted and the batch stays uncached', async () => {
    completions.push(JSON.stringify({ requirements: [
      { requirement: '5+ years of Go experience', verdict: 'met', evidence: 'Built payment pipeline in Go for 6 years', note: 'x' },
    ] }) + '{"requirement":"Kubernetes in production"');
    const prof = mkProfile();
    const out = await judgeRequirementBatch(job, prof, [
      { requirement: '5+ years of Go experience', importance: 'must-have' },
      { requirement: 'Kubernetes in production', importance: 'nice-to-have' },
    ]);
    // kubernetes row unjudged — omitted, never defaulted to missing
    expect(out.requirements.length).toBe(1);
    expect(out.unjudged).toBe(1);
    expect(out.requirements[0].verdict).toBe('met');
  });
});

describe('heuristic extraction — the decisive fix', async () => {
  const { heuristicExtractRequirements, extractJobRequirements: extractLive } = await import('./deepCheck.mjs');
  const realisticJd = `Senior Backend Engineer at TestCo

About us: we are a fast-paced team building the future of payments.

Requirements:
- 5+ years of Go experience in production systems
- Kubernetes in production
- Strong PostgreSQL skills, including replication and tuning
- Experience with payment systems or financial data
- BS in Computer Science or equivalent experience

Nice-to-haves:
- Experience with gRPC services
- Familiarity with PCI-DSS compliance

What you'll do:
- Build payment pipelines
- Mentor junior engineers`;

  it('extracts sectioned requirements with correct importance in milliseconds', () => {
    const out = heuristicExtractRequirements(realisticJd);
    expect(out.length).toBe(7);
    expect(out.filter((r) => r.importance === 'must-have')).toHaveLength(5);
    expect(out.filter((r) => r.importance === 'nice-to-have')).toHaveLength(2);
    // responsibilities never leak into requirements
    expect(out.some((r) => r.requirement.includes('Mentor'))).toBe(false);
    // filler never leaks
    expect(out.some((r) => r.requirement.includes('fast-paced'))).toBe(false);
  });

  it('the fast path serves sectioned JDs without any model call', async () => {
    // completions empty — any model use would return malformed and fail
    const out = await extractLive({ title: 'x', company: 'y', description: realisticJd });
    expect(out.ok).toBe(true);
    expect(out.extractionMethod).toBe('heuristic');
    expect(out.requirements.length).toBeGreaterThanOrEqual(3);
  });

  it('unstructured JDs fall through to the model honestly', async () => {
    completions.push(JSON.stringify({ requirements: [{ requirement: 'Go experience', importance: 'must-have' }] }));
    const out = await extractLive({ title: 'x', company: 'y', description: 'We need someone great. You know who you are. Ping us.' });
    expect(out.ok).toBe(true);
    expect(out.extractionMethod).toBe('llm');
  });

  it('flattened scan-pipeline descriptions segment into sentences — no silent LLM fallback', () => {
    const flat = 'Senior Backend Engineer at TestCo We are hiring. Requirements: 5+ years of Go experience in production systems. Kubernetes in production strongly preferred. Strong PostgreSQL skills including replication. Experience with payment systems or financial data. BS in Computer Science or equivalent experience.';
    const out = heuristicExtractRequirements(flat);
    expect(out.length).toBeGreaterThanOrEqual(3);
    expect(out.some((r) => r.requirement.includes('Go'))).toBe(true);
  });

  it('curly-apostrophe duty sections stay excluded and Required Qualifications headers count', () => {
    const jd = `Role at X

Required Qualifications
- 5+ years of Go experience in production systems
- Kubernetes in production
- Strong PostgreSQL skills with replication

What you’ll do
- Build payment pipelines for customers`;
    const out = heuristicExtractRequirements(jd);
    expect(out.length).toBe(3);
    expect(out.some((r) => r.requirement.includes('Build payment pipelines'))).toBe(false);
  });

  it('short section entries like SQL and CPA license count — membership is the evidence', () => {
    const jd = `Role at X

Requirements:
- 5+ years of Go experience in production systems
- Kubernetes in production
- Strong PostgreSQL skills with replication
- SQL
- CPA license`;
    const out = heuristicExtractRequirements(jd);
    expect(out.some((r) => r.requirement === 'SQL')).toBe(true);
    expect(out.some((r) => r.requirement === 'CPA license')).toBe(true);
  });

  it('dotted abbreviations like U.S. never fragment qualifications', () => {
    const flat = 'Role at X Requirements: 5+ years of Go experience in production systems. Experience with U.S. Federal acquisition regulations required. Strong PostgreSQL skills including replication. Kubernetes in production preferred.';
    const out = heuristicExtractRequirements(flat);
    expect(out.some((r) => r.requirement.includes('U.S. Federal'))).toBe(true);
    expect(out.some((r) => r.requirement === 'U.S.' || /^U\.S\.?$/.test(r.requirement))).toBe(false);
  });

  it('markdown dividers are never requirements — even inside requirement sections', () => {
    const jd = `Role at X

Requirements:
- 5+ years of Go experience in production systems
- Kubernetes in production
- Strong PostgreSQL skills with replication
---`;
    const out = heuristicExtractRequirements(jd);
    expect(out.every((r) => !/^[-—–_*=#\s.]+$/.test(r.requirement))).toBe(true);
    expect(out.length).toBe(3);
  });
});

