// moved verbatim from server/index.mjs — file-size decomposition (#160).
// pure move, zero behavior change.

import { rankJobsForUser } from '../jobs/ranking.mjs';
import { scanRemotive, scanAdzuna, scanJooble, scanArbeitnow, scanJobicy, scanRemoteOk, scanCompanyCareers } from '../jobs/adapters.mjs';
import { normalizeJob, convertSalary, extractSkills, detectSalaryCurrency, formatSalary } from '../jobs/normalize.mjs';
import { loadState, saveState } from '../state/workspace.mjs';
import { deepCheckJob, extractJobRequirements, judgeRequirementBatch } from '../ai/deepCheck.mjs';

export function registerScanRoutes(app) {
app.post('/api/jobs/scan', async (req, res) => {
  // Express does not catch async handler errors — an unhandled rejection here
  // kills the whole process, and in hosted mode one malformed request is a
  // remote kill switch for the tenant. Validate the input shape honestly and
  // contain any downstream failure to the request that caused it.
  try {
  if (req.body != null && (typeof req.body !== 'object' || Array.isArray(req.body))) {
    return res.status(400).json({ ok: false, code: 'invalid', error: 'scan request must be a json object' });
  }
  const body = req.body ?? {};
  if (body.targetRoles != null && (!Array.isArray(body.targetRoles) || body.targetRoles.some((r) => typeof r !== 'string'))) {
    return res.status(400).json({ ok: false, code: 'invalid', error: 'targetRoles must be an array of strings' });
  }
  if (body.skills != null && (!Array.isArray(body.skills) || body.skills.some((s) => typeof s !== 'string'))) {
    return res.status(400).json({ ok: false, code: 'invalid', error: 'skills must be an array of strings' });
  }
  if (body.country != null && (typeof body.country !== 'string' || !/^[A-Za-z]{2}$/.test(body.country))) {
    return res.status(400).json({ ok: false, code: 'invalid', error: 'country must be a two-letter iso code' });
  }
  const KNOWN_DOMAINS = ['gcc', 'services', 'defence', 'automobile', 'product', 'unicorn', 'startup', 'fintech', 'telecom', 'banking', 'consumer', 'industrial', 'pharma', 'energy'];
  if (body.domains != null && (!Array.isArray(body.domains) || body.domains.some((d) => typeof d !== 'string' || !KNOWN_DOMAINS.includes(d)))) {
    return res.status(400).json({ ok: false, code: 'invalid', error: `domains must be a subset of: ${KNOWN_DOMAINS.join(', ')}` });
  }
  if (body.tiers != null && (!Array.isArray(body.tiers) || body.tiers.some((t) => typeof t !== 'number' || t < 1 || t > 5))) {
    return res.status(400).json({ ok: false, code: 'invalid', error: 'tiers must be numbers between 1 and 5' });
  }
  if (body.currency != null && (typeof body.currency !== 'string' || !/^[A-Z]{3}$/.test(body.currency))) {
    return res.status(400).json({ ok: false, code: 'invalid', error: 'currency must be an iso-4217 code' });
  }
  // numerics must be numerics — a string salary or a negative floor used to
  // sail through and silently corrupt fit comparisons downstream
  if (body.minSalary != null && (typeof body.minSalary !== 'number' || !Number.isFinite(body.minSalary) || body.minSalary < 0)) {
    return res.status(400).json({ ok: false, code: 'invalid', error: 'minSalary must be a non-negative number' });
  }
  const sourcesScanned = [];
  const allJobs = [];
  let liveApiCount = 0;

  // country inference: extraction rarely populates profile.country, but the
  // user's city is right there in preferredLocations — 'whitefield, bangalore'
  // IS india. without this the scan market AND the salary currency both fell
  // back to US/USD for exactly the users the india positioning is built for.
  const CITY_COUNTRY = [
    [/\b(bangalore|bengaluru|hyderabad|mumbai|pune|chennai|delhi|gurgaon|gurugram|noida|kolkata|coimbatore|nashik|whitefield|koramangala|india)\b/i, 'in'],
    [/\b(london|manchester|edinburgh|uk|united kingdom)\b/i, 'gb'],
    [/\b(berlin|munich|hamburg|frankfurt|germany)\b/i, 'de'],
    [/\b(singapore)\b/i, 'sg'],
    [/\b(dubai|abu dhabi|uae)\b/i, 'ae'],
    [/\b(sydney|melbourne|australia)\b/i, 'au'],
    [/\b(toronto|vancouver|montreal|canada)\b/i, 'ca'],
    [/\b(new york|san francisco|seattle|austin|boston|chicago|united states|usa|us)\b/i, 'us'],
  ];
  const JOOBLE_COUNTRY_NAMES = {
    in: 'India', us: 'United States', gb: 'United Kingdom', de: 'Germany', sg: 'Singapore',
    ae: 'United Arab Emirates', au: 'Australia', ca: 'Canada', fr: 'France', nl: 'Netherlands',
  };
  const inferredCountry = (() => {
    const haystack = (Array.isArray(body.preferredLocations) ? body.preferredLocations.join(' ') : '') ;
    if (!haystack) return undefined;
    for (const [re, cc] of CITY_COUNTRY) if (re.test(haystack)) return cc;
    return undefined;
  })();
  const scanCountry = typeof body.country === 'string' ? body.country : inferredCountry;
  const scanners = [
    { name: 'Remotive', fn: scanRemotive },
    { name: 'Arbeitnow', fn: scanArbeitnow },
    { name: 'Jobicy', fn: scanJobicy },
    { name: 'RemoteOK', fn: scanRemoteOk },
    {
      name: 'CompanyCareers',
      fn: (roles) =>
        scanCompanyCareers(
          roles,
          body.domains?.length || body.tiers?.length ? { domains: body.domains, tiers: body.tiers } : undefined
        ),
    },
    ...(process.env.ADZUNA_APP_ID && process.env.ADZUNA_APP_KEY
      ? [{ name: 'Adzuna', fn: (roles, city) => scanAdzuna(roles, scanCountry, city) }]
      : []),
    ...(process.env.JOOBLE_API_KEY
      ? [{ name: 'Jooble', fn: (roles, city) => scanJooble(roles, city, scanCountry ? (JOOBLE_COUNTRY_NAMES[scanCountry.toLowerCase()] ?? scanCountry) : undefined) }]
      : []),
  ];

  // #363: an empty role list must not mean a generic scan — extraction never
  // populates targetRoles, so non-tech users scanned into the unfiltered
  // inventory where tech boards dominate and the clustering step then
  // 'predicts' tech roles: the teacher-in-coimbatore failure verified in
  // production dogfooding. the user's own profession is the honest seed:
  // headline first, then recent role titles — what they ARE, not what the
  // inventory happens to carry.
  let scanRoles = Array.isArray(body.targetRoles) ? body.targetRoles.filter(Boolean) : [];
  if (scanRoles.length === 0) {
    const profile = loadState().profile;
    const derived = [
      profile?.headline,
      ...(profile?.roles ?? []).slice(0, 2).map((r) => r?.title),
    ].filter((s) => typeof s === 'string' && s.trim().length > 2);
    scanRoles = [...new Set(derived)].slice(0, 3);
  }
  // adzuna city precision: 'where' makes tier-2/3 inventory surface at the
  // source — verified live: teacher/coimbatore 51 rows with the city param
  // vs. buried nationally without it. first preferred location is the user's
  // own city in practice.
  const scanCity = Array.isArray(body.preferredLocations) && typeof body.preferredLocations[0] === 'string'
    ? body.preferredLocations[0].split(',')[0].trim() || undefined
    : undefined;
  const results = await Promise.allSettled(scanners.map((s) => s.fn(scanRoles, scanCity)));
  results.forEach((result, i) => {
    if (result.status === 'fulfilled' && result.value.length > 0) {
      allJobs.push(...result.value);
      liveApiCount += result.value.length;
      sourcesScanned.push({ name: scanners[i].name, count: result.value.length, status: 'live' });
    } else {
      sourcesScanned.push({ name: scanners[i].name, count: 0, status: 'fallback' });
    }
  });

  // No fabricated rows: when every live source is unreachable the response is
  // an honest empty result with per-source fallback status — the UI renders
  // the "no scan yet" state rather than invented postings.
  // every salary figure is converted into the requester's currency before
  // ranking or scoring touches it — without this the comparison was raw
  // numbers across currencies: ₹12,00,000 versus $80,000 compared as
  // 1200000 < 80000, scoring a job paying 5x the requirement as unfit.
  // no explicit currency: infer from the scan market — a Bangalore user
  // scanning India expects lakhs, not dollars (the india marketing page
  // literally promises this, and the product was contradicting it: #410).
  // explicit profile currency always wins; USD remains the global fallback.
  const MARKET_TO_CURRENCY = { in: 'INR', us: 'USD', gb: 'GBP', de: 'EUR', sg: 'SGD', ae: 'AED', au: 'AUD', ca: 'CAD' };
  const inferredCurrency = scanCountry ? MARKET_TO_CURRENCY[scanCountry.toLowerCase()] : undefined;
  const targetCurrency = typeof body.currency === 'string' ? body.currency : (inferredCurrency ?? 'USD');
  const normalizedJobs = allJobs.map((job) => {
    const from = job.salaryCurrency
      ?? detectSalaryCurrency(job.salaryText ?? job.salaryLabel ?? '', job.source, scanCountry?.toLowerCase());
    if (from === targetCurrency) return job;
    const salaryMin = convertSalary(job.salaryMin, from, targetCurrency);
    const salaryMax = convertSalary(job.salaryMax, from, targetCurrency);
    return {
      ...job,
      salaryMin,
      salaryMax,
      salaryCurrency: targetCurrency,
      estimatedSalaryMin: convertSalary(job.estimatedSalaryMin, 'USD', targetCurrency),
      estimatedSalaryMax: convertSalary(job.estimatedSalaryMax, 'USD', targetCurrency),
      // #380: estimated salaries are denominated in USD by estimateSalary —
      // converting them by the posting's market currency (INR for India rows)
      // divided them by ~85 a second time: the production-observed
      // 'est. $1k – $2k'. the estimated conversions above pin USD explicitly.
      salaryLabel: job.salaryEstimated
        ? `est. ${formatSalary(convertSalary(job.estimatedSalaryMin, from, targetCurrency), convertSalary(job.estimatedSalaryMax, from, targetCurrency), targetCurrency)}`
        : formatSalary(salaryMin, salaryMax, targetCurrency),
      // the unconverted figures stay visible for honesty in the inspector
      originalSalary: job.salaryMin !== undefined
        ? { min: job.salaryMin, max: job.salaryMax, currency: from }
        : undefined,
    };
  });
  // multi-location collapse (#383): employer ATSs replicate the same role
  // once per office — brex x4 rows for one opening. same company+title is
  // one role; the locations merge into a single row. bonus correctness: the
  // joined location string means geo-matching now sees ALL offices — a
  // bangalore user matches the row if ANY office is bangalore, instead of
  // only when the arbitrary first location happened to be. employer-direct
  // urls win over aggregator urls for the same role.
  const collapsedByRole = new Map();
  for (const job of normalizedJobs) {
    const key = `${String(job.company ?? '').toLowerCase().trim()}::${String(job.title ?? '').toLowerCase().trim()}`;
    const existing = collapsedByRole.get(key);
    if (!existing) {
      collapsedByRole.set(key, { ...job });
      continue;
    }
    const locs = new Set(String(existing.location ?? '').split(' · ').filter(Boolean));
    for (const l of String(job.location ?? '').split(' · ').filter(Boolean)) locs.add(l);
    const locArr = [...locs];
    existing.location = locArr.slice(0, 4).join(' · ') + (locArr.length > 4 ? ` +${locArr.length - 4} more` : '');
    const existingIsAggregator = /adzuna|remotive|jobicy|arbeitnow/i.test(String(existing.source ?? ''));
    const incomingIsDirect = !/adzuna|remotive|jobicy|arbeitnow/i.test(String(job.source ?? ''));
    if (existingIsAggregator && incomingIsDirect && job.url) {
      existing.url = job.url;
      existing.source = job.source;
    }
  }
  const dedupedJobs = [...collapsedByRole.values()];

  const ranked = rankJobsForUser(dedupedJobs, body).slice(0, 60);
  // watched-posting presence is answered against the FULL normalized
  // inventory, never the ranked cut: a posting ranked out of the top 60 is
  // still open, and absence evidence built on truncation would be a lie
  // (#262 review). the client watches what it applied to.
  const watchedIds = Array.isArray(body.watchedIds) ? body.watchedIds.filter((x) => typeof x === 'string').slice(0, 200) : [];
  const inventoryIds = new Set(normalizedJobs.map((j) => String(j.id ?? '')));
  const watchedPresent = watchedIds.filter((id) => inventoryIds.has(id));
  // absence is verified truth too: the full inventory was checked. ids the
  // cap dropped appear in neither list — honestly untracked, never presumed.
  const watchedAbsent = watchedIds.filter((id) => !inventoryIds.has(id));
  // coverage evidence: a source that returned inventory responded — absence
  // in it is meaningful. a board that returned nothing proves nothing either
  // way, so its sources must not appear here.
  const scannedSources = [...new Set(normalizedJobs.map((j) => String(j.source ?? '')).filter(Boolean))];
  // activity depth: scan completion is a high-signal event the notification
  // bell should show — the feed was extension-only, so server-side scans
  // were invisible (testing-agent finding, dec-30). throttled so a user
  // hammering rescan doesn't drown the feed.
  try {
    const { logActivityEvent } = await import('../services/activityEvents.mjs');
    logActivityEvent('scan_completed', {
      detail: `${ranked.length} matches from ${sourcesScanned.length} sources${body.targetRoles?.length ? ` — ${body.targetRoles.slice(0, 2).join(', ')}` : ''}`,
      throttleMs: 60_000,
    });
  } catch { /* activity logging must never break scanning */ }
  res.json({
    ok: true,
    jobs: ranked,
    watchedPresent,
    watchedAbsent,
    scannedSources,
    // everything gathered before ranking + the display cut — reporting
    // ranked.length here capped 'scanned' at 60 and made the funnel read
    // '60 scanned · 60 matched', a meaningless artifact.
    totalScanned: normalizedJobs.length,
    liveApiCount,
    sourcesScanned,
    scannedAt: new Date().toISOString(),
  });
  } catch (err) {
    console.error('[api] jobs/scan failed:', err instanceof Error ? err.stack ?? err.message : err);
    if (!res.headersSent) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'scan failed' });
    }
  }
});

// deep-check: per-requirement verdicts for one job — the free counter to
// pay-per-check scanners. one focused inference, then code enforces that
// every evidence quote really exists in the resume: no line, no claim.
app.post('/api/jobs/deep-check', async (req, res) => {
  try {
    const body = req.body ?? {};
    if (typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({ ok: false, code: 'invalid', error: 'request must be a json object' });
    }
    const job = body.job;
    if (!job || typeof job !== 'object' || typeof job.title !== 'string' || !job.title.trim()) {
      return res.status(400).json({ ok: false, code: 'invalid', error: 'job.title is required' });
    }
    const profile = body.profile;
    if (!profile || typeof profile !== 'object') {
      return res.status(400).json({ ok: false, code: 'invalid', error: 'profile object is required' });
    }
    const hasContent = (profile.experience ?? []).length > 0 || (profile.summary ?? '').trim().length > 0;
    if (!hasContent) {
      return res.status(400).json({ ok: false, code: 'invalid', error: 'profile has no content to check — extract or write your resume first' });
    }
    // two-phase batched mode (#245): extraction and judgment are separate
    // small inferences so rows render progressively instead of one inference
    // hitting the CPU timeout wall. default stays the legacy single-shot.
    if (body.mode === 'extract') {
      const extraction = await extractJobRequirements(job);
      if (!extraction.ok) return res.status(502).json({ ok: false, error: extraction.error });
      return res.json(extraction);
    }
    if (body.mode === 'prep') {
      const { generateInterviewPrep } = await import('../ai/deepCheck.mjs');
      const verdicts = Array.isArray(body.verdicts) ? body.verdicts.slice(0, 10) : [];
      const prep = await generateInterviewPrep(job, profile, verdicts);
      if (!prep.ok) return res.status(502).json({ ok: false, error: prep.error });
      return res.json(prep);
    }
    if (body.mode === 'judge') {
      const batch = Array.isArray(body.requirements) ? body.requirements.slice(0, 3) : [];
      const judged = await judgeRequirementBatch(job, profile, batch);
      if (!judged.ok) return res.status(502).json({ ok: false, error: judged.error });
      return res.json(judged);
    }
    const result = await deepCheckJob(job, profile);
    if (!result.ok) {
      return res.status(502).json({ ok: false, error: result.error });
    }
    try {
      const { logActivityEvent } = await import('../services/activityEvents.mjs');
      logActivityEvent('deep_check_completed', {
        // ad-hoc pasted roles carry the no-storage promise: the title is the
        // recruiter's confidential posting, not the user's data — the feed
        // records THAT a check ran, never what was pasted.
        detail: job.adHoc
          ? `${result.counts.met}/${result.counts.total} requirements met — inbound pasted role`
          : `${result.counts.met}/${result.counts.total} requirements met — ${job.title}${job.company ? ` at ${job.company}` : ''}`,
        throttleMs: 30_000,
      });
    } catch { /* activity logging must never break the check */ }
    res.json(result);
  } catch (err) {
    console.error('[api] jobs/deep-check failed:', err instanceof Error ? err.stack ?? err.message : err);
    if (!res.headersSent) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'deep check failed' });
    }
  }
});
}
