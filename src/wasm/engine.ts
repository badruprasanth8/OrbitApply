import type { JobListing, ResumeAnalysis, ResumeProfile } from '../types';
import { locationsOverlap } from '../lib/geoMatch';

interface WasmExports {
  memory: WebAssembly.Memory;
  scoreResumeAts: (a: number, b: number, c: number, d: number, e: number, f: number) => number;
  scoreResumeImpact: (a: number, b: number, c: number) => number;
  scoreResumeStructure: (a: number, b: number, c: number) => number;
  scoreJobMatch: (a: number, b: number, c: number, d: number, e: number, f: number) => number;
  jaccardHashSimilarity: (ptrA: number, lenA: number, ptrB: number, lenB: number) => number;
  getScratchOffset: () => number;
}

let wasmExports: WasmExports | null = null;
let engineMode: 'wasm' | 'js-fallback' = 'js-fallback';

export async function initWasmEngine(bytes?: Uint8Array): Promise<'wasm' | 'js-fallback'> {
  try {
    let buffer: Uint8Array | undefined = bytes;
    if (!buffer) {
      const res = await fetch('/wasm/scanner.wasm');
      if (!res.ok) throw new Error(`fetch failed: ${res.status}`);
      buffer = new Uint8Array(await res.arrayBuffer());
    }
    const copy = buffer.slice().buffer as ArrayBuffer;
    const { instance } = await WebAssembly.instantiate(copy, {});
    const ex = instance.exports as unknown as WasmExports;
    if (
      typeof ex.scoreResumeAts !== 'function' ||
      typeof ex.scoreJobMatch !== 'function' ||
      typeof ex.jaccardHashSimilarity !== 'function' ||
      !ex.memory
    ) {
      throw new Error('missing exports');
    }
    wasmExports = ex;
    engineMode = 'wasm';
  } catch {
    wasmExports = null;
    engineMode = 'js-fallback';
  }
  return engineMode;
}

export function getWasmEngineState(): { loaded: boolean; mode: 'wasm' | 'js-fallback' } {
  return { loaded: wasmExports !== null, mode: engineMode };
}

function clamp(v: number): number {
  return Math.max(0, Math.min(100, Math.round(v)));
}

// ---------- JS fallback implementations (mirror WASM logic) ----------
function jsScoreResumeAts(
  wordCount: number, skillCount: number, metricCount: number,
  actionVerbCount: number, sectionCount: number, summaryLen: number
): number {
  let score = 20;
  if (wordCount >= 250 && wordCount <= 900) score += 20;
  else if (wordCount >= 120 && wordCount < 250) score += 12;
  else if (wordCount > 900 && wordCount <= 1400) score += 10;
  else if (wordCount > 0) score += 4;
  score += Math.min(skillCount * 2, 20);
  score += Math.min(metricCount * 3, 15);
  score += Math.min(actionVerbCount, 10);
  score += Math.min(sectionCount * 2, 10);
  score += summaryLen >= 120 ? 5 : summaryLen > 0 ? 2 : 0;
  return clamp(score);
}

function jsScoreResumeImpact(metricCount: number, actionVerbCount: number, expBullets: number): number {
  return clamp(15 + Math.min(metricCount * 8, 45) + Math.min(actionVerbCount * 2, 25) + Math.min(expBullets * 2, 15));
}

function jsScoreResumeStructure(sectionCount: number, wordCount: number, hasContactMask: number): number {
  let score = 10 + Math.min(sectionCount * 10, 50);
  score += wordCount >= 200 ? 15 : wordCount >= 80 ? 8 : 0;
  if (hasContactMask & 1) score += 10;
  if (hasContactMask & 2) score += 5;
  if (hasContactMask & 4) score += 10;
  return clamp(score);
}

function jsScoreJobMatch(
  matchedSkills: number, totalRequired: number, titleOverlapPct: number,
  remoteFit: number, salaryFitPct: number, expFitPct: number
): number {
  const skillPct = totalRequired > 0 ? (matchedSkills * 100) / totalRequired : 60;
  return clamp((skillPct * 45 + titleOverlapPct * 20 + remoteFit * 10 + salaryFitPct * 10 + expFitPct * 15) / 100);
}

function jsJaccard(a: number[], b: number[]): number {
  const setA = new Set(a);
  const setB = new Set(b);
  let inter = 0;
  for (const x of setA) if (setB.has(x)) inter++;
  const union = new Set([...setA, ...setB]).size;
  return union === 0 ? 0 : Math.floor((inter * 100) / union);
}

// ---------- tokenization & hashing ----------
const STOP_WORDS = new Set([
  'the','a','an','and','or','of','to','in','for','with','on','at','by','is','are','was','were',
  'be','been','as','it','its','this','that','you','your','we','our','they','their','will','would',
  'can','could','have','has','had','not','but','from','into','over','per','etc','vs','within','across',
]);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9+#.\s/-]/g, ' ')
    .split(/[\s/]+/)
    .map((t) => t.replace(/^[-.]+|[-.]+$/g, ''))
    .filter((t) => t.length > 1 && !STOP_WORDS.has(t));
}

function fnv1a(str: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function hashTokens(tokens: string[]): number[] {
  return tokens.map(fnv1a);
}

function writeHashesToMemory(ex: WasmExports, byteOffset: number, hashes: number[]): void {
  const needed = byteOffset + hashes.length * 4 + 64;
  if (ex.memory.buffer.byteLength < needed) {
    const pages = Math.ceil((needed - ex.memory.buffer.byteLength) / 65536);
    ex.memory.grow(pages);
  }
  const buf = new DataView(ex.memory.buffer);
  for (let i = 0; i < hashes.length; i++) {
    buf.setUint32(byteOffset + i * 4, hashes[i], true);
  }
}

const ACTION_VERBS = new Set([
  'led','built','launched','designed','developed','architected','shipped','scaled','drove','improved',
  'reduced','increased','created','managed','delivered','optimized','spearheaded','implemented','owned',
  'mentored','automated','migrated','grew','accelerated','transformed','pioneered','engineered','negotiated',
  'streamlined','orchestrated','founded','achieved','exceeded','generated','saved','boosted','cut','won',
]);

const SECTION_KEYWORDS: Array<{ name: string; patterns: RegExp[] }> = [
  { name: 'summary', patterns: [/summary/i, /objective/i, /profile/i] },
  { name: 'experience', patterns: [/experience/i, /employment/i, /work history/i] },
  { name: 'education', patterns: [/education/i, /degree/i, /university/i, /bachelor/i, /master/i] },
  { name: 'skills', patterns: [/skills/i, /technologies/i, /competencies/i] },
  { name: 'projects', patterns: [/projects/i, /portfolio/i, /certifications?/i, /awards?/i] },
];

function countMetrics(text: string): number {
  const matches = text.match(/(\d+(?:\.\d+)?\s*%|\$\s?\d[\d,.kmb]*|\b\d+(?:\.\d+)?\s?(?:x|k|m|million|billion)\b|\b\d{2,}[\d,.]*\+?\b)/gi);
  return matches ? matches.length : 0;
}

function countActionVerbs(tokens: string[]): number {
  let count = 0;
  const seen = new Set<string>();
  for (const t of tokens) {
    if (ACTION_VERBS.has(t) && !seen.has(t)) {
      seen.add(t);
      count++;
    }
  }
  return count;
}

function buildResumeText(profile: ResumeProfile): string {
  const parts: string[] = [
    profile.fullName,
    profile.headline,
    profile.summary,
    profile.skills.join(' '),
    profile.education,
    profile.rawResumeText ?? '',
  ];
  for (const exp of profile.experience) {
    parts.push(exp.role, exp.company, exp.duration, ...(Array.isArray(exp.highlights) ? exp.highlights : []));
  }
  return parts.filter(Boolean).join('\n');
}

export function analyzeResume(profile: ResumeProfile): ResumeAnalysis {
  const start = performance.now();

  const text = buildResumeText(profile);
  const tokens = tokenize(text);
  const wordCount = tokens.length;
  const metricCount = countMetrics(text);
  const actionVerbCount = countActionVerbs(tokens);
  const skillCount = profile.skills.length;
  const summaryLen = profile.summary.length;

  let sectionsPresent = 0;
  for (const s of SECTION_KEYWORDS) {
    if (s.patterns.some((p) => p.test(text))) sectionsPresent++;
  }
  // Experience entries themselves count as experience section evidence.
  if (profile.experience.length > 0 && !/experience/i.test(text)) sectionsPresent++;

  let contactMask = 0;
  if (profile.email) contactMask |= 1;
  if (profile.phone) contactMask |= 2;
  if (profile.linkedInUrl || profile.portfolioUrl) contactMask |= 4;

  const expBullets = profile.experience.reduce((n, e) => n + (Array.isArray(e.highlights) ? e.highlights.length : 0), 0);

  const ex = wasmExports;
  let atsScore: number, impactScore: number, structureScore: number;
  if (ex) {
    atsScore = ex.scoreResumeAts(wordCount, skillCount, metricCount, actionVerbCount, sectionsPresent, summaryLen);
    impactScore = ex.scoreResumeImpact(metricCount, actionVerbCount, expBullets);
    structureScore = ex.scoreResumeStructure(sectionsPresent, wordCount, contactMask);
  } else {
    atsScore = jsScoreResumeAts(wordCount, skillCount, metricCount, actionVerbCount, sectionsPresent, summaryLen);
    impactScore = jsScoreResumeImpact(metricCount, actionVerbCount, expBullets);
    structureScore = jsScoreResumeStructure(sectionsPresent, wordCount, contactMask);
  }

  const keywordScore = clamp(skillCount * 7 + Math.min(actionVerbCount * 3, 30));
  const overallScore = clamp(atsScore * 0.35 + impactScore * 0.25 + keywordScore * 0.2 + structureScore * 0.2);

  const strengths: string[] = [];
  const improvements: string[] = [];

  if (metricCount >= 4) strengths.push(`Strong quantified impact — ${metricCount} measurable metrics found`);
  else if (metricCount > 0) improvements.push('Add more quantified metrics (%, $, scale numbers) to demonstrate impact');
  else improvements.push('No quantified metrics detected — add measurable outcomes (e.g. "reduced latency 40%")');

  if (skillCount >= 8) strengths.push(`Rich skill coverage — ${skillCount} skills listed`);
  else if (skillCount >= 3) improvements.push('List more relevant skills (8-15 is ideal for ATS keyword matching)');
  else improvements.push('Too few skills listed — ATS systems rely heavily on skill keywords');

  if (actionVerbCount >= 6) strengths.push(`High-impact language — ${actionVerbCount} strong action verbs`);
  else improvements.push('Use more strong action verbs (led, built, scaled, shipped, optimized)');

  if (sectionsPresent >= 4) strengths.push('Well-structured resume with clearly labeled sections');
  else improvements.push('Add clearly labeled sections: Summary, Experience, Skills, Education');

  if (wordCount >= 250 && wordCount <= 900) strengths.push('Ideal resume length for ATS parsing');
  else if (wordCount < 120 && wordCount > 0) improvements.push('Resume content is thin — expand experience bullet points');
  else if (wordCount === 0) improvements.push('No resume content detected — fill in your summary and experience');
  else if (wordCount > 1400) improvements.push('Resume may be too long — consider trimming to 1-2 pages');

  if ((contactMask & 1) === 0) improvements.push('Add a contact email');
  if ((contactMask & 4) === 0) improvements.push('Add a LinkedIn or portfolio URL');

  // Scanning without a target role queries every job source with an empty
  // focus — the result set is noise the match scorer then ranks as if it were
  // signal. Block readiness until at least one role is named.
  const readyToScan = Boolean(
    profile.fullName.trim() &&
    profile.headline.trim() &&
    profile.skills.length >= 3 &&
    (profile.targetRoles ?? []).length >= 1 &&
    (profile.summary.trim() || profile.experience.length > 0)
  );

  const end = performance.now();
  return {
    overallScore,
    atsScore,
    impactScore,
    keywordScore,
    structureScore,
    wordCount,
    metricCount,
    actionVerbCount,
    engine: engineMode,
    computeTimeUs: Math.round((end - start) * 1000),
    strengths,
    improvements,
    readyToScan,
  };
}

type RawJob = Omit<JobListing, 'matchScore' | 'matchedSkills' | 'missingSkills' | 'status'>;

function normSkill(s: string): string {
  return s.toLowerCase().trim();
}

function titleOverlap(profile: ResumeProfile, jobTitle: string): number {
  const roleTokens = new Set(tokenize((profile.targetRoles ?? []).join(' ') + ' ' + profile.headline));
  const jobTokens = new Set(tokenize(jobTitle));
  if (jobTokens.size === 0 || roleTokens.size === 0) return 0;
  let inter = 0;
  for (const t of jobTokens) if (roleTokens.has(t)) inter++;
  return clamp((inter / jobTokens.size) * 100);
}

export function scoreJobsWithWasm(
  profile: ResumeProfile,
  rawJobs: RawJob[]
): { jobs: JobListing[]; computeTimeUs: number; engine: 'wasm' | 'js-fallback' } {
  const start = performance.now();
  const ex = wasmExports;

  const profileSkills = new Set(profile.skills.map(normSkill));
  const resumeTokens = tokenize(
    profile.skills.join(' ') + ' ' + profile.headline + ' ' + profile.summary + ' ' + (profile.targetRoles ?? []).join(' ')
  );
  const resumeHashes = hashTokens(resumeTokens);

  const scratch = ex ? ex.getScratchOffset() : 1024;
  const bufABytes = Math.max(1, resumeHashes.length) * 4;

  if (ex) writeHashesToMemory(ex, scratch, resumeHashes);

  const jobs: JobListing[] = rawJobs.map((raw) => {
    const required = raw.requiredSkills.map(normSkill);
    const matchedSkills = required.filter((s) => profileSkills.has(s));
    const missingSkills = required.filter((s) => !profileSkills.has(s));

    // Description/token jaccard similarity.
    const jobTokens = tokenize(raw.title + ' ' + raw.description + ' ' + raw.requiredSkills.join(' '));
    const jobHashes = hashTokens(jobTokens);

    let descJaccardPct: number;
    if (ex) {
      const ptrB = scratch + bufABytes + 64;
      writeHashesToMemory(ex, ptrB, jobHashes);
      descJaccardPct = ex.jaccardHashSimilarity(scratch, resumeHashes.length, ptrB, jobHashes.length);
    } else {
      descJaccardPct = jsJaccard(resumeHashes, jobHashes);
    }

    const titlePct = titleOverlap(profile, raw.title);

    // workplace fit: work-mode arrangement AND geography together — the weight
    // this feeds was always meant as "can the user actually take this job",
    // and a bengaluru-onsite user cannot take a berlin desk no matter how
    // onsite it is. remote roles satisfy any location preference partially
    // (timezones and eligibility still bite, hence partial not full).
    let remoteFit = 50;
    if (profile.workMode === 'any') remoteFit = 100;
    else if (profile.workMode === 'remote') remoteFit = raw.remote ? 100 : 20;
    else if (profile.workMode === 'onsite') remoteFit = raw.remote ? 40 : 100;
    else remoteFit = 80; // hybrid: most jobs acceptable

    // geography grade uses the SAME implementation as the apply-time fit
    // gate (#230) — before, the scorer's naive substring tokenization and the
    // gate's hardened parsing diverged: a job could sink in the ranking as
    // location-crushed while the gate correctly saw no mismatch. null (no
    // judgment possible — remote, unknown, or unstructured) never penalizes.
    if (profile.workMode !== 'remote' && profile.workMode !== 'any') {
      const overlap = locationsOverlap(profile.preferredLocations ?? [], String(raw.location ?? ''), Boolean(raw.remote));
      if (overlap === false) {
        if (!raw.remote) {
          // onsite/hybrid job in the wrong geography caps hard — this is the
          // signal that was entirely absent before
          remoteFit = Math.min(remoteFit, 25);
        } else {
          remoteFit = Math.min(remoteFit, 70);
        }
      }
    }

    let salaryFitPct = 60;
    if (profile.minSalary > 0 && raw.salaryMin !== undefined) {
      if (raw.salaryMin >= profile.minSalary) salaryFitPct = 100;
      else if (raw.salaryMax !== undefined && raw.salaryMax >= profile.minSalary) salaryFitPct = 70;
      else salaryFitPct = Math.max(0, Math.round((raw.salaryMin / profile.minSalary) * 100) - 20);
    }

    // Experience fit: blend title overlap and description similarity.
    const expFitPct = clamp(titlePct * 0.6 + descJaccardPct * 2.0);

    let matchScore: number;
    if (ex) {
      matchScore = ex.scoreJobMatch(matchedSkills.length, required.length, titlePct, remoteFit, salaryFitPct, expFitPct);
    } else {
      matchScore = jsScoreJobMatch(matchedSkills.length, required.length, titlePct, remoteFit, salaryFitPct, expFitPct);
    }

    return {
      ...raw,
      matchScore,
      matchedSkills,
      missingSkills,
      status: 'new' as const,
    };
  });

  jobs.sort((a, b) => b.matchScore - a.matchScore);

  const end = performance.now();
  return { jobs, computeTimeUs: Math.round((end - start) * 1000), engine: engineMode };
}

export function generateTailoredCoverNote(profile: ResumeProfile, job: JobListing): string {
  const topMatches = job.matchedSkills.slice(0, 4);
  const skillPhrase =
    topMatches.length > 0
      ? `hands-on experience with ${topMatches.slice(0, -1).join(', ')}${topMatches.length > 1 ? ' and ' : ''}${topMatches[topMatches.length - 1]}`
      : `experience across ${profile.skills.slice(0, 3).join(', ')}`;

  // fragment cleanup: bullets that lead with a short section label
  // ("Lifecycle Ownership: Execute …") paste as broken machine assembly —
  // strip the label prefix and cap at the first sentence.
  const rawHighlight = profile.experience[0]?.highlights?.[0];
  const cleanedHighlight = rawHighlight
    ?.replace(/^[\w &/-]{3,40}:\s+/, '')
    .split(/(?<=[.!?])\s/)[0]
    ?.trim();
  const impactClause = cleanedHighlight && cleanedHighlight.length > 30
    ? ` Most recently, ${cleanedHighlight.charAt(0).toLowerCase()}${cleanedHighlight.slice(1).replace(/\.$/, '')}.`
    : '';

  const tenure = profile.yearsExperience > 0
    ? `with ${profile.yearsExperience}+ years of experience`
    : 'with a strong background';

  // fit-aware honesty: the product's own match logic must not contradict the
  // prose it generates — claiming "strong match" for a job the scanner labels
  // low-fit/skip is the product lying to the recruiter in the user's voice.
  const score = typeof job.matchScore === 'number' ? job.matchScore : 0;
  const fitClaim = score >= 60
    ? `Your ${job.title} opening is a strong match for my background: I bring ${skillPhrase}.`
    : score >= 35
      ? `Your ${job.title} opening aligns with parts of my background: I bring ${skillPhrase}.`
      : `Your ${job.title} opening caught my attention — I bring ${skillPhrase}.`;

  // the headline is optional — 'a <empty> with a strong background' is not
  // english. without a headline the tenure clause carries the intro alone.
  const intro = profile.headline?.trim() ? `a ${profile.headline} ${tenure}` : tenure;

  return (
    `Hi ${job.company} team — I'm ${profile.fullName}, ${intro}. ` +
    fitClaim +
    impactClause +
    ` I'm excited about the impact I can make in this role and would love to discuss how I can contribute to ${job.company}.`
  );
}
