/** Job discovery and market lane: uses real scan/service data when supplied; never fabricates postings, salary, or demand. */
import { capabilityText, computeTailorAlignment } from './shared.mjs';
import { queryCompanyRows, companyCount } from '../services/companyDirectory.mjs';

const lower = (v) => String(v ?? '').toLowerCase();
const arr = (v) => Array.isArray(v) ? v.filter(Boolean) : [];

function jobsFromContext(ctx) {
  return arr(ctx.services?.jobs ?? ctx.services?.scanResults?.jobs ?? ctx.profile?.jobs);
}
function jobKey(job) {
  return [lower(job.title ?? job.role), lower(job.company), lower(job.location), String(job.url ?? job.applyUrl ?? '').replace(/[?#].*$/, '')].join('|');
}
function extractLocation(message, profile) {
  const hit = String(message ?? '').match(/(?:in|around|near)\s+([a-z .'-]{2,60})(?:\s|$)/i)?.[1]?.trim();
  return hit || String(profile?.location ?? '').split(',')[0]?.trim() || '';
}
function searchTerm(message) {
  return String(message ?? '').match(/(?:for|about|on)\s+([a-z0-9+# .'-]{2,80})(?:\s+jobs?|\s+roles?|$)/i)?.[1]?.trim() ?? '';
}
function rank(job, profile, jdText = '') {
  const hay = [job.title, job.role, job.description, job.tags, job.skills, job.company].flat().filter(Boolean).join('\n');
  const alignment = computeTailorAlignment(profile ?? {}, jdText || hay);
  return { job, score: alignment ? Math.max(0, 100 - alignment.missing.length * 8) : 0, matched: alignment?.emphasized ?? [], missing: alignment?.missing ?? [] };
}
function noLiveJobs(capability, action, extra = {}) {
  return capabilityText(capability, `No live job-scan result was supplied to this capability. Run a real market scan first; I will not invent postings, demand, salaries, or hiring signals.`, { data: { action, liveDataRequired: true, ...extra } });
}

export const handlers = {
  'scan-job-sources': ({ capability, ctx }) => {
    const jobs = jobsFromContext(ctx);
    if (!jobs.length) return noLiveJobs(capability, 'scan-required', { sources: ['Remotive', 'Arbeitnow', 'Jobicy'] });
    const sources = [...new Set(jobs.map((j) => j.source ?? 'unknown'))];
    return capabilityText(capability, `Real scan evidence is available: ${jobs.length} postings across ${sources.length} source(s): ${sources.join(', ')}.`, { data: { action: 'scan-evidence', count: jobs.length, sources } });
  },

  'dedupe-jobs': ({ capability, ctx }) => {
    const jobs = jobsFromContext(ctx);
    if (!jobs.length) return noLiveJobs(capability, 'dedupe-requires-scan');
    const seen = new Map();
    for (const job of jobs) {
      const key = jobKey(job);
      if (!seen.has(key)) seen.set(key, job);
      else seen.get(key).duplicates = (seen.get(key).duplicates ?? 0) + 1;
    }
    const unique = [...seen.values()];
    return capabilityText(capability, `Deduplicated ${jobs.length} postings to ${unique.length} unique role/company/location/url keys; ${jobs.length - unique.length} duplicates collapsed.`, { data: { total: jobs.length, unique: unique.length, duplicates: jobs.length - unique.length, jobs: unique.slice(0, 20) } });
  },

  'rank-job-fit': ({ capability, ctx }) => {
    const jobs = jobsFromContext(ctx);
    if (!jobs.length) return noLiveJobs(capability, 'ranking-requires-scan');
    const ranked = jobs.map((j) => rank(j, ctx.profile)).sort((a, b) => b.score - a.score);
    return capabilityText(capability, `Ranked ${ranked.length} real postings against verified profile evidence. Best match: ${ranked[0]?.job.title ?? ranked[0]?.job.role ?? 'unknown'} at ${ranked[0]?.job.company ?? 'unknown'} (${ranked[0]?.score}/100 heuristic fit).`, { data: { ranked: ranked.slice(0, 20), heuristic: true } });
  },

  'explain-match': ({ capability, ctx }) => {
    const jobs = jobsFromContext(ctx);
    if (!jobs.length) return noLiveJobs(capability, 'explanation-requires-scan');
    const target = jobs[0];
    const scored = rank(target, ctx.profile);
    return capabilityText(capability, `Match explanation for ${target.title ?? target.role ?? 'the first scanned role'}: supported signals ${scored.matched.slice(0, 6).join(', ') || 'none direct'}; gaps ${scored.missing.slice(0, 6).join(', ') || 'none detected'}. This is lexical evidence, not an employer decision.`, { data: scored });
  },

  'company-intel': ({ capability, ctx }) => {
    const term = searchTerm(ctx.message) || String(ctx.message ?? '').match(/(?:company|employer)\s+(?:intel|brief|research)\s+(?:for|on)\s+(.+)$/i)?.[1]?.trim() || '';
    const rows = term ? queryCompanyRows({ search: term }).slice(0, 8) : [];
    if (!rows.length) return capabilityText(capability, `No verified company-directory entry was found${term ? ` for “${term}”` : ''}. I will not invent company facts; use the employer registry or provide a careers URL.`, { data: { action: 'not-found', term } });
    return capabilityText(capability, `Company directory evidence found ${rows.length} matching entr${rows.length === 1 ? 'y' : 'ies'} for “${term}”: ${rows.slice(0, 3).map((r) => `${r.name} (${r.city}, ${r.atsPortal})`).join('; ')}.`, { data: { rows, deterministic: true } });
  },

  'role-market-map': ({ capability, ctx }) => {
    const term = searchTerm(ctx.message);
    const rows = queryCompanyRows({ search: term }).slice(0, 100);
    if (!rows.length) return capabilityText(capability, `No company-directory rows matched${term ? ` “${term}”` : ' the requested role'}. Market mapping requires real directory or scan evidence.`, { data: { action: 'insufficient-evidence', directorySize: companyCount() } });
    const cities = {};
    const industries = {};
    for (const r of rows) { cities[r.city] = (cities[r.city] ?? 0) + 1; industries[r.industry] = (industries[r.industry] ?? 0) + 1; }
    return capabilityText(capability, `Role market map from the local verified directory: ${rows.length} matching employer rows. Top cities: ${Object.entries(cities).sort((a,b)=>b[1]-a[1]).slice(0,5).map(([k,v])=>`${k} (${v})`).join(', ')}.`, { data: { rows: rows.slice(0, 30), cities, industries, heuristic: 'directory-count', directorySize: companyCount() } });
  },

  'location-radius-search': ({ capability, ctx }) => {
    const location = extractLocation(ctx.message, ctx.profile);
    if (!location) return capabilityText(capability, 'Add your location or name a city so I can search the verified employer directory.', { data: { action: 'location-required' } });
    const rows = queryCompanyRows({ search: location }).slice(0, 40);
    return capabilityText(capability, rows.length ? `Found ${rows.length} verified employer-directory rows matching ${location}. Radius expansion is not fabricated; exact cities are shown so you can widen the search deliberately.` : `No verified employer-directory rows matched ${location}. Try a nearby metro or remote search instead of relying on an approximate radius guess.`, { data: { location, rows, exactDirectoryMatch: true } });
  },

  'salary-benchmark': ({ capability }) => capabilityText(capability, 'Salary benchmarking needs real compensation data or user-provided offers. No verified salary dataset is connected, so I will not invent a market range. Provide offer numbers or a trusted salary source to compare.', { data: { action: 'unavailable-no-verified-dataset', honestyBoundary: true } }),

  'hiring-signal-timeline': ({ capability, ctx }) => {
    const jobs = jobsFromContext(ctx);
    if (!jobs.length) return noLiveJobs(capability, 'timeline-requires-scan');
    const dated = jobs.filter((j) => j.postedAt || j.posted_at || j.date).map((j) => ({ title: j.title ?? j.role, company: j.company, at: j.postedAt ?? j.posted_at ?? j.date, source: j.source }));
    return capabilityText(capability, `Hiring timeline evidence: ${dated.length}/${jobs.length} scanned postings carry dates. I can sort observed posting dates, but cannot infer hiring urgency beyond the evidence.`, { data: { dated, undated: jobs.length - dated.length } });
  },

  'save-search-alert': ({ capability, ctx }) => capabilityText(capability, `Search-alert creation is approval-gated because it changes future automation behavior. No alert was created in chat. Recommended query evidence: role “${searchTerm(ctx.message) || 'unspecified'}”, location “${extractLocation(ctx.message, ctx.profile) || 'unspecified'}”.`, { data: { action: 'approval-required', sideEffect: 'save-search-alert' } }),
};
