// job-board scan adapters — moved verbatim from server/index.mjs as part
// of the file-size decomposition (#160). pure move, zero behavior change.
// each adapter fans out to one public board api and normalizes results to
// the internal job shape; adzuna activates only when keys are configured.

async function fetchJson(url) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(5500),
    headers: { 'User-Agent': 'resume-scan/0.1 (+https://resume-scan.local)', Accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

import { normalizeJob } from './normalize.mjs';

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

export async function scanAdzuna(targetRoles, country) {
  // adzuna operates per-market endpoints with real local inventory — india
  // included — unlike the remote-first western boards. keys come from env or
  // the platform config; absent keys mean the scanner is honestly inactive
  // rather than fabricated.
  const appId = process.env.ADZUNA_APP_ID || '';
  const appKey = process.env.ADZUNA_APP_KEY || '';
  if (!appId || !appKey) return [];
  const market = /^[a-z]{2}$/i.test(String(country ?? '').trim()) ? String(country).trim().toLowerCase() : 'in';
  const role = (targetRoles ?? [])[0] ?? '';
  const params = new URLSearchParams({
    app_id: appId,
    app_key: appKey,
    results_per_page: '30',
    ...(role ? { what: role } : {}),
  });
  const data = await fetchJson(`https://api.adzuna.com/v1/api/jobs/${market}/search/1?${params}`);
  return (data.results || []).slice(0, 30).map((j) =>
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
