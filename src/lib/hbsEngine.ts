import type { ResumeProfile } from '../types';

/* ---------- .hbs BYO-AI Market Engine: prompt templating ---------- */

export interface HbsPreset {
  id: string;
  name: string;
  description: string;
  template: string;
}

export const HBS_PRESETS: HbsPreset[] = [
  {
    id: 'global-remote',
    name: 'Global Remote ATS Scanner',
    description: 'Worldwide remote-first roles across major ATS portals',
    template: `You are a job market research engine. Find 8-12 current openings for:
{{targetRoles}}

Candidate constraints:
- Verified skills: {{verifiedSkills}}
- Preferred locations: {{preferredLocations}} (remote-first: {{workMode}})
- Experience: {{experienceYears}} years

Search Greenhouse (boards.greenhouse.io), Lever (jobs.lever.co), Workday (myworkdayjobs.com), and company career pages globally. Remote roles anywhere in the world are in scope.

Return ONLY a JSON array (no markdown fences, no commentary), each object:
{"title": "...", "company": "...", "location": "...", "applyUrl": "https://...", "description": "1-2 sentence summary", "requiredSkills": ["..."]}`,
  },
  {
    id: 'india-bengaluru',
    name: 'India & Bengaluru Tech Hub Scanner',
    description: 'Bengaluru/India hybrid+onsite roles incl. Wellfound & Instahyre',
    template: `You are a job market research engine focused on India. Find 8-12 current openings for:
{{targetRoles}}

Candidate constraints:
- Verified skills: {{verifiedSkills}}
- Preferred locations: Bengaluru, India (also consider {{preferredLocations}})
- Experience: {{experienceYears}} years

Prioritize boards.greenhouse.io, jobs.lever.co, myworkdayjobs.com company portals with offices in Bengaluru/India, plus Wellfound and Instahyre listings. Include hybrid and onsite roles in Bengaluru, and India-remote roles.

Return ONLY a JSON array (no markdown fences, no commentary), each object:
{"title": "...", "company": "...", "location": "...", "applyUrl": "https://...", "description": "1-2 sentence summary", "requiredSkills": ["..."]}`,
  },
];

/** Render a .hbs market prompt with Knowledge-Graph-derived variables. */
export function renderHbsPrompt(template: string, profile: ResumeProfile): string {
  const roles = (profile.targetRoles ?? []).length > 0 ? profile.targetRoles.join(', ') : profile.headline || 'Software Engineer';
  const skills = profile.skills.slice(0, 14).join(', ') || 'general software development';
  const locations = profile.preferredLocations.length > 0 ? profile.preferredLocations.join(', ') : profile.location || 'Any';
  const vars: Record<string, string> = {
    targetRoles: roles,
    verifiedSkills: skills,
    preferredLocations: locations,
    workMode: profile.workMode ?? 'any',
    experienceYears: String(profile.yearsExperience ?? ''),
  };
  return template.replace(/\{\{(\w+)\}\}/g, (m, key: string) => vars[key] ?? m);
}

/* ---------- strict response validation ---------- */

export interface ValidatedMarketJob {
  title: string;
  company: string;
  location: string;
  applyUrl: string;
  description: string;
  requiredSkills: string[];
  portalFamily: 'greenhouse' | 'lever' | 'workday' | 'taleo' | 'wellfound' | 'instahyre' | 'linkedin' | 'other';
}

export interface HbsValidationReport {
  valid: boolean;
  error?: string;
  jobs: ValidatedMarketJob[];
  stats: { parsed: number; droppedInvalidUrl: number; droppedMissingTitle: number; duplicates: number };
}

export function detectPortalFamily(url: string): ValidatedMarketJob['portalFamily'] {
  const u = url.toLowerCase();
  if (u.includes('greenhouse.io')) return 'greenhouse';
  if (u.includes('lever.co')) return 'lever';
  if (u.includes('myworkdayjobs.com')) return 'workday';
  if (u.includes('taleo.net')) return 'taleo';
  if (u.includes('wellfound.com')) return 'wellfound';
  if (u.includes('instahyre.com')) return 'instahyre';
  if (u.includes('linkedin.com')) return 'linkedin';
  return 'other';
}

/** Strip markdown code fences / leading prose around a JSON array payload. */
export function extractJsonArray(raw: string): string | null {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = (fenced ? fenced[1] : raw).trim();
  const start = candidate.indexOf('[');
  const end = candidate.lastIndexOf(']');
  if (start === -1 || end === -1 || end <= start) return null;
  return candidate.slice(start, end + 1);
}

/**
 * Strictly validate a pasted BYO-AI response: strips markdown fences, requires https applyUrl,
 * drops title-less entries, dedupes by title+company, detects portal family.
 */
export function validateMarketJson(raw: string): HbsValidationReport {
  const stats = { parsed: 0, droppedInvalidUrl: 0, droppedMissingTitle: 0, duplicates: 0 };
  const empty = { valid: false as const, jobs: [], stats };
  const text = raw.trim();
  if (!text) return { ...empty, error: 'Paste the AI response first — the input is empty' };

  const jsonSlice = extractJsonArray(text);
  if (!jsonSlice) return { ...empty, error: 'No JSON array found — paste the full response including the [ … ] block' };

  let arr: unknown;
  try {
    arr = JSON.parse(jsonSlice);
  } catch {
    return { ...empty, error: 'JSON parse failed — the response is malformed (check for trailing commas or truncated output)' };
  }
  if (!Array.isArray(arr) || arr.length === 0) return { ...empty, error: 'JSON parsed but the array is empty' };

  const seen = new Set<string>();
  const jobs: ValidatedMarketJob[] = [];
  for (const item of arr as Array<Record<string, unknown>>) {
    if (typeof item !== 'object' || item === null) continue;
    stats.parsed += 1;
    const title = String(item.title ?? item.role ?? '').trim();
    if (!title) {
      stats.droppedMissingTitle += 1;
      continue;
    }
    const applyUrl = String(item.applyUrl ?? item.url ?? item.link ?? '').trim();
    if (!/^https:\/\/.+\..+/.test(applyUrl)) {
      stats.droppedInvalidUrl += 1;
      continue;
    }
    const company = String(item.company ?? 'Unknown company').trim();
    const key = `${title.toLowerCase()}|${company.toLowerCase()}`;
    if (seen.has(key)) {
      stats.duplicates += 1;
      continue;
    }
    seen.add(key);
    jobs.push({
      title,
      company,
      location: String(item.location ?? 'Remote').trim(),
      applyUrl,
      description: String(item.description ?? item.summary ?? '').trim(),
      requiredSkills: Array.isArray(item.requiredSkills) ? (item.requiredSkills as unknown[]).map(String).slice(0, 12) : [],
      portalFamily: detectPortalFamily(applyUrl),
    });
  }

  if (jobs.length === 0) {
    return { ...empty, error: `All ${stats.parsed} entries were dropped — every job needs a title and an https:// applyUrl` };
  }
  return { valid: true, jobs, stats };
}
