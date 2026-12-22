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

export function parseUploadedResumeText(text: string, current: ResumeProfile): ResumeProfile {
  // PDF glyph extraction often inserts spaces around @ and dots in emails � normalize first
  text = text.replace(/([\w.%+-])\s+@/g, '$1@').replace(/@\s+([\w.-])/g, '@$1');
  const out: ResumeProfile = { ...current, rawResumeText: text };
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
  if (!out.fullName && nonEmpty.length > 0) {
    const first = nonEmpty[0];
    if (first.length < 60 && !emailMatch?.[0]?.includes(first)) {
      out.fullName = first.replace(/[^a-zA-Z ,.'-]/g, '').trim() || out.fullName;
    }
  }
  if (!out.headline && nonEmpty.length > 1) {
    const second = nonEmpty[1];
    if (second.length < 90 && !/@/.test(second)) out.headline = second;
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

  // Experience bullets: lines starting with -, *, • or numbered
  const bullets = lines.filter((l) => /^[-*\u2022\u25AA\u25CF\u25E6\u2043]|\d+[.)]\s/.test(l) && l.length > 25);
  if (bullets.length > 0 && out.experience.length === 0) {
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

  // Summary: first long paragraph after contact lines
  if (!out.summary) {
    const para = nonEmpty.find((l) => l.length > 120 && !/^[-*•]/.test(l));
    if (para) out.summary = para.slice(0, 1200);
  }

  return out;
}
