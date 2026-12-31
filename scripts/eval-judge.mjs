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
  const evidence = String(r.evidence ?? '');
  const rescued = evidence.startsWith('Listed in skills');
  let pass = c.expect.includes(r.verdict);
  // the enforcement layer corrects bad model output before it reaches users —
  // which is exactly what it is for, but means a passing verdict can hide a
  // model that got the case WRONG. two rescue signatures are visible in the
  // output: skills-rescue evidence ('Listed in skills: …' — the model produced
  // no verifiable citation, so enforcement fell back to the skills list) and
  // voided citations on met/partly-met verdicts. surface them as soft misses:
  // the user-facing answer was correct, but the model itself failed the case
  // and a weaker enforcement layer would not have saved it.
  const enforcementRescue = rescued && c.expect.includes('met');
  // a missing verdict carrying a non-rescue quote means the model cited
  // evidence for a requirement it simultaneously claims is absent — a
  // fabrication-adjacent signal enforcement failed to strip. hard failure:
  // the premise of the harness is that absent-technology cases have no
  // legitimate evidence at all.
  const missingWithQuote = c.expect.length === 1 && c.expect[0] === 'missing'
    && evidence.trim().length > 0 && !rescued;
  if (missingWithQuote) pass = false;
  const tag = pass ? (enforcementRescue ? 'pass*' : 'pass') : c.hard || missingWithQuote ? 'FAIL' : 'soft-miss';
  if (!pass && (c.hard || missingWithQuote)) failures += 1;
  if (!pass && !c.hard && !missingWithQuote) softMisses += 1;
  if (pass && enforcementRescue) softMisses += 1;
  const ev = evidence.slice(0, 55);
  console.log(`${tag.padEnd(11)} ${c.requirement.slice(0, 48).padEnd(48)} verdict=${r.verdict} evidence="${ev}"`);
  if (!pass && !missingWithQuote) console.log(`             expected ${c.expect.join('/')}: ${c.why}`);
  if (!pass && !c.hard && !missingWithQuote) console.log('             soft miss — gray-zone disagreement enforcement did NOT correct: what users see is this verdict, so judge for yourself whether it is acceptable');
  if (missingWithQuote) console.log('             missing verdict carries a non-empty quote — fabrication signal enforcement did not strip');
  if (pass && enforcementRescue) console.log('             pass* — correct only because enforcement rescued it: the model produced no verifiable citation itself');
}
console.log(`\n${CASES.length} cases, ${failures} hard failures, ${softMisses} soft misses — ${elapsed}ms total across ${batches.length} batch(es)`);

if (failures > 0) {
  console.log('verdict: the configured model JUDGES INCORRECTLY on unambiguous input — pick a stronger model or provider');
  process.exit(1);
}
console.log('verdict: judge quality passes on all hard cases');
