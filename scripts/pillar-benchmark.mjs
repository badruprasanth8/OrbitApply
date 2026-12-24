/**
 * 2027-2028 Market Survival Pillar benchmark — probes every pillar capability
 * against the LIVE backend with zero mocks. Read-only except device pairing
 * (test devices expire) and copilot drafts (unsaved).
 */
const API = 'http://127.0.0.1:4177';
const results = [];
const rec = (pillar, name, pass, detail = '', ms = 0) => {
  results.push({ pillar, name, pass, detail, ms });
  console.log(`  ${pass ? 'PASS' : 'FAIL'}  [P${pillar}] ${name}${ms ? ` (${ms}ms)` : ''}${detail ? ' — ' + detail : ''}`);
};

async function pairDevice() {
  const code = await (await fetch(`${API}/api/extension/pairing-code`)).json();
  const pair = await (await fetch(`${API}/api/extension/pair`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: code.code, deviceName: 'pillar-benchmark' }),
  })).json();
  return { 'Content-Type': 'application/json', Authorization: 'Bearer ' + pair.token };
}

async function main() {
  console.log('Market Survival Pillar benchmark — live backend', API, '\n');

  /* ============ PILLAR 1 — ghost defense / early-bird / company directory ============ */
  console.log('Pillar 1 — Ghost-Job Defense, Early-Bird & Direct Career Portals');
  const auth = await pairDevice();
  const jd = 'Senior HR Operations Specialist. Manage end-to-end hire-to-retire workflows across onboarding, payroll and compliance. '.repeat(3);
  const cases = [
    ['45 days ago', 'ghost-warning'],
    ['30+ days ago', 'ghost-warning'],
    ['Reposted 2 weeks ago', 'repost-warning'],
    ['6 hours ago', 'early-bird'],
    ['1 day ago', 'early-bird'],
    ['5 days ago', 'active'],
  ];
  for (const [postedAge, expect] of cases) {
    const t0 = Date.now();
    const r = await fetch(`${API}/api/extension/analyze-session`, {
      method: 'POST', headers: auth,
      body: JSON.stringify({ jobUrl: 'https://jobs.example.com/x', jobTitle: 'HR Ops', company: 'TestCo', postedAge, jdText: jd }),
    });
    const j = await r.json();
    const band = j?.freshness?.band;
    rec(1, `postedAge "${postedAge}" -> ${expect}`, band === expect, `got ${band}`, Date.now() - t0);
  }
  // company directory warm latency — 20 reps, median + p95
  const times = [];
  for (let i = 0; i < 20; i++) {
    const t0 = performance.now();
    await fetch(`${API}/api/companies?q=ta&limit=50`);
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  const med = times[Math.floor(times.length / 2)];
  const p95 = times[Math.floor(times.length * 0.95) - 1];
  rec(1, 'company directory query latency < 25ms (median)', med < 25, `median ${med.toFixed(1)}ms`);
  rec(1, 'company directory query latency < 25ms (p95)', p95 < 25, `p95 ${p95.toFixed(1)}ms`);
  // directory size — pillar claims 1000+ direct career portals
  const count = await (await fetch(`${API}/api/companies?limit=1`)).json();
  const total = count.total ?? count.totalCount ?? count.count ?? 0;
  rec(1, 'direct company directory holds 1000+ employers', total >= 1000, `total ${total}`);

  /* ============ PILLAR 2 — zero-hallucination tailoring ============ */
  console.log('\nPillar 2 — Zero-Hallucination ATS Tailoring');
  const state = await (await fetch(`${API}/api/state`)).json();
  const entry = state.profiles?.find?.((x) => x.id === state.activeProfileId) ?? state.profiles?.[0];
  const profile = entry.profile;
  const impossibleJd = 'Staff Kernel Engineer. Must have 5+ years Rust, Kubernetes, eBPF, blockchain consensus protocols, WebAssembly edge runtimes, and CUDA driver development.';
  const t2 = Date.now();
  const tailor = await fetch(`${API}/api/jd/curate-resume`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ profile, jdText: impossibleJd, title: 'Staff Kernel Engineer', company: 'KernelCo' }),
  });
  const tj = await tailor.json();
  const out = JSON.stringify(tj).toLowerCase();
  // hallucination check: none of the impossible skills may appear as CLAIMED strengths
  const profileSkills = new Set((profile.skills ?? []).map((s) => s.toLowerCase()));
  const impossible = ['rust', 'kubernetes', 'ebpf', 'blockchain', 'webassembly', 'cuda'];
  const hallucinated = impossible.filter((sk) => !profileSkills.has(sk) && (tj.curatedProfile?.skills ?? []).map((s) => String(s).toLowerCase()).some((s) => s.includes(sk)));
  rec(2, 'tailoring invents zero unverified skills', hallucinated.length === 0, hallucinated.length ? `invented: ${hallucinated.join(',')}` : 'no invented skills', Date.now() - t2);
  // honesty: low-fit JD must produce a low match score, never inflated
  const score = tj.matchScore ?? tj.analysis?.matchScoreBefore ?? null;
  rec(2, 'low-fit JD honestly scores low (no inflation)', score == null || score < 75, `score ${score}`);

  /* ============ PILLAR 3 — compensation / work-mode / screening answers ============ */
  console.log('\nPillar 3 — Compensation, Work-Mode & Lowball Protection');
  // mechanism-level: canonical Indian/global fields must map to correct slots
  // and auto-populate from the profile's saved contact answers
  const fmFields = [
    { fieldId: 'curr_ctc', name: 'curr_ctc', domLabel: 'Current CTC (INR)', inputType: 'text', selector: '#curr_ctc' },
    { fieldId: 'exp_ctc', name: 'exp_ctc', domLabel: 'Expected CTC per annum', inputType: 'text', selector: '#exp_ctc' },
    { fieldId: 'np', name: 'np', domLabel: 'Notice Period', inputType: 'select', options: ['Immediate', '30 days'], required: true, selector: '#np' },
    { fieldId: 'wa', name: 'wa', domLabel: 'Are you authorized to work in India?', inputType: 'radio', selector: '#wa' },
  ];
  const canonicalProfile = { currentCtc: '6,00,000', expectedCtc: '9,00,000', noticePeriod: '30 days', workAuthorization: 'Yes - Indian citizen' };
  const fm3 = await (await fetch(`${API}/api/ai/form-mapper/analyze`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: fmFields, profile: canonicalProfile }),
  })).json();
  const byId = Object.fromEntries((fm3.mappings ?? []).map((m) => [m.fieldId, m]));
  rec(3, 'Current CTC maps currentSalary + autofills canonical answer', byId.curr_ctc?.matchedSlot === 'currentSalary' && byId.curr_ctc?.valueToFill === '6,00,000', `${byId.curr_ctc?.matchedSlot}/${byId.curr_ctc?.confidence}% val=${byId.curr_ctc?.valueToFill}`);
  rec(3, 'Expected CTC maps desiredSalary + autofills canonical answer', byId.exp_ctc?.matchedSlot === 'desiredSalary' && byId.exp_ctc?.valueToFill === '9,00,000', `${byId.exp_ctc?.matchedSlot}/${byId.exp_ctc?.confidence}% val=${byId.exp_ctc?.valueToFill}`);
  rec(3, 'Notice Period maps noticePeriod + autofills select option', byId.np?.matchedSlot === 'noticePeriod' && /30 days/i.test(byId.np?.valueToFill ?? ''), `${byId.np?.matchedSlot}/${byId.np?.confidence}% val=${byId.np?.valueToFill}`);
  rec(3, 'Work authorization radio maps + autofills canonical answer', byId.wa?.matchedSlot === 'workAuthorization' && (byId.wa?.valueToFill ?? '').length > 0, `${byId.wa?.matchedSlot}/${byId.wa?.confidence}% val=${byId.wa?.valueToFill}`);
  // honesty gate: same form WITHOUT canonical answers must surface required gaps for humans
  const fm3b = await (await fetch(`${API}/api/ai/form-mapper/analyze`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: fmFields, profile: {} }),
  })).json();
  const gaps = (fm3b.humanInputRequired ?? []).filter((h) => h.kind === 'missing-canonical-value');
  rec(3, 'missing canonical answers surface at the human gate (never silent empty)', gaps.some((g) => g.fieldId === 'np'), gaps.length + ' gap(s)');
  // qa-memory similarity contract is validated live by the BDD scenario
  // "Saved screening answers honor the 0.84 similarity contract" — probing it here
  // would require save+clear cycles that endanger real user memory entries.


  /* ============ PILLAR 5 — guided fill pipeline speed ============ */
  console.log('\nPillar 5 — High-Volume Speed & Zero-Subscription Local Control');
  const t5 = performance.now();
  const fm = await fetch(`${API}/api/ai/form-mapper/analyze`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: [
      { name: 'firstName', label: 'First Name', type: 'text' },
      { name: 'email', label: 'Email', type: 'email' },
      { name: 'ctc', label: 'Current CTC', type: 'text' },
      { name: 'notice', label: 'Notice Period', type: 'select', options: ['Immediate', '30 days', '60 days'] },
    ] }),
  });
  const fmMs = performance.now() - t5;
  rec(5, 'form-mapper analyze responds within guided-fill budget', fm.ok && fmMs < 15000, `${fmMs.toFixed(0)}ms status ${fm.status}`);
  const svc = await (await fetch(`${API}/api/services/status`)).json();
  rec(5, 'service status endpoint exposes core/model health', !!svc, Object.keys(svc ?? {}).slice(0, 4).join(','));

  /* ============ docs portal ============ */
  console.log('\nLiving docs portal');
  const docs = await (await fetch(`${API}/docs`, { headers: { Accept: 'text/html' } })).text().catch(() => '');
  rec('docs', 'docs portal serves html', docs.length > 5000, `${docs.length} bytes`);
  const metaphors = ['Avira', 'FlowCV', 'Napkin', 'GitLens', 'M365', 'Agentforce'].filter((m) => docs.includes(m));
  rec('docs', 'zero external product metaphors', metaphors.length === 0, metaphors.join(',') || 'clean');
  rec('docs', 'tray module section present', /id="tray"/.test(docs), '');
  rec('docs', 'try-in-orbit-ai deep links present', /mode=orbitai|Try in Orbit AI/i.test(docs), '');

  const fails = results.filter((r) => !r.pass);
  console.log(`\n${results.length - fails.length}/${results.length} pillar probes passed`);
  const { writeFileSync } = await import('node:fs');
  writeFileSync('tests/load/pillar-benchmark-results.json', JSON.stringify({ at: new Date().toISOString(), results }, null, 2));
  process.exit(fails.length ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(2); });
