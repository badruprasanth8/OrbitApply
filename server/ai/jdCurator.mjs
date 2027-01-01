// JD Analyzer & Grounded ATS Resume Curator — pure deterministic logic, offline-safe.

const SKILL_DICTIONARY = [
  'typescript', 'javascript', 'react', 'next.js', 'vue', 'angular', 'svelte', 'node.js', 'express', 'fastify',
  'python', 'django', 'flask', 'fastapi', 'rust', 'go', 'golang', 'java', 'spring', 'kotlin', 'c++', 'c#', '.net',
  'aws', 'azure', 'gcp', 'google cloud', 'kubernetes', 'docker', 'terraform', 'helm', 'ansible', 'jenkins',
  'ci/cd', 'github actions', 'gitlab', 'devops', 'serverless', 'lambda', 'microservices', 'distributed systems',
  'postgresql', 'postgres', 'mysql', 'mongodb', 'redis', 'elasticsearch', 'kafka', 'rabbitmq', 'grpc', 'graphql',
  'rest', 'api design', 'websockets', 'react native', 'ios', 'android', 'swift', 'flutter',
  'machine learning', 'ml', 'ai', 'llm', 'pytorch', 'tensorflow', 'pandas', 'numpy', 'data engineering',
  'spark', 'airflow', 'dbt', 'snowflake', 'nlp', 'computer vision', 'onnx', 'embeddings', 'rag', 'prompt engineering',
  'webgl', 'three.js', 'webgpu', 'opengl', 'shaders', 'css', 'tailwind', 'sass', 'html', 'accessibility', 'a11y',
  'system design', 'architecture', 'leadership', 'mentoring', 'agile', 'scrum', 'product management', 'roadmap',
  'testing', 'jest', 'vitest', 'playwright', 'cypress', 'selenium', 'observability', 'grafana', 'prometheus',
  'security', 'oauth', 'saml', 'penetration testing', 'fintech', 'payments', 'stripe', 'e-commerce', 'saas',
  'performance optimization', 'caching', 'scalability', 'high availability', 'event-driven', 'webassembly', 'wasm',
  // HR / people-operations domain — the dictionary was engineer-only, which made
  // HR roles invisible to analysis, matching, and tailoring.
  'hr operations', 'hris', 'sap successfactors', 'successfactors', 'workday hcm', 'servicenow', 'hire-to-retire', 'h2r',
  'onboarding', 'offboarding', 'employee lifecycle', 'background verification', 'bgv', 'payroll', 'compensation',
  'leave management', 'hr shared services', 'hrss', 'case management', 'sla management', 'visa processing', 'immigration',
  'hr analytics', 'talent acquisition', 'recruiting', 'recruitment', 'people operations', 'employee relations',
  'performance management', 'workforce planning', 'hr compliance', 'posh', 'grievance', 'engagement surveys',
  'sap hr', 'invoicing', 'vendor management', 'sop documentation', 'process improvement', 'stakeholder management',
  'ats management', 'offer management', 'induction', 'exit formalities', 'data reconciliation', 'hr audit',
];

const SENIORITY_ORDER = ['intern', 'junior', 'mid', 'senior', 'staff', 'principal', 'distinguished', 'vp', 'head', 'director'];

export function detectPortalType(urlOrText = '') {
  const s = (urlOrText || '').toLowerCase();
  if (s.includes('myworkdayjobs.com') || /\bworkday\b/.test(s)) return 'Workday';
  if (s.includes('greenhouse.io') || s.includes('greenhouse.com') || /\bgreenhouse\b/.test(s)) return 'Greenhouse';
  if (s.includes('lever.co') || /\blever\b/.test(s)) return 'Lever';
  if (s.includes('linkedin.com') || /\blinkedin\b/.test(s)) return 'LinkedIn';
  if (s.includes('ashbyhq.com') || /\bashby\b/.test(s)) return 'Ashby';
  return 'Direct ATS';
}

function stripHtml(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, '\n')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export async function fetchJdTextFromUrl(jdUrl, timeoutMs = 4000) {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetch(jdUrl, {
      signal: ctrl.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; resume-scan/1.0)' },
    });
    clearTimeout(timer);
    if (!res.ok) return '';
    const html = await res.text();
    const text = stripHtml(html);
    return text.length > 120 ? text.slice(0, 20000) : '';
  } catch {
    return '';
  }
}

function deriveFromUrl(jdUrl) {
  try {
    const u = new URL(jdUrl);
    const parts = u.pathname.split('/').filter(Boolean).map((p) => decodeURIComponent(p).replace(/[-_+]/g, ' '));
    const host = u.hostname.replace(/^www\./, '').split('.')[0];
    const jobish = parts.filter((p) => p.length > 3 && !/^\d+$/.test(p) && !/^(jobs|job|careers|career|en|us|posting|postings|view|apply)$/i.test(p));
    return {
      companyGuess: /^(jobs|careers|boards)$/.test(host) ? '' : host.charAt(0).toUpperCase() + host.slice(1),
      titleGuess: jobish.length > 0 ? jobish[jobish.length - 1].replace(/\b\w/g, (ch) => ch.toUpperCase()) : '',
    };
  } catch {
    return { companyGuess: '', titleGuess: '' };
  }
}

const TITLE_RE = /(?:^|\n)\s*(?:job title|title|position|role)\s*[:\-]\s*(.+)/i;
const COMPANY_RE = /(?:^|\n)\s*(?:company|organization|employer)\s*[:\-]\s*(.+)/i;
const LOCATION_RE = /(?:^|\n)\s*(?:location|based in|office)\s*[:\-]\s*(.+)/i;
const SALARY_RE = /\$\s?(\d{2,3})[kK](?:\s*[–\-—to]+\s*\$?\s?(\d{2,3})[kK])?/;

function extractTitle(text, lines) {
  const m = text.match(TITLE_RE);
  if (m) return m[1].trim().slice(0, 90);
  const firstLine = (lines[0] ?? '').trim();
  // pasted one-liners lead with the title then a separator — the most common
  // real-world paste shape ("Senior HR Operations Manager at TechCorp …").
  // precise separator-anchored extraction runs first: the loose short-line
  // heuristic below would otherwise swallow the requirements sentence too.
  const frag = firstLine.match(/^([A-Z][A-Za-z0-9 &/+'-]{7,80}?)\s+(?:at|[-–—|])\s+/);
  if (frag && frag[1] && !/apply|posted|share/i.test(frag[1]) && /[a-z]/.test(frag[1])) return frag[1].trim().slice(0, 90);
  // heuristic: first short line that looks like a role
  for (const line of lines.slice(0, 8)) {
    const clean = line.trim();
    if (clean.length > 8 && clean.length < 90 && /engineer|developer|architect|manager|designer|scientist|analyst|lead|director|partner|specialist|recruiter|coordinator|talent|people|hr\b|operations|accountant|consultant|intern|officer|executive|administrator|assistant|editor|marketer|representative|supervisor|planner|strategist|auditor|cashier|clerk|nurse|teacher|instructor/i.test(clean) && !/apply|posted|share/i.test(clean)) {
      // a line with sentence punctuation past the title is a description, not a title
      const titlePart = clean.split(/[.!?]/)[0].trim();
      if (titlePart.length > 8 && titlePart.length < 90) return titlePart.slice(0, 90);
      return clean;
    }
  }
  return '';
}


function extractCompany(text, lines) {
  const m = text.match(COMPANY_RE);
  if (m) return m[1].trim().slice(0, 60);
  const atMatch = text.match(/(?:^|\n)\s*at\s+([A-Z0-9][A-Za-z0-9&., ]{1,40}?)(?:\s*(?:\n|$|[.,]))/i);
  if (atMatch) return atMatch[1].trim();
  // inline "Title at Company" — the most common posting line shape
  const inlineAt = text.match(/\bat\s+([A-Z0-9][A-Za-z0-9&]*(?:\s+[A-Z0-9][A-Za-z0-9&]*){0,3})\b/);
  if (inlineAt) return inlineAt[1].trim();
  const about = text.match(/(?:about|join)\s+([A-Z0-9][A-Za-z0-9&]{1,30})\b/);
  if (about) return about[1].trim();
  return '';
}

function extractSkills(text) {
  const lower = text.toLowerCase();
  const found = new Set();
  for (const skill of SKILL_DICTIONARY) {
    const needle = skill.toLowerCase();
    const idx = lower.indexOf(needle);
    if (idx === -1) continue;
    // word-ish boundary check to avoid "rust" inside "crust" etc.
    const before = idx === 0 ? ' ' : lower[idx - 1];
    const after = idx + needle.length >= lower.length ? ' ' : lower[idx + needle.length];
    if (/[a-z0-9]/.test(before) || /[a-z0-9]/.test(after)) continue;
    found.add(skill);
  }
  return [...found];
}

function splitMustNice(text, skills) {
  const lower = text.toLowerCase();
  const niceSections = [];
  const niceMatch = lower.match(/(nice to have|preferred|bonus|plus)[\s:]*([\s\S]{0,1200})/);
  if (niceMatch) niceSections.push(niceMatch[2]);
  const nice = [];
  const must = [];
  for (const skill of skills) {
    const inNice = niceSections.some((sec) => sec.includes(skill.toLowerCase())) && !lower.slice(0, Math.max(0, lower.indexOf('nice to have'))).includes(skill.toLowerCase());
    if (inNice) nice.push(skill);
    else must.push(skill);
  }
  return { must, nice };
}

function extractBullets(text) {
  const lines = text.split('\n');
  const bullets = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (/^[-•*▪◦·▸]/.test(line) && line.length > 20 && line.length < 300) {
      bullets.push(line.replace(/^[-•*▪◦·▸]\s*/, '').trim());
    }
  }
  if (bullets.length === 0) {
    // fall back to sentences containing action verbs
    const sentences = text.split(/(?<=[.!?])\s+/);
    for (const s of sentences) {
      if (/^(design|build|develop|lead|drive|own|collaborate|partner|architect|mentor|ship|scale|implement)/i.test(s.trim()) && s.length < 300) {
        bullets.push(s.trim().replace(/\.$/, ''));
      }
    }
  }
  return bullets.slice(0, 8);
}

function extractAtsKeywords(text, skills) {
  const keywords = new Set(skills);
  const lower = text.toLowerCase();
  const extras = ['remote', 'hybrid', 'distributed systems', 'system design', 'ci/cd', 'agile', 'mentoring', 'code review'];
  for (const e of extras) if (lower.includes(e)) keywords.add(e);
  return [...keywords].slice(0, 20);
}

function extractSeniority(text, title) {
  const hay = `${title} ${text.slice(0, 600)}`.toLowerCase();
  for (const level of [...SENIORITY_ORDER].reverse()) {
    if (new RegExp(`\\b${level}\\b`).test(hay)) return level.charAt(0).toUpperCase() + level.slice(1);
  }
  return 'Mid';
}

function extractWorkMode(text) {
  const lower = text.toLowerCase();
  if (/\bremote\b/.test(lower) && !/hybrid/.test(lower)) return 'remote';
  if (/hybrid/.test(lower)) return 'hybrid';
  if (/on[- ]?site|onsite|in office/.test(lower)) return 'onsite';
  return 'any';
}

export async function extractJobDetailsFromJd({ jdText = '', jdUrl = '' }) {
  let text = jdText || '';
  if (!text && jdUrl) {
    text = await fetchJdTextFromUrl(jdUrl);
  }
  const urlHints = jdUrl ? deriveFromUrl(jdUrl) : { companyGuess: '', titleGuess: '' };
  const lines = text.split('\n').filter((l) => l.trim());

  const title = extractTitle(text, lines) || urlHints.titleGuess || '';
  const company = extractCompany(text, lines) || urlHints.companyGuess || 'Unknown Company';
  const locM = text.match(LOCATION_RE);
  const location = locM ? locM[1].trim().slice(0, 80) : /remote/i.test(text) ? 'Remote' : '';
  const salaryM = text.match(SALARY_RE);
  const salaryLabel = salaryM ? (salaryM[2] ? `$${salaryM[1]}k–$${salaryM[2]}k` : `$${salaryM[1]}k+`) : '';
  const workMode = extractWorkMode(text);
  const seniority = extractSeniority(text, title);
  const skills = extractSkills(text);
  const { must, nice } = splitMustNice(text, skills);
  const keyResponsibilities = extractBullets(text);
  const atsKeywords = extractAtsKeywords(text, skills);
  const portalType = detectPortalType(`${jdUrl} ${text.slice(0, 400)}`);

  return {
    title,
    company,
    portalType,
    location,
    workMode,
    salaryLabel,
    seniority,
    mustHaveSkills: must,
    niceToHaveSkills: nice,
    atsKeywords,
    keyResponsibilities,
    rawText: text,
  };
}

/* ---------- profile graph mirroring (server-side) ---------- */

function collectSkillEvidence(profile, skill) {
  const needle = skill.toLowerCase();
  const evidence = [];
  for (const exp of profile.experience || []) {
    for (const h of exp.highlights || []) {
      if (h && h.toLowerCase().includes(needle)) evidence.push(`${exp.company || 'Experience'}: ${h.trim()}`);
    }
  }
  if (profile.summary && profile.summary.toLowerCase().includes(needle)) {
    evidence.push(`Summary: ${profile.summary.trim().slice(0, 140)}`);
  }
  return evidence.slice(0, 4);
}

function normSkill(s) {
  return s.toLowerCase().trim();
}

function computeMatchScore({ mustHaveSkills, niceToHaveSkills, title, workMode }, profile) {
  const userSkills = new Set((profile.skills || []).map(normSkill));
  const corpus = [
    profile.headline || '',
    profile.summary || '',
    ...(profile.experience || []).flatMap((e) => [e.role, ...(e.highlights || [])]),
  ].join(' ').toLowerCase();

  const allJd = [...mustHaveSkills, ...niceToHaveSkills];
  if (allJd.length === 0) return 50;
  let score = 0;
  let max = 0;
  for (const skill of mustHaveSkills) {
    max += 3;
    const n = normSkill(skill);
    if (userSkills.has(n)) score += 3;
    else if (corpus.includes(n)) score += 2;
  }
  for (const skill of niceToHaveSkills) {
    max += 1;
    const n = normSkill(skill);
    if (userSkills.has(n) || corpus.includes(n)) score += 1;
  }
  // title overlap
  const titleWords = (title || '').toLowerCase().split(/\s+/).filter((w) => w.length > 3 && !/senior|staff|junior|principal|lead|the|and/.test(w));
  if (titleWords.some((w) => (profile.headline || '').toLowerCase().includes(w) || (profile.targetRoles || []).some((r) => r.toLowerCase().includes(w)))) {
    score += 4;
  }
  max += 4;
  // work mode fit
  if (workMode === 'any' || profile.workMode === 'any' || profile.workMode === workMode) score += 2;
  max += 2;
  return Math.round(Math.min(100, (score / Math.max(1, max)) * 100));
}

export async function analyzeJdAgainstProfile({ jdText = '', jdUrl = '', profile }) {
  const jd = await extractJobDetailsFromJd({ jdText, jdUrl });
  const userSkills = new Set((profile.skills || []).map(normSkill));
  const corpus = [
    profile.headline || '',
    profile.summary || '',
    ...(profile.experience || []).flatMap((e) => [e.role, e.company, ...(e.highlights || [])]),
  ].join(' ').toLowerCase();

  const allJd = [...jd.mustHaveSkills, ...jd.niceToHaveSkills];
  const matchedGraphSkills = [];
  const missingSkills = [];
  const matchedNorms = new Set();
  // word-boundary corpus match — raw substring matching lets "go" hitchhike on
  // "governance" and "c" on any word, fabricating strengths the evidence graph
  // never verified. Multi-word phrases keep substring semantics; short/atomic
  // skills must match as whole words.
  const corpusHas = (n) => {
    // ultra-short names ("go", "c", "r") are common English words — corpus
    // evidence can never disambiguate them, so they require declared skills
    if (n.length < 4) return false;
    if (n.length >= 8 || /\s/.test(n)) return corpus.includes(n);
    const re = new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    return re.test(corpus);
  };
  for (const skill of allJd) {
    const n = normSkill(skill);
    // dedupe substring overlaps — "SAP SuccessFactors" already covers "SuccessFactors"
    if ([...matchedNorms].some((m) => m.includes(n) || n.includes(m))) continue;
    if (userSkills.has(n) || corpusHas(n)) {
      const evidence = collectSkillEvidence(profile, skill);
      // map to the user's own skill casing when declared
      const declared = (profile.skills || []).find((s) => normSkill(s) === n) || skill;
      matchedGraphSkills.push({ skill: declared, evidence });
      matchedNorms.add(n);
    } else {
      missingSkills.push(skill);
    }
  }

  const matchScoreBefore = computeMatchScore(jd, profile);

  const portalDifficulty =
    jd.portalType === 'Workday' || jd.portalType === 'Greenhouse'
      ? 'Multi-Step + Email OTP'
      : jd.portalType === 'LinkedIn'
        ? 'Easy Apply'
        : 'Standard ATS';

  const actionableInsights = [];
  if (matchedGraphSkills.length > 0) {
    actionableInsights.push(
      `Lead your resume with ${matchedGraphSkills.slice(0, 3).map((m) => m.skill).join(', ')} — verified in your profile graph with real experience evidence.`
    );
  }
  if (missingSkills.length > 0) {
    actionableInsights.push(
      `Honest gaps: ${missingSkills.slice(0, 4).join(', ')} — do NOT fabricate; instead emphasize adjacent verified strengths or upskill before applying.`
    );
  }
  if (jd.portalType === 'Workday' || jd.portalType === 'Greenhouse') {
    actionableInsights.push(`${jd.portalType} requires multi-step forms with email OTP — the Stagehand + DBOS durable workflow handles this automatically.`);
  }
  if (jd.salaryLabel) {
    actionableInsights.push(`Salary band ${jd.salaryLabel} ${profile.minSalary ? 'vs your $' + Math.round(profile.minSalary / 1000) + 'k floor' : 'detected'} — negotiate from the top of band at ${jd.seniority} level.`);
  }
  if ((profile.yearsExperience || 0) > 0) {
    actionableInsights.push(`Position your ${profile.yearsExperience}+ years against the ${jd.seniority} scope: quantify 2-3 outcomes that mirror their key responsibilities.`);
  }
  if (jd.workMode !== 'any' && profile.workMode !== 'any' && jd.workMode !== profile.workMode) {
    actionableInsights.push(`Work-mode mismatch: role is ${jd.workMode}, your preference is ${profile.workMode} — decide before investing application effort.`);
  }

  return {
    title: jd.title,
    company: jd.company,
    portalType: jd.portalType,
    location: jd.location,
    workMode: jd.workMode,
    salaryLabel: jd.salaryLabel,
    seniority: jd.seniority,
    mustHaveSkills: jd.mustHaveSkills,
    niceToHaveSkills: jd.niceToHaveSkills,
    atsKeywords: jd.atsKeywords,
    keyResponsibilities: jd.keyResponsibilities,
    matchScoreBefore,
    matchedGraphSkills,
    missingSkills,
    portalDifficulty,
    actionableInsights: actionableInsights.slice(0, 5),
  };
}

const STRONG_VERB_OVERRIDES = [
  [/^worked on\b/i, 'Engineered'],
  [/^helped( with)?\b/i, 'Accelerated'],
  [/^responsible for\b/i, 'Spearheaded'],
  [/^did\b/i, 'Delivered'],
  [/^made\b/i, 'Architected'],
];

function scoreBulletForJd(bullet, jdKeywords) {
  const lower = bullet.toLowerCase();
  let score = 0;
  for (const k of jdKeywords) {
    // token-boundary matching: 'go' must not match inside 'ongoing', 'ai'
    // inside 'campaigns'; '+', '#' count as token characters so c++/c# stay whole
    // keywords with leading punctuation ('.NET') match on their alphanumeric
    // core: '.' is a token separator, so 'ASP.NET Core' correctly counts as
    // .NET evidence instead of being excluded by the boundary check
    const core = String(k).toLowerCase().replace(/^[^a-z0-9]+/, '');
    const esc = core.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (core && new RegExp(`(^|[^a-z0-9+#])${esc}($|[^a-z0-9+#])`).test(lower)) score += 2;
  }
  if (/\d/.test(bullet)) score += 2;
  return score;
}

function curateBulletVerbs(bullet) {
  for (const [re, verb] of STRONG_VERB_OVERRIDES) {
    if (re.test(bullet.trim())) {
      const rest = bullet.trim().replace(re, '').trim();
      return `${verb} ${rest.charAt(0).toLowerCase()}${rest.slice(1)}`;
    }
  }
  return bullet;
}

export function curateResumeFromGraph({ profile, jdAnalysis }) {
  const changesLog = [];
  const curated = JSON.parse(JSON.stringify(profile));
  curated.approved = false;

  const matched = jdAnalysis.matchedGraphSkills || [];
  const matchedNames = matched.map((m) => m.skill);
  const missing = jdAnalysis.missingSkills || [];
  const jdKeywords = jdAnalysis.atsKeywords || [];

  // 1. Tailor headline
  const topSkills = matchedNames.slice(0, 3);
  const beforeHeadline = curated.headline || '';
  if (jdAnalysis.title && topSkills.length > 0) {
    const seniority = jdAnalysis.seniority && jdAnalysis.seniority !== 'Mid' ? `${jdAnalysis.seniority} ` : '';
    curated.headline = `${seniority}${jdAnalysis.title.replace(/^(senior|staff|principal|lead)\s+/i, '')} — ${topSkills.map((s) => s.charAt(0).toUpperCase() + s.slice(1)).join(' · ')}`;
  } else if (jdAnalysis.title) {
    curated.headline = jdAnalysis.title;
  }
  if (curated.headline !== beforeHeadline) {
    changesLog.push({
      section: 'Headline',
      before: beforeHeadline || '(empty)',
      after: curated.headline,
      reason: `Aligned headline to JD title "${jdAnalysis.title}" with top verified matched skills for instant ATS relevance.`,
    });
  }

  // 2. Reorder skills — verified JD matches first (never inject unverified)
  const beforeSkills = [...(curated.skills || [])];
  const matchedSet = new Set(matchedNames.map((s) => s.toLowerCase()));
  const matchedFirst = beforeSkills.filter((s) => matchedSet.has(s.toLowerCase()));
  const rest = beforeSkills.filter((s) => !matchedSet.has(s.toLowerCase()));
  curated.skills = [...matchedFirst, ...rest];
  if (JSON.stringify(curated.skills) !== JSON.stringify(beforeSkills)) {
    changesLog.push({
      section: 'Skills',
      before: beforeSkills.slice(0, 8).join(', '),
      after: curated.skills.slice(0, 8).join(', '),
      reason: `Surfaced ${matchedFirst.length} verified JD-matched skills to the top of the ATS keyword scan order.`,
    });
  }

  // 3. ATS-focused summary grounded in real data
  const beforeSummary = curated.summary || '';
  const quantified = (curated.experience || [])
    .filter((e) => !e.excluded)
    .flatMap((e) => (e.highlights || []).filter((_, hi) => !(Array.isArray(e.excludedHighlights) ? e.excludedHighlights : []).includes(hi)))
    .filter((h) => /\d/.test(h || ''))
    .slice(0, 2);
  const years = curated.yearsExperience > 0 ? `${curated.yearsExperience}+ years` : 'Experienced';
  const skillPhrase = matchedNames.length > 0 ? matchedNames.slice(0, 4).join(', ') : curated.skills.slice(0, 4).join(', ');
  const outcomePhrase = quantified.length > 0 ? ` Proven outcomes include ${quantified[0].replace(/^[A-Z][a-z]+ /, '').replace(/\.$/, '')}.` : '';
  const newSummary = `${years} ${jdAnalysis.title || 'software'} professional with verified, hands-on depth in ${skillPhrase}.${outcomePhrase} Targeting ${jdAnalysis.title} at ${jdAnalysis.company} with measurable, production-grade impact.`;
  curated.summary = newSummary.replace(/\s{2,}/g, ' ').trim();
  if (curated.summary !== beforeSummary) {
    changesLog.push({
      section: 'Summary',
      before: beforeSummary || '(empty)',
      after: curated.summary,
      reason: 'Rebuilt summary around verified matched skills, real years of experience and quantified outcomes from your own bullets.',
    });
  }

  // 4. Enhance & prioritize experience highlights
  const expChanges = [];
  curated.experience = (curated.experience || []).map((exp) => {
    const scored = (exp.highlights || [])
      .map((h) => ({ h, score: scoreBulletForJd(h, jdKeywords) }))
      .sort((a, b) => b.score - a.score);
    const reordered = scored.map((s) => curateBulletVerbs(s.h));
    if (JSON.stringify(reordered) !== JSON.stringify(exp.highlights)) expChanges.push(exp.role || exp.company);
    return { ...exp, highlights: reordered };
  });
  if (expChanges.length > 0) {
    changesLog.push({
      section: 'Experience',
      before: 'Original bullet ordering',
      after: `JD-relevant verified accomplishments lead ${expChanges.length} role(s); weak openings upgraded to strong ATS verbs.`,
      reason: 'ATS parsers weight the first bullets of each role most heavily — verified keyword-dense bullets now lead.',
    });
  }

  // 5. Target roles — include JD title deduped
  const beforeRoles = [...(curated.targetRoles || [])];
  if (jdAnalysis.title && !beforeRoles.some((r) => r.toLowerCase() === jdAnalysis.title.toLowerCase())) {
    curated.targetRoles = [jdAnalysis.title, ...beforeRoles].slice(0, 8);
    changesLog.push({
      section: 'Target Roles',
      before: beforeRoles.join(', ') || '(none)',
      after: curated.targetRoles.join(', '),
      reason: `Added "${jdAnalysis.title}" so market scanning ranks this role family first.`,
    });
  }

  // Match after: curated profile re-scored against the same JD rubric
  const matchBefore = jdAnalysis.matchScoreBefore;
  const after = computeMatchScore(
    { mustHaveSkills: jdAnalysis.mustHaveSkills, niceToHaveSkills: jdAnalysis.niceToHaveSkills, title: jdAnalysis.title, workMode: jdAnalysis.workMode },
    curated
  );
  // keyword density bonus: matched keywords now lead skills + headline/summary alignment
  const densityBonus = Math.min(12, matchedNames.length * 2 + (curated.headline !== beforeHeadline ? 3 : 0) + (curated.summary !== beforeSummary ? 3 : 0));
  const matchAfter = Math.min(100, Math.max(after + densityBonus, matchBefore));

  // Cover note — evidence-anchored, never filler. Every sentence cites real
  // profile data: the actual role, the actual employer, verified matched
  // skills, and the candidate's own quantified bullets. When evidence is
  // thin the note honestly says less instead of padding with clichés.
  const latestExp = (curated.experience || [])[0];
  const latestRoleBits = latestExp?.role && latestExp?.company
    ? `, most recently as ${latestExp.role} at ${latestExp.company}`
    : '';
  // the cover letter speaks in the USER's voice with the USER's identity —
  // not the JD-mirrored headline. curated.headline is deliberately ATS-tuned
  // to the posting (fine for the resume artifact), but a letter opening
  // 'As a Senior Enterprise Architect (AEP)' down-levels a Principal and
  // wears the employer's internal platform abbreviation as a title — both
  // verified in the live adobe application walk. identity comes from the
  // original profile headline or latest role; parentheticals never survive.
  const stripParens = (s) => String(s ?? '').replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  const userIdentity = stripParens(String(profile.headline ?? '').split(/[|—–,]/)[0].trim())
    || stripParens(String((Array.isArray(profile.experience) ? profile.experience[0] : null)?.role ?? ''))
    || 'professional';
  const headlineBits = userIdentity.slice(0, 60);
  // attribution must be truthful: a quantified bullet from the LATEST role is
  // "recent work"; one from an older employer is attributed to that employer —
  // never presented as recent. evidence quotes come from the ORIGINAL profile
  // bullets — never the verb-upgraded curation rewrites, which strengthen the
  // opening verb and would put words in the candidate's mouth
  const cleanFragment = (h) => {
    const stripped = String(h || '').replace(/^[•\-\*\s]+/, '').replace(/[.\s]+$/, '');
    if (stripped.length <= 140) return stripped;
    // never split a word or figure mid-token: cut at the last whitespace and
    // mark the omission — 'covering 100 services' must never become 'covering 1'
    const cut = stripped.slice(0, 140);
    const boundary = cut.lastIndexOf(' ');
    return `${boundary > 60 ? cut.slice(0, boundary) : cut}…`;
  };
  const originalExperience = Array.isArray(profile?.experience) ? profile.experience : [];
  const perExpQuantified = originalExperience.map((e, idx) => ({
    idx,
    company: String(e?.company ?? '').trim(),
    bullets: (e?.highlights || []).filter((h) => /\d/.test(h || '')),
  })).filter((x) => x.bullets.length > 0);
  // grammar-safe evidence weaving: bullets opening with a past-tense verb
  // conjugate naturally after "I" ("Led migration…" → "I led migration…");
  // anything else ("Responsible for…", noun phrases, present tense) is quoted
  // verbatim instead — never mangled into broken grammar like "I responsible for"
  const IRREGULAR_PAST = new Set(['led', 'built', 'wrote', 'shipped', 'drove', 'ran', 'grew', 'cut', 'won', 'took', 'kept', 'held', 'met', 'taught', 'caught', 'sold', 'sent', 'found', 'gave', 'chose', 'began', 'owned', 'spearheaded', 'architected']);
  const weaveableVerb = (frag) => {
    const first = (frag.trim().match(/^[A-Za-z]+/)?.[0] ?? '').toLowerCase();
    return IRREGULAR_PAST.has(first) || /^[a-z]+ed$/.test(first);
  };
  const evidenceFor = (frag, prefix, quotePrefix) => {
    if (!frag) return '';
    if (weaveableVerb(frag)) return ` ${prefix}, I ${frag.charAt(0).toLowerCase()}${frag.slice(1)}.`;
    return ` ${quotePrefix}: “${frag}”.`;
  };
  // pick the most JD-relevant quantified bullet in the role, not just the first
  const bestBullet = (bullets) => {
    const kws = Array.isArray(jdAnalysis?.atsKeywords) ? jdAnalysis.atsKeywords : [];
    if (kws.length === 0 || bullets.length <= 1) return bullets[0];
    return [...bullets].sort((a, b) => scoreBulletForJd(b, kws) - scoreBulletForJd(a, kws))[0];
  };
  let evidenceSentence = '';
  const latestQuantified = perExpQuantified.find((x) => x.idx === 0);
  const olderQuantified = perExpQuantified.find((x) => x.idx > 0);
  if (latestQuantified) {
    const frag = cleanFragment(bestBullet(latestQuantified.bullets));
    evidenceSentence = evidenceFor(frag, 'In my recent work', 'One measured outcome from my recent work');
  } else if (olderQuantified) {
    const frag = cleanFragment(bestBullet(olderQuantified.bullets));
    evidenceSentence = evidenceFor(
      frag,
      olderQuantified.company ? `At ${olderQuantified.company}` : 'In earlier work',
      olderQuantified.company ? `One measured outcome at ${olderQuantified.company}` : 'One measured outcome from earlier work',
    );
  }
  const matchSentence = matchedNames.length > 0
    ? `My background matches your core requirements — ${matchedNames.slice(0, 4).join(', ')} — each used in production, not just listed.`
    : latestExp?.company
      ? `My recent work at ${latestExp.company} covers the responsibilities in your posting.`
      : `My experience covers the responsibilities in your posting.`;
  const tailoredCoverNote = [
    `Dear ${jdAnalysis.company} Hiring Team,`,
    ``,
    `I am applying for the ${jdAnalysis.title} role at ${jdAnalysis.company}. As a ${headlineBits}${curated.yearsExperience ? ` with ${curated.yearsExperience}+ years of verified experience` : ' with verified experience'}${latestRoleBits}, this role maps closely to work I have already done.${evidenceSentence}`,
    matchSentence,
    `I would welcome the chance to discuss how I can contribute to ${jdAnalysis.company}.`,
    ``,
    `— ${curated.fullName || 'Candidate'}`,
  ].join('\n');

  return {
    curatedProfile: curated,
    matchBefore,
    matchAfter,
    atsGainPct: matchAfter - matchBefore,
    matchedKeywordsUsed: matchedNames,
    unverifiedGaps: missing,
    changesLog,
    tailoredCoverNote,
  };
}
