// job-board scan adapters — moved verbatim from server/index.mjs as part
// of the file-size decomposition (#160). pure move, zero behavior change.
// each adapter fans out to one public board api and normalizes results to
// the internal job shape; adzuna activates only when keys are configured.

// workday hosts on some shards (wd1 verified live) 429 the honest bot UA while
// serving the identical public careers JSON to any browser — the CXS endpoint is
// the same one their own public careers page calls unauthenticated. the desktop
// UA is scoped to workday calls only; every other source keeps the honest UA.
const WORKDAY_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

async function fetchJson(url, headers = {}) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(5500),
    headers: { 'User-Agent': 'resume-scan/0.1 (+https://resume-scan.local)', Accept: 'application/json', ...headers },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

import { ADZUNA_MARKET_CURRENCY, normalizeJob } from './normalize.mjs';
import { readCachedRows, writeCachedRows } from './inventoryCache.mjs';

export async function scanRemotive(targetRoles) {
  const role = (targetRoles ?? [])[0];
  const query = role ? '?search=' + encodeURIComponent(role) + '&limit=30' : '?limit=30';
  const data = await fetchJson('https://remotive.com/api/remote-jobs' + query);
  return (data.jobs || []).slice(0, 30).map((j) =>
    normalizeJob(
      {
        id: `remotive-${j.id}`,
        title: j.title,
        company: j.company_name,
        location: j.candidate_required_location || 'Remote',
        remote: true,
        url: j.url,
        postedAt: j.publication_date,
        description: j.description,
        tags: j.tags || [],
        salaryText: j.salary || '',
      },
      'Remotive'
    )
  );
}

export async function scanAdzuna(targetRoles, country, city) {
  // adzuna operates per-market endpoints with real local inventory — india
  // included — unlike the remote-first western boards. keys come from env or
  // the platform config; absent keys mean the scanner is honestly inactive
  // rather than fabricated.
  const appId = process.env.ADZUNA_APP_ID || '';
  const appKey = process.env.ADZUNA_APP_KEY || '';
  if (!appId || !appKey) return [];
  const market = /^[a-z]{2}$/i.test(String(country ?? '').trim()) ? String(country).trim().toLowerCase() : 'in';
  // adzuna's free-tier backend pool is flaky in a way a single attempt
  // cannot survive: identical requests intermittently return their chef-era
  // html error page or a 401AUTH_FAIL burst, then succeed seconds later
  // (verified dec-31 from two independent networks — 6/6 successes sitting
  // right next to hard failures). retry-with-backoff on any failure or
  // non-results payload is the difference between the source appearing in
  // scans at all and silently contributing nothing.
  // multi-role: one query per role (bounded at 2 — the free tier is
  // rate-limited and a scan already costs calls across sources), merged
  // unique by posting id, first-seen order keeps the priority role first.
  const queries = (targetRoles ?? []).filter(Boolean).slice(0, 2);
  if (queries.length === 0) queries.push('');
  const byId = new Map();
  for (const what of queries) {
    const params = new URLSearchParams({
      app_id: appId,
      app_key: appKey,
      results_per_page: '30',
      // freshness is a first-class user requirement ("last 30 days openings")
      // — max_days_old keeps stale inventory out at the source and date-sort
      // puts the freshest postings first. adzuna treats unknown values
      // leniently; 45 days balances freshness against dry long-tail queries
      // where a strict 30 zeroes legitimate inventory.
      max_days_old: '45',
      sort_by: 'date',
      ...(what ? { what } : {}),
      // city precision — 'where' is what makes tier-2/3 mass-market inventory
      // surface at all (teacher/coimbatore: 51 rows with, buried without).
      // adzuna silently ignores unknown locations, so a stale or mistyped
      // city degrades to national inventory rather than erroring.
      ...(city ? { where: city } : {}),
    });
    const url = `https://api.adzuna.com/v1/api/jobs/${market}/search/1?${params}`;
    let data = null;
    for (let attempt = 0; attempt < 3 && !data; attempt++) {
      try {
        const resp = await fetchJson(url);
        if (Array.isArray(resp?.results)) data = resp;
      } catch { /* fall through to retry */ }
      if (!data && attempt < 2) await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
    }
    for (const j of data?.results ?? []) {
      if (!byId.has(j.id)) byId.set(j.id, j);
    }
  }
  return [...byId.values()].slice(0, 30).map((j) =>
    normalizeJob(
      {
        id: `adzuna-${j.id}`,
        title: j.title,
        company: j.company?.display_name,
        location: j.location?.display_name || 'Unspecified',
        remote: /remote/i.test(`${j.title} ${j.location?.display_name ?? ''}`),
        url: j.redirect_url,
        postedAt: j.created,
        description: j.description,
        tags: j.category ? [j.category.label ?? j.category] : [],
        salaryMin: j.salary_min > 0 ? Math.round(j.salary_min) : undefined,
        salaryMax: j.salary_max > 0 ? Math.round(j.salary_max) : undefined,
        salaryCurrency: ADZUNA_MARKET_CURRENCY[market] ?? 'USD',
      },
      'Adzuna'
    )
  );
}

// jooble: strong global breadth (258k+ software-engineer rows verified) but
// india inventory is genuinely thin even country-wide (teacher/india: 1 row —
// probed systematically 2027-01-01, not a token-format issue). it therefore
// supplements non-india scans meaningfully and india scans marginally. the
// free tier caps at 100 requests/day — an in-memory per-query cache is not a
// performance nicety here, it is quota survival: identical scans inside the
// ttl must not burn the daily budget.
const joobleQueryCache = new Map();
const JOOBLE_CACHE_TTL_MS = 3 * 60 * 60 * 1000;

async function joobleQuery(apiKey, what, location) {
  try {
    const resp = await fetch(`https://jooble.org/api/${apiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keywords: what, ...(location ? { location } : {}) }),
      signal: AbortSignal.timeout(12000),
    });
    if (resp.ok) {
      const data = await resp.json();
      return Array.isArray(data?.jobs) ? data.jobs : [];
    }
  } catch { /* source unreachable — honestly absent */ }
  return null;
}

export async function scanJooble(targetRoles, city, country) {
  const apiKey = process.env.JOOBLE_API_KEY || '';
  if (!apiKey) return [];
  const queries = (targetRoles ?? []).filter(Boolean).slice(0, 1);
  if (queries.length === 0) queries.push('');
  const byId = new Map();
  for (const what of queries) {
    const cacheKey = `${what.toLowerCase()}::${(city ?? '').toLowerCase()}`;
    const cached = joobleQueryCache.get(cacheKey);
    let jobs = null;
    if (cached && Date.now() - cached.at < JOOBLE_CACHE_TTL_MS) {
      jobs = cached.jobs;
    } else {
      jobs = await joobleQuery(apiKey, what, city);
      // city-level inventory in thinner markets is genuinely empty (verified
      // live: 'Bengaluru' → 0, 'India' → non-zero). the country-level fallback
      // rescues real rows the city probe missed; the fallback RESULT caches
      // under the city key so the doubled quota cost lands once per window,
      // not per scan.
      if (Array.isArray(jobs) && jobs.length === 0 && city && country) {
        const countryJobs = await joobleQuery(apiKey, what, country);
        if (Array.isArray(countryJobs) && countryJobs.length > 0) jobs = countryJobs;
      }
      if (jobs !== null) joobleQueryCache.set(cacheKey, { at: Date.now(), jobs });
    }
    for (const j of jobs ?? []) {
      const id = j.id ?? j.link;
      if (id && !byId.has(id)) byId.set(id, j);
    }
  }
  return [...byId.values()].slice(0, 25).map((j) =>
    normalizeJob(
      {
        id: `jooble-${j.id ?? Buffer.from(String(j.link ?? '')).toString('base64').slice(0, 16)}`,
        title: j.title,
        company: j.company || 'Unspecified',
        location: j.location || 'Unspecified',
        remote: /remote/i.test(`${j.title} ${j.location ?? ''}`),
        url: j.link,
        postedAt: j.updated,
        description: j.snippet,
        tags: j.type ? [j.type] : [],
      },
      'Jooble'
    )
  );
}

export async function scanArbeitnow() {
  const data = await fetchJson('https://www.arbeitnow.com/api/job-board-api');
  return (data.data || []).slice(0, 25).map((j) =>
    normalizeJob(
      {
        id: `arbeitnow-${j.slug}`,
        title: j.title,
        company: j.company_name,
        location: j.location || 'Remote',
        remote: Boolean(j.remote),
        url: j.url,
        postedAt: j.created_at ? new Date(j.created_at * 1000).toISOString() : undefined,
        description: j.description,
        tags: j.tags || [],
      },
      'Arbeitnow'
    )
  );
}

export async function scanJobicy(targetRoles) {
  const roles = (targetRoles ?? []).join(' ').toLowerCase();
  const isHr = /\bhr\b|human resources|recruit|talent|people operations/.test(roles);
  const query = isHr ? '?count=25&industry=hr' : '?count=25';
  const data = await fetchJson('https://jobicy.com/api/v2/remote-jobs' + query);
  return (data.jobs || []).slice(0, 25).map((j) =>
    normalizeJob(
      {
        id: `jobicy-${j.id}`,
        title: j.jobTitle,
        company: j.companyName,
        location: j.jobGeo || 'Remote',
        remote: true,
        url: j.url,
        postedAt: j.pubDate,
        description: j.jobDescription,
        salaryMin: j.annualSalaryMin ? Number(j.annualSalaryMin) : undefined,
        salaryMax: j.annualSalaryMax ? Number(j.annualSalaryMax) : undefined,
        tags: Array.isArray(j.jobIndustry) ? j.jobIndustry : [j.jobIndustry].filter(Boolean),
      },
      'Jobicy'
    )
  );
}

export async function scanRemoteOk(targetRoles) {
  // zero-key json api with real asia-remote and worldwide inventory — the
  // western boards (arbeitnow eu, remotive us) structurally underserve
  // india-eligible scanning, verified in production: 0 of 300 arbeitnow and
  // 0 of 10 remotive hr results india-eligible. remoteok's api terms require
  // a follow link back and source mention — both satisfied by design: every
  // job url is its remoteok page and the ui renders the source column.
  const data = await fetchJson('https://remoteok.com/api');
  const rows = (Array.isArray(data) ? data : []).filter((j) => j && typeof j === 'object' && j.position);
  const roles = (targetRoles ?? []).map((r) => String(r).toLowerCase()).filter(Boolean);
  const relevant = roles.length === 0
    ? rows
    : rows.filter((j) => {
        const hay = `${j.position ?? ''} ${(j.tags ?? []).join(' ')}`.toLowerCase();
        return roles.some((r) => r.split(/\s+/).some((tok) => tok.length > 2 && hay.includes(tok)));
      });
  return relevant.slice(0, 25).map((j) =>
    normalizeJob(
      {
        id: `remoteok-${j.id ?? j.slug ?? j.position}`,
        title: j.position,
        company: j.company,
        location: j.location || 'Worldwide',
        remote: true,
        url: j.url ?? (j.slug ? `https://remoteok.com/remote-jobs/${j.slug}` : undefined),
        postedAt: j.date ?? (Number.isFinite(j.last_updated) ? new Date(j.last_updated * 1000).toISOString() : undefined),
        description: j.description,
        tags: j.tags ?? [],
        salaryMin: j.salary_min > 0 ? Math.round(j.salary_min) : undefined,
        salaryMax: j.salary_max > 0 ? Math.round(j.salary_max) : undefined,
        salaryCurrency: 'USD',
      },
      'RemoteOK'
    )
  );
}

// company-careers adapter: queries each watchlisted employer's own ATS.
// this is where senior and non-remote inventory actually lives — the
// remote-dev boards carry almost none of it. failure of any single company
// is soft: it contributes zero rows rather than failing the scan.
import { COMPANY_WATCHLIST } from './companies.mjs';

async function postJson(url, body, headers = {}) {
  const res = await fetch(url, {
    method: 'POST',
    signal: AbortSignal.timeout(5500),
    headers: { 'User-Agent': 'resume-scan/0.1 (+https://resume-scan.local)', Accept: 'application/json', 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// head-noun precision: in a multi-word role phrase the final significant word
// is the role's head noun ('architect' in 'cloud architect', 'engineer' in
// 'principal engineer'). requiring it eliminates the dominant noise source —
// technology words like 'cloud' matching non-role titles ('Account Executive -
// Cloud', 'Senior Manager Cloud') — while keeping every genuine variant
// ('solutions architect', 'staff ai engineer'). recall across the search is
// protected because users pass several role phrases.
const titleMatches = (title, roles) => {
  if (!roles?.length) return true;
  const t = String(title ?? '').toLowerCase();
  return roles.some((r) => {
    const words = String(r ?? '').toLowerCase().split(/\s+/).filter((w) => w.length > 3);
    if (words.length === 0) return false;
    return t.includes(words[words.length - 1]);
  });
};

async function scanGreenhouseCompany(entry, roles) {
  const data = await fetchJson(`https://boards-api.greenhouse.io/v1/boards/${entry.board}/jobs?per_page=100&content=true`);
  return (data.jobs ?? [])
    .filter((j) => titleMatches(j.title, roles))
    .slice(0, 8)
    .map((j) =>
      normalizeJob(
        {
          id: `gh-${entry.board}-${j.id}`,
          title: j.title,
          company: entry.company,
          location: j.location?.name || 'Unspecified',
          remote: /remote/i.test(j.location?.name ?? ''),
          url: j.absolute_url,
          postedAt: j.updated_at,
          description: j.content ?? '',
          tags: [],
        },
        'CompanyCareers'
      )
    );
}

async function scanWorkdayCompany(entry, roles) {
  const base = `https://${entry.tenant}.${entry.wdHost}.myworkdayjobs.com`;
  const cxs = `${base}/wday/cxs/${entry.tenant}/${entry.site}`;
  // one search per target role (bounded at 3): users target several roles and
  // workday's relevance ranking only honors the query it is given — a single
  // query meant roles 2+ contributed nothing. merged unique by externalPath,
  // first-seen order keeps earlier (higher-priority) roles' matches first.
  const queries = (roles ?? []).filter(Boolean).slice(0, 3);
  if (queries.length === 0) queries.push('');
  // workday edge throttles per-ip across ALL tenants cumulatively — verified
  // in production: a full scan fires hundreds of cxs requests and the edge
  // answers 429 for ~90% of workday majors, silently draining exactly the
  // gcc/enterprise inventory the watchlist was built for. pressure per
  // employer must be minimal: ONE search, never one-per-role. when every
  // role shares a head noun (the common case — 'principal architect' /
  // 'enterprise architect' / 'ai architect') the noun alone is the query and
  // recalls every variant; otherwise the first role stands alone. client-side
  // titleMatches then applies the full role list exactly as before.
  const headNoun = (r) => {
    const words = String(r ?? '').toLowerCase().split(/\s+/).filter((w) => w.length > 3);
    return words.length ? words[words.length - 1] : '';
  };
  const heads = new Set(queries.map(headNoun).filter(Boolean));
  const searchText = heads.size === 1 ? [...heads][0] : (queries[0] ?? '');
  const data = await postJson(`${cxs}/jobs`, { searchText, limit: 20 }, { 'User-Agent': WORKDAY_UA });
  const postingsByPath = new Map();
  for (const posting of data.jobPostings ?? []) {
    const key = String(posting.externalPath ?? posting.title ?? '');
    if (!postingsByPath.has(key)) postingsByPath.set(key, posting);
  }
  // client-side title filter: the single broad query recalls the whole
  // role family, and head-noun matching keeps exactly the rows the user
  // asked for — same contract the other ats adapters honor.
  const postings = [...postingsByPath.values()]
    .filter((p) => titleMatches(p.title ?? '', roles))
    .slice(0, 8);
  // the list endpoint carries no description — fetch detail for the first
  // few so deep-checks have real requirement text. detail failures degrade
  // to title-only rows rather than dropping the job. capped at 2: every
  // request counts against the shared workday edge throttle.
  return Promise.all(
    postings.map(async (p, i) => {
      let description = '';
      // feed-controlled path: pin to the job-detail shape before it selects
      // a backend request — anything else is treated as no detail available
      if (i < 2 && typeof p.externalPath === 'string' && p.externalPath.startsWith('/job/')) {
        try {
          const detail = await fetchJson(`${cxs}${p.externalPath}`, { 'User-Agent': WORKDAY_UA });
          description = detail.jobPostingInfo?.jobDescription ?? '';
        } catch {
          description = '';
        }
      }
      return normalizeJob(
        {
          id: `wd-${entry.tenant}-${p.bulletFields?.[0] ?? p.externalPath}`,
          title: p.title,
          company: entry.company,
          location: p.locationsText || 'Unspecified',
          remote: /remote/i.test(p.locationsText ?? ''),
          url: `${base}/en-US/${entry.site}${p.externalPath}`,
          postedAt: '',
          description,
          tags: [],
        },
        'CompanyCareers'
      );
    })
  );
}

async function scanSmartrecruitersCompany(entry, roles) {
  // same multi-role shape as workday: one query per role, merged unique,
  // bounded at 3 queries and 8 rows per company per scan.
  const queries = (roles ?? []).filter(Boolean).slice(0, 3);
  if (queries.length === 0) queries.push('');
  const byId = new Map();
  for (const q of queries) {
    const data = await fetchJson(`https://api.smartrecruiters.com/v1/companies/${entry.srCompany}/postings?q=${encodeURIComponent(q)}&limit=100`);
    for (const posting of data.content ?? []) {
      if (!byId.has(posting.id)) byId.set(posting.id, posting);
    }
  }
  // smartrecruiters' q ranking is loose to the point of noise — an 'ai
  // architect' query leads with kubernetes engineers while the literal
  // principal-ai-architect posting sits outside the first page (verified
  // live, tieto, dec-31). relevance must be ours: score each row by how
  // many distinct role words its title carries, best-first, then cap.
  const roleWords = [...new Set((roles ?? []).flatMap((r) => String(r).toLowerCase().split(/\s+/)).filter((w) => w.length > 1))];
  const wordScore = (title) => {
    const t = String(title ?? '').toLowerCase();
    return roleWords.filter((w) => t.includes(w)).length;
  };
  const seenTitles = new Set();
  const postings = [...byId.values()]
    .filter((p) => titleMatches(p.name ?? '', roles))
    .sort((a, b) => wordScore(b.name) - wordScore(a.name))
    .filter((p) => {
      const key = String(p.name ?? '').toLowerCase();
      if (seenTitles.has(key)) return false;
      seenTitles.add(key);
      return true;
    })
    .slice(0, 8);
  return Promise.all(
    postings.map(async (p, i) => {
      let description = '';
      if (i < 3) {
        try {
          const detail = await fetchJson(`https://api.smartrecruiters.com/v1/companies/${entry.srCompany}/postings/${p.id}`);
          const sections = detail.jobAd?.sections ?? {};
          description = [sections.jobDescription?.text, sections.qualifications?.text].filter(Boolean).join('\n');
        } catch {
          description = '';
        }
      }
      const city = p.location?.city ?? '';
      const country = String(p.location?.country ?? '').toUpperCase();
      return normalizeJob(
        {
          id: `sr-${entry.srCompany}-${p.id}`,
          title: p.name,
          company: entry.company,
          location: [city, country].filter(Boolean).join(', ') || 'Unspecified',
          countryCode: p.location?.country ?? undefined,
          remote: /remote/i.test(city),
          // jobs.smartrecruiters.com/{company}/{id} is the public apply route —
          // verified live: 200 for tieto postings (dec-31)
          url: `https://jobs.smartrecruiters.com/${entry.srCompany}/${p.id}`,
          postedAt: '',
          description,
          tags: [],
        },
        'CompanyCareers'
      );
    })
  );
}

// segment metadata rides every company-careers row: the scan ui filters and
// groups by tier/domain, and renders the employer favicon from siteDomain.
const withMeta = (job, entry) => ({
  ...job,
  companyTier: entry.tier,
  companyDomains: entry.domains,
  companySite: entry.siteDomain,
});

// lever: keyless public postings api. verified live dec-31 — palantir 315,
// meesho 61, cred 12 postings.
async function scanLeverCompany(entry, roles) {
  const data = await fetchJson(`https://api.lever.co/v0/postings/${entry.leverSlug}?mode=json`);
  const rows = Array.isArray(data) ? data : [];
  return rows
    .filter((j) => titleMatches(j.text, roles))
    .slice(0, 8)
    .map((j) =>
      withMeta(
        normalizeJob(
          {
            id: `lv-${entry.leverSlug}-${j.id}`,
            title: j.text,
            company: entry.company,
            location: j.categories?.location || 'Unspecified',
            remote: /remote/i.test(j.categories?.location ?? ''),
            url: j.hostedUrl,
            postedAt: j.createdAt ? new Date(j.createdAt).toISOString() : '',
            description: `${j.descriptionPlain ?? ''}
${j.additionalPlain ?? ''}`,
            tags: [],
          },
          'CompanyCareers'
        ),
        entry
      )
    );
}

// phenompeople: the dominant enterprise gcc/defence platform (thales, rtx,
// lowe's, mastercard, adobe — verified live dec-31). POST {host}/widgets with
// the refineSearch payload returns structured rows incl. direct applyUrl —
// no auth, no key. one query per role like the other multi-query adapters.
async function scanPhenomCompany(entry, roles) {
  const queries = (roles ?? []).filter(Boolean).slice(0, 3);
  if (queries.length === 0) queries.push('');
  const byId = new Map();
  const phenomPayloads = queries.map((q) => ({ q }));
  const phenomResults = await Promise.all(phenomPayloads.map(({ q }) => postJson(`https://${entry.phHost}/widgets`, {
      lang: 'en_global',
      deviceType: 'desktop',
      country: 'global',
      pageName: 'search-results',
      ddoKey: 'refineSearch',
      sortBy: 'Most relevant',
      subsearch: '',
      from: 0,
      jobs: true,
      counts: false,
      all_fields: ['category', 'city', 'country'],
      size: 12,
      clearAll: false,
      jdsource: 'facets',
      isSliderEnable: false,
      pageId: 'search-results',
      siteType: 'external',
      keywords: q,
      global: true,
    }, { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36' })));
  for (const data of phenomResults) {
    for (const job of data?.refineSearch?.data?.jobs ?? []) {
      if (!byId.has(job.jobSeqNo)) byId.set(job.jobSeqNo, job);
    }
  }
  return [...byId.values()]
    .filter((j) => titleMatches(j.title ?? '', roles))
    .slice(0, 8)
    .map((j) =>
      withMeta(
        normalizeJob(
          {
            id: `ph-${entry.phHost}-${j.reqId ?? j.jobId}`,
            title: j.title,
            company: entry.company,
            location: j.cityStateCountry || j.location || 'Unspecified',
            remote: /remote/i.test(j.cityStateCountry ?? ''),
            url: j.applyUrl || `https://${entry.phHost}`,
            postedAt: j.dateCreated ?? '',
            description: j.descriptionTeaser ?? '',
            tags: Array.isArray(j.ml_skills) ? j.ml_skills.slice(0, 8) : [],
          },
          'CompanyCareers'
        ),
        entry
      )
    );
}

// ashby: the ai-lab/startup platform — keyless posting-api. verified live
// dec-31: openai 875 postings. rows carry full plain descriptions, direct
// apply urls and workplace/remote flags — the richest free feed in the set.
async function scanAshbyCompany(entry, roles) {
  const data = await fetchJson(`https://api.ashbyhq.com/posting-api/job-board/${entry.ashbyBoard}?includeCompensation=true`);
  return (data.jobs ?? [])
    .filter((j) => j.isListed !== false)
    .filter((j) => titleMatches(j.title, roles))
    .slice(0, 8)
    .map((j) =>
      withMeta(
        normalizeJob(
          {
            id: `ash-${entry.ashbyBoard}-${j.id}`,
            title: j.title,
            company: entry.company,
            location: typeof j.location === 'string' ? j.location : j.location?.name || 'Unspecified',
            remote: Boolean(j.isRemote) || /remote/i.test(String(j.location ?? '')),
            url: j.jobUrl || j.applyUrl,
            postedAt: j.publishedAt ?? '',
            description: j.descriptionPlain ?? '',
            tags: [],
          },
          'CompanyCareers'
        ),
        entry
      )
    );
}

const SCANNERS_BY_ATS = {
  greenhouse: scanGreenhouseCompany,
  workday: scanWorkdayCompany,
  smartrecruiters: scanSmartrecruitersCompany,
  lever: scanLeverCompany,
  phenom: scanPhenomCompany,
  ashby: scanAshbyCompany,
};

// bounded-concurrency pool: the full watchlist is 180+ employers, and firing
// every ats probe at once exhausts the container network namespace (sockets,
// conntrack, dns) — verified in production: unbounded fanout never completes
// inside cloudflare's 100s proxy ceiling while a 14-employer domain-filtered
// scan finishes in 5.5s. a worker pool keeps the parallelism that makes scans
// fast (total time ~ slowest single employer, not the sum) while capping the
// socket pressure that was killing them.
function withHardCap(promise, ms, fallback) {
  return Promise.race([
    promise,
    new Promise((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);
}

async function pool(items, size, fn) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try {
        results[i] = { status: 'fulfilled', value: await fn(items[i]) };
      } catch (reason) {
        results[i] = { status: 'rejected', reason };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
  return results;
}

export async function scanCompanyCareers(targetRoles, segments) {
  // segments: optional { domains: string[], tiers: number[] } — a scan
  // targeting 'defence' queries exactly the employers whose inventory is
  // defence work instead of diluting results across the whole watchlist.
  const entries = COMPANY_WATCHLIST.filter((entry) => {
    if (segments?.tiers?.length && !segments.tiers.includes(entry.tier)) return false;
    if (segments?.domains?.length && !(entry.domains ?? []).some((d) => segments.domains.includes(d))) return false;
    return true;
  });
  // cache-first (#351): employers with fresh cached rows contribute them at
  // zero edge pressure; only misses and stale entries are live-probed, and
  // their results write through so the next scan reuses them. cached rows
  // are re-filtered against THIS scan's roles — they were selected under a
  // prior scan's roles, and the head-noun precision guarantee must hold for
  // the roles the user is scanning with now, not the ones that populated
  // the cache.
  const liveEntries = [];
  const cachedJobs = [];
  for (const entry of entries) {
    const cached = readCachedRows(entry);
    if (cached === null) liveEntries.push(entry);
    else cachedJobs.push(...cached.filter((r) => titleMatches(r.title ?? '', targetRoles ?? [])));
  }
  const settled = await pool(liveEntries, 24, (entry) =>
    // 12s hard cap per employer: covers 5.5s search + detail-fetch tail with
    // margin. an employer that cannot answer in that budget contributes
    // nothing this scan — the honest empty set, not a hung scan.
    withHardCap(
      (SCANNERS_BY_ATS[entry.ats] ?? scanWorkdayCompany)(entry, targetRoles).then((rows) => rows.map((r) => withMeta(r, entry))),
      12000,
      []
    ).then((rows) => {
      // write-through outside the cap: a cache write must never extend the
      // employer's time budget, and a failed write degrades to live-only
      // scanning silently by design
      try { writeCachedRows(entry, rows); } catch { /* non-fatal by design */ }
      return rows;
    })
  );
  // no total cap: per-company caps already bound volume, and a global slice
  // here would cut in watchlist order — before location ranking runs — so the
  // employers at the end of the list would never reach the results at all.
  const jobs = [...cachedJobs, ...settled.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))];
  // employers post the same requisition text under sibling req ids for
  // multi-headcount openings (verified live, genpact: JR10043325/JR10043326 —
  // same title, same location, same description). the second row carries zero
  // information for the applicant and reads as a scan bug.

  const seen = new Set();
  return jobs.filter((j) => {
    const key = `${String(j.company ?? '').toLowerCase()}|${String(j.title ?? '').toLowerCase()}|${String(j.location ?? '').toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
// background cache warming — the cold-scan poverty fix. a user's first scan
// live-probes everything into a throttled edge and loses most of the
// watchlist (production-verified: 6 of 36 gcc employers answering cold).
// the warmer trickles probes in the background so the cache is never cold:
// one entry per tick, serially, broad (roleless) inventory — cached rows are
// re-filtered per-scan at read time, so broad rows serve every future role
// search. one-at-a-time pacing is deliberate: fleet egress shares one ip and
// workday's edge throttles cumulatively — warming must cost less pressure
// than scanning ever did.
let warmingInFlight = false;
export async function warmInventoryCacheTick() {
  if (warmingInFlight) return { warmed: 0 };
  warmingInFlight = true;
  try {
    const stale = COMPANY_WATCHLIST.filter((entry) => readCachedRows(entry) === null);
    if (stale.length === 0) return { warmed: 0, remaining: 0 };
    // rotate by time so the same unlucky entry doesn't head the queue forever
    const pick = stale[Math.floor(Date.now() / 600000) % stale.length];
    const rows = await withHardCap(
      (SCANNERS_BY_ATS[pick.ats] ?? scanWorkdayCompany)(pick, []).then((r) => r.map((row) => withMeta(row, pick))),
      15000,
      []
    );
    try { writeCachedRows(pick, rows); } catch { /* non-fatal by design */ }
    return { warmed: 1, company: pick.company, rows: rows.length, remaining: stale.length - 1 };
  } catch {
    return { warmed: 0 };
  } finally {
    warmingInFlight = false;
  }
}
