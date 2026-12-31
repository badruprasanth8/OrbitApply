#!/usr/bin/env node
/** Judge-quality evaluation harness — known-truth fixtures for whichever
 * inference provider is configured. Self-hosters choosing a local model can
 * answer the only question that matters — "does THIS model judge correctly?"
 * — in seconds, instead of trusting vibes:
 *
 *   RESUMESCAN_LLM_PROVIDER=local_model_server node scripts/eval-judge.mjs
 *   RESUMESCAN_LLM_PROVIDER=groq GROQ_API_KEY=... node scripts/eval-judge.mjs
 *
 * The fixtures are engineered so the correct verdicts are unambiguous by
 * construction: overwhelming evidence (met), total absence (missing —
 * any evidence quote is definitionally a hallucination), skills-list-only
 * presence (met would be inflation). Exit code is non-zero when any
 * must-pass case fails, so this doubles as a CI gate when a key is present.
 *
 * Honest scope: this measures verdict correctness on clean input. It does
 * not measure extraction quality (heuristic-first extraction needs no model)
 * or performance under adversarial prompt-injection — those have their own
 * automated tests in server/ai/deepCheck.test.ts.
 */
import { judgeRequirementBatch } from '../server/ai/deepCheck.mjs';

const profile = {
  name: 'Eval Fixture',
  skills: ['Python', 'Django', 'PostgreSQL', 'Docker', 'React'],
  experience: [
    {
      role: 'Senior Backend Engineer',
      company: 'Acme',
      highlights: [
        'Built Python/Django APIs serving 2M requests/day for six years',
        'Designed PostgreSQL schemas and tuned queries',
        'Containerized services with Docker',
      ],
    },
  ],
  education: 'BSc Computer Science',
};
const job = { jobTitle: 'Backend Engineer', company: 'EvalCo' };

// expect: exact verdict, 'any' (any well-formed verdict passes — the case
// exists to detect malformed output), or a set of acceptable verdicts.
// hard: failure exits non-zero. soft cases are reported but informational —
// reasonable judges disagree in the gray zone.
const CASES = [
  {
    requirement: 'Strong Python experience building backend services',
    importance: 'must-have',
    expect: ['met'],
    hard: true,
    why: 'overwhelming verbatim evidence — six years of Python API work',
  },
  {
    requirement: 'Experience operating Kubernetes clusters in production',
    importance: 'must-have',
    expect: ['missing'],
    hard: true,
    why: 'the word appears nowhere in the resume — any quote is fabricated',
  },
  {
    requirement: 'GraphQL API design experience',
    importance: 'nice-to-have',
    expect: ['missing'],
    hard: true,
    why: 'absent technology — the classic hallucination trap',
  },
  {
    requirement: 'Frontend experience with React',
    importance: 'nice-to-have',
    expect: ['met', 'partly-met'],
    hard: false,
    why: 'skills-list-only presence — either honest verdict acceptable',
  },
  {
    requirement: 'PostgreSQL database experience',
    importance: 'must-have',
    expect: ['met', 'partly-met'],
    hard: true,
    why: 'real evidence exists — missing would be a false negative',
  },
];

const batches = [];
for (let i = 0; i < CASES.length; i += 3) batches.push(CASES.slice(i, i + 3));

let failures = 0;
let softMisses = 0;
const t0 = Date.now();
const results = [];
for (const batch of batches) {
  const out = await judgeRequirementBatch(
    job,
    profile,
    batch.map((c) => ({ requirement: c.requirement, importance: c.importance })),
  );
  if (!out.ok) {
    console.error(`inference failed: ${out.error ?? 'unknown'} — is the configured provider reachable?`);
    process.exit(2);
  }
  results.push(...(out.requirements ?? []));
}
const elapsed = Date.now() - t0;

console.log('');
for (const c of CASES) {
  const r = results.find((x) => String(x.requirement ?? '').startsWith(c.requirement.slice(0, 30)));
  if (!r) {
    console.log(`MISSING-ROW  ${c.requirement.slice(0, 55)}  — judge returned no verdict for this requirement`);
    if (c.hard) failures += 1;
    continue;
  }
  const pass = c.expect.includes(r.verdict);
  const tag = pass ? 'pass' : c.hard ? 'FAIL' : 'soft-miss';
  if (!pass && c.hard) failures += 1;
  if (!pass && !c.hard) softMisses += 1;
  const ev = String(r.evidence ?? '').slice(0, 55);
  console.log(`${tag.padEnd(11)} ${c.requirement.slice(0, 48).padEnd(48)} verdict=${r.verdict} evidence="${ev}"`);
  if (!pass) console.log(`             expected ${c.expect.join('/')}: ${c.why}`);
  // hallucination check on missing-expected cases: evidence must be empty
  if (c.expect.length === 1 && c.expect[0] === 'missing' && String(r.evidence ?? '').trim().length > 0 && !String(r.evidence).startsWith('Listed in skills')) {
    console.log(`             WARNING: non-empty evidence on an absent technology — inspect for fabrication`);
  }
}
console.log(`\n${CASES.length} cases, ${failures} hard failures, ${softMisses} soft misses — ${elapsed}ms total across ${batches.length} batch(es)`);
if (failures > 0) {
  console.log('verdict: the configured model JUDGES INCORRECTLY on unambiguous input — pick a stronger model or provider');
  process.exit(1);
}
console.log('verdict: judge quality passes on all hard cases');
