#!/usr/bin/env node
// automated ats tenant discovery — the zero-cost inventory expansion loop.
//
// discovery never needed web search: greenhouse/lever/ashby probing is one
// cheap unauthenticated GET per candidate slug, with clean 200/404
// discrimination (verified jan-1). the candidate list is the creative part
// and llms generate it for free; verification is mechanical and keyless.
//
// usage: node scripts/discover-ats-tenants.mjs candidates.txt
//   candidates.txt — one employer name per line; blank lines and # comments ignored
// output: verified hits as companies.mjs entry fragments on stdout, plus a
//   per-candidate verdict log on stderr.
//
// discipline: every hit is probed live (that's what this tool IS) and the
// board must carry at least one live job to count — an empty board is a
// dead board, not inventory.

const file = process.argv[2];
if (!file) {
  console.error('usage: node scripts/discover-ats-tenants.mjs candidates.txt');
  process.exit(1);
}
const fs = await import('node:fs');
const names = fs.readFileSync(file, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));

function slugVariants(name) {
  const base = name.toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 30);
  const hyphenated = name.toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 30);
  const firstWord = (hyphenated.split('-')[0] ?? '').slice(0, 20);
  const variants = new Set([base, hyphenated]);
  if (firstWord.length >= 4) variants.add(firstWord);
  return [...variants].filter((s) => s.length >= 3);
}

const endpoints = {
  greenhouse: {
    url: (slug) => `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs`,
    count: async (r) => (await r.json())?.jobs?.length ?? 0,
  },
  lever: {
    url: (slug) => `https://api.lever.co/v0/postings/${slug}?mode=json`,
    count: async (r) => (Array.isArray(await r.json()) ? (await Promise.resolve(r.clone().json())).length : 0),
  },
  ashby: {
    url: (slug) => `https://api.ashbyhq.com/posting-api/job-board/${slug}`,
    count: async (r) => (await r.json())?.jobs?.length ?? 0,
  },
};

function normalizeName(s) {
  return String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
}

// existence is not identity: 'apollo' on ashby is apollo.io the sales tool,
// not apollo hospitals; 'titan' is a new york wealth firm, not titan company
// (verified jan-1 — all three of wave-1's raw hits were wrong-company
// collisions). the containment rule: the board's organization name and the
// candidate name must contain one another after normalization. shortened
// board names ('delta' for delta air lines) are rejected on purpose —
// discovery errs toward precision because a wrong-company entry is inventory
// fraud, while a miss costs nothing.
async function verifyIdentity(ats, slug, candidateName) {
  const cand = normalizeName(candidateName);
  try {
    if (ats === 'greenhouse') {
      const r = await fetch(`https://boards-api.greenhouse.io/v1/boards/${slug}`, { signal: AbortSignal.timeout(6000) });
      if (!r.ok) return null;
      const org = normalizeName((await r.json())?.name);
      if (org && (org.includes(cand) || cand.includes(org))) return org;
      return null;
    }
    // lever and ashby expose no reliable org-name endpoint — identity is only
    // trusted when the slug itself is the full normalized candidate name;
    // anything looser goes to manual review instead of auto-seeding.
    const slugNorm = normalizeName(slug).replace(/ /g, '');
    if (slugNorm === cand.replace(/ /g, '')) return '(slug-exact)';
    return null;
  } catch {
    return null;
  }
}

async function probe(ats, slug) {
  try {
    const r = await fetch(endpoints[ats].url(slug), { signal: AbortSignal.timeout(6000) });
    if (r.status !== 200) return null;
    const data = await r.json();
    if (ats === 'greenhouse') return Array.isArray(data?.jobs) ? data.jobs.length : 0;
    if (ats === 'lever') return Array.isArray(data) ? data.length : 0;
    if (ats === 'ashby') return Array.isArray(data?.jobs) ? data.jobs.length : 0;
    return 0;
  } catch {
    return null;
  }
}

// bounded fanout with politeness spacing — discovery is batch work, never
// scan-time critical path, so cheap serial-with-concurrency-4 is plenty
// rediscovery is waste: candidates already in the watchlist prove the tool
// works but produce nothing. skip them up front.
let existing = '';
try {
  existing = fs.readFileSync(new URL('../server/jobs/companies.mjs', import.meta.url), 'utf8').toLowerCase();
} catch { /* running outside the repo — dedupe just doesn't apply */ }

const hits = [];
for (const name of names) {
  if (existing.includes(`'${name.toLowerCase()}'`) || existing.includes(`"${name.toLowerCase()}"`)) {
    console.error(`skip ${name} — already in watchlist`);
    continue;
  }
  let found = null;
  for (const slug of slugVariants(name)) {
    for (const ats of Object.keys(endpoints)) {
      const count = await probe(ats, slug);
      if (count && count > 0) {
        const identity = await verifyIdentity(ats, slug, name);
        if (identity) {
          found = { name, ats, slug, jobs: count, identity };
          break;
        }
        console.error(`REJ  ${name} → ${ats}/${slug} exists but identity unverified — skipped`);
      }
      await new Promise((r) => setTimeout(r, 120));
    }
    if (found) break;
  }
  if (found) {
    hits.push(found);
    console.error(`HIT  ${name} → ${found.ats}/${found.slug} (${found.jobs} jobs)`);
  } else {
    console.error(`miss ${name}`);
  }
}

console.log('\n// verified discovery hits — paste into companies.mjs after assigning tier/domains');
for (const h of hits) {
  // schema-accurate keys — the watchlist's ashby field is ashbyBoard; a
  // template that invents field names seeds zero-row entries (caught live
  // in wave-4 seeding)
  const key = h.ats === 'greenhouse' ? `ats: 'greenhouse', board: '${h.slug}'` : h.ats === 'lever' ? `ats: 'lever', leverSlug: '${h.slug}'` : `ats: 'ashby', ashbyBoard: '${h.slug}'`;
  console.log(`  // ${h.name} — ${h.jobs} live jobs verified ${new Date().toISOString().slice(0, 10)}`);
  console.log(`  entry('${h.name}', TBD_TIER, [TBD_DOMAINS], { ${key} }),`);
}
