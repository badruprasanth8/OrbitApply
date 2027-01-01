import type { ResumeProfile } from '../types';

const KNOWN_SKILLS = [
  'typescript', 'javascript', 'react', 'react native', 'vue', 'angular', 'svelte', 'next.js', 'node.js',
  'express', 'python', 'django', 'flask', 'fastapi', 'java', 'spring', 'kotlin', 'swift', 'go', 'rust',
  'c++', 'c#', '.net', 'php', 'ruby', 'rails', 'sql', 'postgresql', 'mysql', 'mongodb', 'redis',
  'graphql', 'aws', 'azure', 'gcp', 'docker', 'kubernetes', 'terraform', 'ci/cd', 'git', 'linux',
  'machine learning', 'deep learning', 'nlp', 'pytorch', 'tensorflow', 'pandas', 'spark', 'kafka',
  'tailwind', 'css', 'html', 'redux', 'jest', 'cypress', 'playwright', 'webassembly', 'webgl',
  'tailwind', 'css', 'html', 'redux', 'jest', 'cypress', 'playwright', 'webassembly', 'webgl',
  'three.js', 'electron', 'agile', 'scrum', 'devops', 'microservices', 'serverless',
  // HR / people-operations vocabulary
  'talent acquisition', 'recruitment', 'recruiting', 'hrbp', 'hr business partner', 'payroll',
  'employee relations', 'hris', 'sap successfactors', 'successfactors', 'ramco', 'servicenow',
  'onboarding', 'offboarding', 'background verification', 'bgv', 'employee lifecycle',
  'hire-to-retire', 'h2r', 'people operations', 'hr operations', 'hr shared services', 'hrss',
  'visa', 'immigration', 'workforce management', 'hr analytics', 'compliance audits',
  'standard operating procedures', 'sop', 'sla management', 'hr invoicing', 'data governance',
  'master data management', 'exit clearance', 'employee engagement', 'performance management',
  'compensation', 'benefits administration', 'hr compliance', 'chatbot', 'process documentation',
];


/** Date-range anchored multi-role extraction � parses "07/2023 � Present / Bengaluru / HR Specialist II / Teva" blocks. */
// month-name forms ('Jul 2023 – Present', 'June 2019 - Dec 2022') are the most
// common date style in professional resumes worldwide — numeric-only matching
// sent every one of them to the single-blob fallback, collapsing multi-role
// work history into one entry
const MONTHS = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const DATE_RANGE_RE = new RegExp(
  `^(?:(?:\\d{1,2}\\/)?\\d{4}|(?:${MONTHS})\\.?\\s+\\d{4})\\s*[\\u2013\\u2014-]\\s*(?:(?:\\d{1,2}\\/)?\\d{4}|(?:${MONTHS})\\.?\\s+\\d{4}|present|current)\\s*$`,
  'i',
);
const SECTION_RE = /^(education|core competencies|competencies|skills|certifications|projects|summary|references|languages|interests)/i;
const BULLET_RE = /^[-*\u2022\u25AA\u25CF\u25E6\u2043]/;

export function extractExperienceEntries(lines: string[]): Array<{ id: string; role: string; company: string; duration: string; highlights: string[] }> {
  const entries = [];
  let current: { duration: string; header: string[]; highlights: string[]; role?: string } | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (DATE_RANGE_RE.test(line.trim()) && line.trim().length < 40) {
      // the push condition must match the final flush below — mid-loop it
      // dropped entries whose content sat in header lines rather than bullets,
      // so plain-line resumes (no • markers) lost every role but the last
      if (current && (current.role || current.highlights.length || current.header.length)) entries.push(current);
      current = { duration: line.trim(), header: [] as string[], highlights: [] as string[], role: '' };
      continue;
    }
    if (!current) continue;
    if (SECTION_RE.test(line.trim()) && line.trim().length < 40) {
      if (current.role || current.highlights.length) entries.push(current);
      current = null;
      continue;
    }
    if (BULLET_RE.test(line.trim())) {
      current.highlights.push(line.replace(BULLET_RE, "").trim());
      continue;
    }
    // continuation of a wrapped bullet
    if (current.highlights.length > 0 && line.trim().length > 0 && current.header.length >= 2) {
      current.highlights[current.highlights.length - 1] += " " + line.trim();
      continue;
    }
    // header lines (location?, role, company) before first bullet � max 3 short lines
    if (current.highlights.length === 0 && line.trim().length > 0 && line.trim().length < 70) {
      current.header.push(line.trim());
    }
  }
  if (current && (current.role || current.highlights.length || current.header.length)) entries.push(current);

  return entries
    .filter((e) => e.header.length > 0 || e.highlights.length > 0)
    .map((e, idx) => {
      // header shape: [location?,] role, company � heuristic: last line is usually company when 3+, first may be location
      let role = "", company = "";
      const nonLoc = e.header.filter((h) => !/^(bengaluru|bangalore|mumbai|hyderabad|delhi|pune|chennai|india|remote|new york|london|singapore|dubai|berlin|,\s*)+$/i.test(h.replace(/[\s,]+/g, " ")));
      if (nonLoc.length >= 2) { role = nonLoc[0]; company = nonLoc.slice(1).join(" "); }
      else if (nonLoc.length === 1) {
        // the common single-line shape 'Role — Company' / 'Role at Company':
        // without the split the company silently vanished for exactly the
        // templates that put both on one line
        const combined = nonLoc[0];
        const dashSplit = combined.split(/\s+[—–]\s+|\s+-\s+/);
        if (dashSplit.length >= 2) {
          role = dashSplit[0].trim();
          company = dashSplit.slice(1).join(' — ').trim();
        } else {
          const atMatch = combined.match(/^(.+?)\s+\bat\s+(.+)$/i);
          if (atMatch) { role = atMatch[1].trim(); company = atMatch[2].trim(); }
          else role = combined;
        }
      }
      return {
        id: "exp-extracted-" + idx,
        role,
        company,
        duration: e.duration,
        highlights: e.highlights.filter((h) => h.length > 10).slice(0, 14),
      };
    })
    .filter((e) => e.role || e.highlights.length >= 2)
    .filter((e) => !/college|university|school|institute|academy|MBA|B\.Com|B\.Tech|B\.Sc|M\.Sc|PhD/i.test(e.role + " " + e.company) || e.highlights.length >= 2);
}

export function parseUploadedResumeText(text: string, current: ResumeProfile): ResumeProfile {
  // PDF glyph extraction often inserts spaces around @ and dots in emails � normalize first
  text = text.replace(/([\w.%+-])\s+@/g, '$1@').replace(/@\s+([\w.-])/g, '@$1');
  // #378: import is REPLACE semantics for identity. seeding `out` from the
  // current profile meant any field the new text failed to yield silently
  // kept the previous person's value — production-verified Frankenstein
  // profile: old HR person's name/summary/phone fused onto a new architect's
  // experience, and every generated cover note would have carried the wrong
  // identity. an empty field is honest (the user fills it); a wrong-identity
  // field is a lie the product ships on the user's behalf. user SETTINGS
  // (targetRoles, salary, locations, design…) are not identity and survive.
  const out: ResumeProfile = {
    ...current,
    fullName: '', headline: '', email: '', phone: '', summary: '',
    location: '', linkedInUrl: '', education: '', skills: [], experience: [],
    rawResumeText: text,
  };
  const lines = text.split(/\r?\n/).map((l) => l.trim());

  // Email
  const emailMatch = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  if (emailMatch && !out.email) out.email = emailMatch[0];

  // LinkedIn
  const liMatch = text.match(/(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/[\w-]+/i);
  if (liMatch && !out.linkedInUrl) {
    out.linkedInUrl = liMatch[0].startsWith('http') ? liMatch[0] : `https://${liMatch[0]}`;
  }

  // Location � a "City, State[, Country]" line near the top of the resume
  if (!out.location) {
    const headerLines = lines.slice(0, 10);
    const locLine = headerLines.find((l) =>
      /^[A-Z][a-zA-Z.\s]+,\s*[A-Z][a-zA-Z.\s]+(,\s*[A-Z][a-zA-Z.\s]+)?$/.test(l) && l.length < 60 && !/@/.test(l)
    );
    if (locLine) out.location = locLine.trim();
  }

  // Phone
  const phoneMatch = text.match(/(\+?\d[\d\s().-]{7,}\d)/);
  if (phoneMatch && !out.phone) out.phone = phoneMatch[0].trim();

  // Name & headline from first non-empty lines
  const nonEmpty = lines.filter((l) => l.length > 0);
  // a section header is never the candidate's name — templates that lead with
  // one produced exactly that defect in production (fullName literally "SUMMARY")
  const SECTION_HEADERS = /^(summary|objective|profile|experience|employment|education|skills|contact|projects|certifications|references|languages|interests|resume|curriculum\s*vitae|cv)\b/i;
  if (!out.fullName && nonEmpty.length > 0) {
    // scan the first few lines for the first non-header candidate — templates
    // that lead with a section header have the name one or two lines down
    for (const candidate of nonEmpty.slice(0, 5)) {
      // #379: date-range fragments are never a person's name — extraction
      // of a role-block header line put 'Present Bengaluru' in the name field
      // and cover notes opened with it. reject date-ish and present/current lines.
      const DATEISH = /\b(19|20)\d{2}\b|\bpresent\b|\bcurrent\b/i;
      if (candidate.length < 90 && !emailMatch?.[0]?.includes(candidate) && !SECTION_HEADERS.test(candidate) && !/@/.test(candidate) && !/\d{5}/.test(candidate) && !DATEISH.test(candidate)) {
        // name lines frequently fuse the headline after a separator —
        // 'Badru Prasanth  Principal Enterprise Architect — Cloud & AI' is a
        // name AND a headline, and treating the whole line as the name ships
        // the job title into identity fields. split on the first strong
        // separator (em/en-dash, pipe, or 3+ spaces): name before, headline
        // after.
        const fused = candidate.match(/^(.+?)\s*(?:[—–|]|\s{2,})\s*(.+)$/);
        if (fused && !out.headline) {
          out.fullName = fused[1].replace(/[^a-zA-Z ,.'-]/g, '').trim();
          out.headline = fused[2].trim().slice(0, 90);
        } else {
          out.fullName = candidate.replace(/[^a-zA-Z ,.'-]/g, '').trim();
        }
        if (out.fullName) break;
      }
    }
  }
  if (!out.headline && nonEmpty.length > 1) {
    const second = nonEmpty[1];
    if (second.length < 90 && !/@/.test(second) && !SECTION_HEADERS.test(second) && !/\b(19|20)\d{2}\b|\bpresent\b|\bcurrent\b/i.test(second)) out.headline = second;
  }

  // Skills
  const lower = text.toLowerCase();
  const foundSkills = new Set(out.skills.map((s) => s.toLowerCase()));
  for (const skill of KNOWN_SKILLS) {
    const needle = skill.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`(^|[^a-z0-9+#.])${needle}([^a-z0-9+#]|$)`, 'i').test(lower)) {
      foundSkills.add(skill);
    }
  }
  out.skills = [...foundSkills];

  // Summary/objective: the candidate's own words, verbatim — the extraction
  // schema shipped without this field for months, so rich summaries silently
  // dropped to "No summary yet" even when the resume led with one
  if (!out.summary) {
    const sumStart = lines.findIndex((l) => /^(professional\s+)?(summary|objective|profile)\b/i.test(l) && l.length < 40);
    if (sumStart >= 0) {
      const body: string[] = [];
      for (let i = sumStart + 1; i < lines.length; i++) {
        const line = lines[i];
        if (!line && body.length > 0) break;
        if (line && SECTION_RE.test(line) && line.length < 40 && !/^(summary|objective|profile)\b/i.test(line)) break;
        if (line && /^(experience|employment|work\s+history|education|skills|contact)\b/i.test(line) && line.length < 40) break;
        if (line) body.push(line);
        if (body.length >= 8) break; // summaries are short — guard against runaway blobs
      }
      if (body.length > 0) out.summary = body.join(' ').replace(/\s+/g, ' ').trim();
    }
  }

  // Education: the section body up to the next section header, joined. The
  // profile field is free-text — degree, institution, year all belong verbatim;
  // structuring beyond that invents facts the resume didn't state.
  if (!out.education) {
    const eduStart = lines.findIndex((l) => /^education\b/i.test(l) && l.length < 30);
    if (eduStart >= 0) {
      const body: string[] = [];
      for (let i = eduStart + 1; i < lines.length; i++) {
        const line = lines[i];
        if (!line && body.length > 0) break; // blank line after content ends the section
        if (line && SECTION_RE.test(line) && line.length < 40) break; // next section header
        if (line) body.push(line.replace(/^[-*\u2022]\s*/, ''));
        if (body.length >= 6) break; // education sections are short — guard against runaway blobs
      }
      if (body.length > 0) out.education = body.join(' · ');
    }
  }

  // Experience: date-range anchored multi-role extraction, bullet-blob fallback
  if (out.experience.length === 0) {
    const entries = extractExperienceEntries(lines);
    if (entries.length > 0) {
      out.experience = entries;
    } else {
      const bullets = lines.filter((l) => /^[-*\u2022\u25AA\u25CF\u25E6\u2043]|\d+[.)]\s/.test(l) && l.length > 25);
      if (bullets.length > 0) {
        out.experience = [
          {
            id: 'exp-imported',
            role: out.headline || 'Imported Experience',
            company: '',
            duration: '',
            highlights: bullets.slice(0, 12).map((b) => b.replace(/^[-*\u2022\u25AA\u25CF\u25E6\u2043\d.)\s]+/, '').trim()),
          },
        ];
      }
    }
  }

  // Summary: first long paragraph after contact lines
  if (!out.summary) {
    const para = nonEmpty.find((l) => l.length > 120 && !/^[-*•]/.test(l));
    if (para) out.summary = para.slice(0, 1200);
  }

  return out;
}
