/**
 * ATS extraction and scoring lane. Every operation is a read-only,
 * deterministic analysis: nothing here calls a model or edits the resume.
 */
import { capabilityText, capabilityInsight, extractAttachedJd, extractJdKeywords } from './shared.mjs';
import { analyzeJdAgainstProfile } from '../ai/jdCurator.mjs';
import { assessOcrQuality, extractTextFromFile, sniffType, MAX_BYTES } from '../services/resumeFileExtractor.mjs';
import { resolveServerCustomization } from '../services/parametricExporter.mjs';

const MAX_PDF_PAGES_SCANNED = 50;
const MIN_PAGE_CHARS = 20;

/* ---------------- shared lane helpers ---------------- */

const str = (v) => (v == null ? '' : String(v));
const list = (v) => (Array.isArray(v) ? v.filter((x) => x != null) : []);
const clamp = (v, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, Math.round(v)));
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const escapeRx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const finding = (code, severity, message) => ({ code, severity, message });
const SEVERITY_RANK = { fail: 0, warn: 1, info: 2 };

function normalizeProfile(profile) {
  const p = profile ?? {};
  return {
    ...p,
    skills: list(p.skills).map(str).filter((s) => s.trim()),
    experience: list(p.experience).map((e) => ({ ...e, highlights: list(e.highlights).map(str) })),
    extraSections: list(p.extraSections).map((s) => ({ ...s, items: list(s.items) })),
  };
}

function report(capability, headline, findings, data = {}) {
  const sorted = [...findings].sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
  const shown = sorted.slice(0, 4).map((f) => f.message).join(' ');
  const more = sorted.length > 4 ? ` Plus ${plural(sorted.length - 4, 'more finding')} in the details.` : '';
  return capabilityText(capability, `${headline}${shown ? ` ${shown}` : ''}${more}`, {
    data: {
      ...data,
      status: data.status ?? sorted[0]?.severity ?? 'pass',
      findings: sorted,
      deterministic: true,
    },
  });
}

/** The same resolver the preview and PDF export use, so audits describe the real layout. */
function resolveLayout(profile) {
  const c = resolveServerCustomization({ profile });
  return {
    layout: c.layout,
    singleColumn: c.layout === 'single',
    marginXMm: c.marginsMm.left,
    marginYMm: c.marginsMm.top,
    baseFontPt: c.typography.baseFontSizePt,
    lineHeight: c.typography.lineHeight,
    skillDisplay: c.skillDisplay,
    contactDisplay: c.styleTokens?.contactDisplay ?? null,
    sectionOrder: list(c.sectionOrder),
    hiddenSections: list(c.hiddenSections),
    designSaved: Boolean(profile.design && Object.keys(profile.design).length),
  };
}

const LAYOUT_LABEL = {
  single: 'single-column',
  'two-column': 'two-column',
  'sidebar-left': 'left-sidebar',
  'sidebar-right': 'right-sidebar',
};

function populatedSections(profile) {
  const keys = [];
  if (str(profile.summary).trim()) keys.push('summary');
  if (profile.experience.length) keys.push('experience');
  if (profile.skills.length) keys.push('skills');
  if (str(profile.education).trim()) keys.push('education');
  for (const s of profile.extraSections) if (s.key && s.items.length && !keys.includes(s.key)) keys.push(s.key);
  return keys;
}

/* ---------------- scoring: mirrors src/wasm/engine.ts and src/lib/resumeDesign.ts ---------------- */

const STOP_WORDS = new Set((
  'the a an and or of to in for with on at by is are was were be been as it its this that you your we our they their will would ' +
  'can could have has had not but from into over per etc vs within across'
).split(' '));

const ACTION_VERBS = new Set((
  'led built launched designed developed architected shipped scaled drove improved reduced increased created managed delivered ' +
  'optimized spearheaded implemented owned mentored automated migrated grew accelerated transformed pioneered engineered negotiated ' +
  'streamlined orchestrated founded achieved exceeded generated saved boosted cut won'
).split(' '));

const SECTION_EVIDENCE = [
  /summary|objective|profile/i,
  /experience|employment|work history/i,
  /education|degree|university|bachelor|master/i,
  /skills|technologies|competencies/i,
  /projects|portfolio|certifications?|awards?/i,
];

const METRIC_RX = /(\d+(?:\.\d+)?\s*%|\$\s?\d[\d,.kmb]*|\b\d+(?:\.\d+)?\s?(?:x|k|m|million|billion)\b|\b\d{2,}[\d,.]*\+?\b)/gi;

function tokenize(text) {
  return text.toLowerCase().replace(/[^a-z0-9+#.\s/-]/g, ' ').split(/[\s/]+/)
    .map((t) => t.replace(/^[-.]+|[-.]+$/g, ''))
    .filter((t) => t.length > 1 && !STOP_WORDS.has(t));
}

function resumeText(p, { raw = true } = {}) {
  return [
    p.fullName, p.headline, p.summary, p.skills.join(' '), p.education, raw ? p.rawResumeText : '',
    ...p.experience.flatMap((e) => [e.role, e.company, e.duration, ...e.highlights]),
  ].filter(Boolean).join('\n');
}

function scoreAts(p) {
  const text = resumeText(p);
  const tokens = tokenize(text);
  const words = tokens.length;
  const metrics = (text.match(METRIC_RX) ?? []).length;
  const verbs = new Set(tokens.filter((t) => ACTION_VERBS.has(t))).size;
  let sections = SECTION_EVIDENCE.filter((rx) => rx.test(text)).length;
  if (p.experience.length > 0 && !/experience/i.test(text)) sections += 1;
  const summaryLen = str(p.summary).length;

  const wordPts = words >= 250 && words <= 900 ? 20 : words >= 120 && words < 250 ? 12 : words > 900 && words <= 1400 ? 10 : words > 0 ? 4 : 0;
  const components = [
    { key: 'base', label: 'Base', earned: 20, max: 20, measured: null, advice: '' },
    { key: 'length', label: 'Content length', earned: wordPts, max: 20, measured: words, advice: words < 250 ? `Content is thin at ${words} counted words; 250–900 scores best.` : `Content is long at ${words} counted words; 250–900 scores best.` },
    { key: 'skills', label: 'Skills listed', earned: Math.min(p.skills.length * 2, 20), max: 20, measured: p.skills.length, advice: `${plural(p.skills.length, 'skill')} listed; 10 verified skills earn full points.` },
    { key: 'metrics', label: 'Quantified results', earned: Math.min(metrics * 3, 15), max: 15, measured: metrics, advice: `${plural(metrics, 'number')} found; add real measured results where you have them.` },
    { key: 'verbs', label: 'Action verbs', earned: Math.min(verbs, 10), max: 10, measured: verbs, advice: `${plural(verbs, 'distinct action verb')} found; 10 earn full points.` },
    { key: 'sections', label: 'Recognizable sections', earned: Math.min(sections * 2, 10), max: 10, measured: sections, advice: `${sections} of 5 section types detected in the text.` },
    { key: 'summary', label: 'Summary', earned: summaryLen >= 120 ? 5 : summaryLen > 0 ? 2 : 0, max: 5, measured: summaryLen, advice: summaryLen ? 'The summary is under 120 characters.' : 'There is no summary.' },
  ];
  return { raw: clamp(components.reduce((n, c) => n + c.earned, 0)), components };
}

function estimatePageFit(p, layout) {
  const words = (t) => (str(t).trim() ? str(t).trim().split(/\s+/).length : 0);
  const sections = {
    header: 10,
    summary: words(p.summary),
    skills: p.skills.length * 1.6,
    experience: p.experience.reduce((n, e) => n + 7 + e.highlights.reduce((m, h) => m + 2 + words(h) * 0.55, 0), 0),
    education: words(p.education) * 0.8 + 4,
    extras: p.extraSections.reduce((n, s) => n + 5 + s.items.reduce((m, i) => m + 4 + words(i.description) * 0.55, 0), 0),
  };
  const units = Object.values(sections).reduce((a, b) => a + b, 0);
  const linesPerPage = (297 - layout.marginYMm * 2) / Math.max(1, layout.baseFontPt * 0.3528 * layout.lineHeight);
  const capacity = Math.max(1, linesPerPage * (layout.singleColumn ? 6 : 7));
  const fillPct = Math.round((units / capacity) * 100);
  return {
    fillPct,
    pages: Math.max(1, Math.ceil(fillPct / 100)),
    status: fillPct > 100 ? 'overflow' : fillPct < 35 ? 'light' : 'optimal',
    units,
    capacity,
    sections,
  };
}

/* ---------------- section headings ---------------- */

const STANDARD_HEADINGS = {
  summary: ['summary', 'professional summary', 'career summary', 'executive summary', 'profile', 'professional profile', 'objective', 'career objective'],
  experience: ['experience', 'work experience', 'professional experience', 'employment', 'employment history', 'work history', 'relevant experience'],
  skills: ['skills', 'technical skills', 'key skills', 'core skills', 'core competencies', 'skills and tools', 'technologies'],
  education: ['education', 'education and training', 'academic background', 'qualifications'],
  projects: ['projects', 'key projects', 'personal projects'],
  certificates: ['certifications', 'certificates', 'licenses and certifications'],
  languages: ['languages'],
  awards: ['awards', 'honors', 'honors and awards', 'achievements'],
  interests: ['interests', 'hobbies'],
  courses: ['courses', 'coursework', 'training'],
  publications: ['publications'],
  references: ['references'],
  volunteering: ['volunteering', 'volunteer experience'],
};

const CREATIVE_HEADINGS = {
  Summary: ['about me', 'who i am', 'my story', 'hello', 'introduction', 'in a nutshell'],
  Experience: ['my journey', 'career journey', 'where i have been', "where i've been", 'what i have done', "what i've done", 'adventures', 'career highlights'],
  Skills: ['toolbox', 'my toolbox', 'superpowers', 'what i do', 'what i bring', 'tech stack', 'expertise', 'arsenal'],
  Education: ['where i studied', 'learning', 'academia', 'schooling'],
  Projects: ['things i built', "things i've built", 'my work', 'playground', 'portfolio'],
};

const STANDARD_BY_NAME = new Map(Object.entries(STANDARD_HEADINGS).flatMap(([key, names]) => names.map((n) => [n, key])));
const CREATIVE_BY_NAME = new Map(Object.entries(CREATIVE_HEADINGS).flatMap(([label, names]) => names.map((n) => [n, label])));

const normHeading = (s) => str(s).toLowerCase().replace(/’/g, "'").replace(/&/g, ' and ').replace(/[^a-z' ]+/g, ' ').replace(/\s+/g, ' ').trim();

function classifyHeading(title) {
  const n = normHeading(title);
  if (STANDARD_BY_NAME.has(n)) return { standard: true, key: STANDARD_BY_NAME.get(n) };
  if (CREATIVE_BY_NAME.has(n)) return { standard: false, suggestion: CREATIVE_BY_NAME.get(n) };
  return { standard: false, suggestion: null };
}

function rawLines(profile) {
  return str(profile.rawResumeText).split(/\r?\n/);
}

/** Lines in imported text that match a known standard or creative section name. */
function headingsInText(profile) {
  const out = [];
  rawLines(profile).forEach((line, i) => {
    const text = line.trim();
    if (!text || text.length > 45 || /\d|[.,;]$/.test(text)) return;
    const hit = classifyHeading(text);
    if (hit.standard || hit.suggestion) out.push({ line: i + 1, text, ...hit });
  });
  return out;
}

/* ---------------- dates ---------------- */

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH_NAME = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const DATE_POINT = new RegExp(
  `\\b(present|current|ongoing|now|till date|to date)\\b|\\b(${MONTH_NAME})\\b\\.?,?\\s*(\\d{4})\\b|\\b(\\d{1,2})[/.](\\d{4})\\b|\\b(\\d{4})[-/.](0[1-9]|1[0-2])(?!\\d)|\\b((?:19|20)\\d{2})\\b`,
  'gi',
);

function parseDuration(value) {
  const text = str(value).trim();
  if (!text) return { ok: false, code: 'missing-date', reason: 'has no date' };
  if (/\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b/.test(text)) return { ok: false, code: 'ambiguous-date', reason: 'uses a day-level numeric date that parsers read differently by region' };
  if (/^\d{4}\s*[-–—]\s*\d{2}$/.test(text)) return { ok: false, code: 'ambiguous-date', reason: 'uses a two-digit end that can be read as a month or a year' };

  const points = [];
  for (const m of text.matchAll(DATE_POINT)) {
    if (m[1]) points.push({ present: true });
    else if (m[2]) points.push({ y: Number(m[3]), m: MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1, style: 'Mon YYYY' });
    else if (m[4]) points.push({ y: Number(m[5]), m: Number(m[4]), style: 'MM/YYYY' });
    else if (m[6]) points.push({ y: Number(m[6]), m: Number(m[7]), style: 'YYYY-MM' });
    else points.push({ y: Number(m[8]), m: null, style: 'YYYY' });
  }
  if (points.some((p) => p.m != null && (p.m < 1 || p.m > 12))) return { ok: false, code: 'invalid-month', reason: 'has a month outside 1–12' };
  const namedMonths = (text.match(new RegExp(`\\b(?:${MONTH_NAME})\\b`, 'gi')) ?? []).length;
  if (namedMonths > points.filter((p) => p.style === 'Mon YYYY').length) return { ok: false, code: 'month-without-year', reason: 'has a month without a four-digit year' };
  if (points.length === 0 || points[0].present) return { ok: false, code: 'unparseable-date', reason: 'has no readable start date' };
  if (points.length > 2) return { ok: false, code: 'ambiguous-date', reason: 'contains more than two dates' };
  return { ok: true, start: points[0], end: points[1] ?? null };
}

function comparePoints(a, b) {
  if (a.present || b.present) return Number(Boolean(a.present)) - Number(Boolean(b.present));
  if (a.y !== b.y) return a.y - b.y;
  return a.m && b.m ? a.m - b.m : 0;
}

/* ---------------- resume file access ---------------- */

const MIME_EXT = {
  'application/pdf': 'pdf',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

/** A file reaches the lane from the caller's services or as a data URL in the message. */
function resolveResumeFile(ctx) {
  const file = ctx.services?.resumeFile;
  if (file?.bytes) return { fileName: str(file.fileName) || 'resume', bytes: Buffer.from(file.bytes) };
  if (typeof file?.base64 === 'string') return { fileName: str(file.fileName) || 'resume', bytes: Buffer.from(file.base64, 'base64') };
  const m = str(ctx.message).match(/data:([a-z]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)/i);
  if (!m) return null;
  return { fileName: `resume.${MIME_EXT[m[1].toLowerCase()] ?? 'bin'}`, bytes: Buffer.from(m[2], 'base64') };
}

async function scanPdfPages(bytes) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false }).promise;
  try {
    const pages = [];
    let unmapped = 0;
    let total = 0;
    for (let n = 1; n <= Math.min(doc.numPages, MAX_PDF_PAGES_SCANNED); n += 1) {
      const content = await (await doc.getPage(n)).getTextContent();
      const text = content.items.map((i) => i.str ?? '').join('').replace(/\s+/g, '');
      total += text.length;
      unmapped += (text.match(/[\uFFFD\uE000-\uF8FF]/g) ?? []).length;
      pages.push({ page: n, characters: text.length, hasText: text.length >= MIN_PAGE_CHARS });
    }
    return { pageCount: doc.numPages, pages, unmappedPct: total ? Math.round((unmapped / total) * 100) : 0 };
  } finally {
    void doc.destroy();
  }
}

/* ---------------- OCR ---------------- */

function statedOcrConfidence(message) {
  const m = str(message).match(/\bconfidence\b(?:\s+(?:score|level|is|was|of|at|came|back|only|about))*\s*[:=]?\s*(\d{1,3}(?:\.\d+)?)/i);
  if (!m) return null;
  const n = Number(m[1]);
  const pct = m[1].includes('.') && n <= 1 ? n * 100 : n;
  return pct <= 100 ? pct : null;
}

function suspiciousOcrText(text) {
  const hits = [];
  text.split(/\r?\n/).forEach((line, i) => {
    const add = (reason, value) => hits.push({ line: i + 1, text: value.slice(0, 80), reason });
    for (const m of line.matchAll(/\b(?:[A-Za-z]{2,}[015|][a-z]{2,}|[015][a-z]{3,})\b/g)) add('digit inside a word', m[0]);
    if (/\uFFFD/.test(line)) add('unreadable character', line.trim());
    const email = line.match(/\S+\s@\s?\S+|\S+@\s\S+|\S+@[\w-]+,\w+/);
    if (email) add('broken email address', email[0]);
    const compact = line.replace(/\s/g, '');
    if (compact.length >= 6 && (compact.match(/[\p{L}\p{N}]/gu) ?? []).length / compact.length < 0.5) add('mostly symbols', line.trim());
  });
  return hits;
}

/* ---------------- keyword coverage ---------------- */

function containsTerm(text, term) {
  return new RegExp(`(?<![a-z0-9+#])${escapeRx(term.toLowerCase())}(?![a-z0-9+#])`, 'i').test(text);
}

/* ---------------- handlers ---------------- */

export const handlers = {
  async 'ats-score'({ capability, ctx }) {
    const profile = normalizeProfile(ctx.profile);
    const layout = resolveLayout(profile);
    const { raw, components } = scoreAts(profile);
    const fit = estimatePageFit(profile, layout);
    const penalty = fit.status === 'overflow' ? Math.min(14, Math.round((fit.fillPct - 100) / 4)) : fit.status === 'light' ? 2 : 0;
    const score = clamp(raw - penalty, 5, 99);
    const band = score >= 80 ? 'strong' : score >= 60 ? 'fair' : 'needs work';
    const findings = components
      .filter((c) => c.earned < c.max)
      .sort((a, b) => (b.max - b.earned) - (a.max - a.earned))
      .map((c) => finding(`score-${c.key}`, 'warn', c.advice));
    if (penalty) findings.push(finding('score-page-fit', 'warn', `Page fill is about ${fit.fillPct}%, which costs ${plural(penalty, 'point')}.`));
    return report(
      capability,
      `ATS readiness score: ${score}/100 (${band}). This is resume-scan's own rule-based estimate, not a score from any employer's system.`,
      findings,
      { score, band, status: score >= 80 ? 'pass' : score >= 60 ? 'warn' : 'fail', pageFitPenalty: penalty, components: components.map(({ advice: _advice, ...c }) => c) },
    );
  },

  async 'parse-order-audit'({ capability, ctx }) {
    const profile = normalizeProfile(ctx.profile);
    const layout = resolveLayout(profile);
    const populated = populatedSections(profile);
    const sectionOrder = layout.sectionOrder.filter((k) => populated.includes(k) && !layout.hiddenSections.includes(k));
    const findings = [];
    if (!layout.singleColumn) {
      findings.push(finding('multi-column', 'warn', `The ${LAYOUT_LABEL[layout.layout] ?? layout.layout} layout can make some parsers mix text from both columns; a single column reads strictly top to bottom.`));
    }
    if (sectionOrder.includes('education') && sectionOrder.includes('experience') && profile.experience.length > 1 && sectionOrder.indexOf('education') < sectionOrder.indexOf('experience')) {
      findings.push(finding('education-first', 'info', `Education is ordered before ${plural(profile.experience.length, 'experience entry', 'experience entries')}.`));
    }

    const lines = rawLines(profile);
    const hasImportedText = lines.some((l) => l.trim());
    const importedOrder = [...new Set(headingsInText(profile).filter((h) => h.standard).map((h) => h.key))];
    if (hasImportedText) {
      const firstHeading = headingsInText(profile)[0]?.line ?? Infinity;
      const emailLine = lines.findIndex((l) => /[\w.+-]+@[\w-]+\.\w+/.test(l)) + 1;
      if (emailLine > firstHeading) findings.push(finding('contact-after-content', 'warn', `In the imported text, the email first appears on line ${emailLine}, after section content begins.`));
      const merged = lines.map((l, i) => (/\S(?: {4,}|\t+)\S/.test(l) ? i + 1 : 0)).filter(Boolean);
      if (merged.length >= 3) findings.push(finding('merged-columns', 'warn', `${merged.length} imported lines contain wide gaps, a sign that columns were read across instead of down.`));
      const inBoth = importedOrder.filter((k) => sectionOrder.includes(k));
      const expected = sectionOrder.filter((k) => inBoth.includes(k));
      if (inBoth.length > 1 && inBoth.join() !== expected.join()) findings.push(finding('order-differs', 'info', `The imported file reads ${inBoth.join(' → ')}, but the current layout is ordered ${expected.join(' → ')}.`));
    }
    const headline = sectionOrder.length
      ? `Configured section order: contact → ${sectionOrder.join(' → ')}.${findings.length ? '' : ' No reading-order problems found.'}`
      : 'No visible resume sections have content yet, so there is no reading order to check.';
    return report(capability, headline, findings, {
      ...(sectionOrder.length ? {} : { status: 'fail' }),
      layout: layout.layout,
      designSaved: layout.designSaved,
      sectionOrder,
      importedOrder,
      importedTextChecked: hasImportedText,
    });
  },

  async 'keyword-coverage'({ capability, ctx }) {
    const jdText = extractAttachedJd(ctx.message).slice(0, 20000);
    const profile = normalizeProfile(ctx.profile);
    if (!resumeText(profile).trim()) {
      return capabilityText(capability, 'I have the job description, but there is no resume content to compare it with. Add your profile first.', { data: { status: 'profile-required' } });
    }
    const analysis = await analyzeJdAgainstProfile({ jdText, profile });
    const declared = profile.skills.join('\n');
    const corpus = resumeText(profile, { raw: false });
    let matched = analysis.matchedGraphSkills.map((m) => ({ term: m.skill, evidence: m.evidence }));
    let missing = [];
    let method = 'skill-dictionary';
    if (analysis.matchedGraphSkills.length || analysis.missingSkills.length) {
      for (const term of analysis.missingSkills) {
        if (containsTerm(declared, term)) matched.push({ term, evidence: [] });
        else missing.push(term);
      }
    } else {
      method = 'word-frequency';
      const terms = extractJdKeywords(jdText);
      matched = terms.filter((t) => containsTerm(corpus, t)).map((term) => ({ term, evidence: [] }));
      missing = terms.filter((t) => !containsTerm(corpus, t));
    }
    const total = matched.length + missing.length;
    if (!total) {
      return capabilityText(capability, 'The attached job description has no recognizable keywords to compare. Paste the full requirements section.', { data: { status: 'no-keywords' } });
    }
    const must = new Set(analysis.mustHaveSkills.map((s) => s.toLowerCase()));
    missing.sort((a, b) => Number(must.has(b.toLowerCase())) - Number(must.has(a.toLowerCase())));
    const coveragePct = Math.round((matched.length / total) * 100);
    const terms = matched.map((m) => m.term);
    const note = method === 'word-frequency' ? ' No known skill names were found, so this compares frequent words and is a rough guide.' : '';
    return capabilityText(
      capability,
      `Your resume covers ${matched.length} of ${total} job keywords (${coveragePct}%).${missing.length ? ` Not found: ${missing.slice(0, 6).join(', ')}. Add these only if they are true for you.` : ''}${note}`,
      {
        insight: capabilityInsight('skill-gap', `Keyword coverage: ${coveragePct}%`, { emphasized: terms, missing }),
        data: {
          status: coveragePct >= 70 ? 'pass' : coveragePct >= 40 ? 'warn' : 'fail',
          coveragePct,
          total,
          matched,
          missing: missing.map((term) => ({ term, mustHave: must.has(term.toLowerCase()) })),
          method,
          deterministic: true,
        },
      },
    );
  },

  async 'formatting-risk-scan'({ capability, ctx }) {
    const profile = normalizeProfile(ctx.profile);
    const layout = resolveLayout(profile);
    const findings = [];
    if (!layout.singleColumn) findings.push(finding('multi-column', 'warn', `The ${LAYOUT_LABEL[layout.layout] ?? layout.layout} layout is riskier than a single column.`));
    if (profile.showPhoto && profile.photoUrl) findings.push(finding('photo', 'warn', 'A photo is turned on; parsers ignore it and some employers reject it.'));
    if (['bars', 'dots'].includes(layout.skillDisplay)) findings.push(finding('skill-graphics', 'warn', `Skill levels drawn as ${layout.skillDisplay} are not readable as text.`));
    if (layout.contactDisplay === 'icon') findings.push(finding('contact-icons', 'info', 'Contact details use icons as labels; the values themselves remain text.'));
    if (layout.baseFontPt < 9) findings.push(finding('small-font', 'warn', `Body text is ${layout.baseFontPt}pt; 9pt or larger is safer.`));
    if (layout.marginXMm < 10 || layout.marginYMm < 10) findings.push(finding('narrow-margins', 'info', 'A margin is under 10mm and may be clipped.'));

    const fields = [
      ['name', profile.fullName], ['headline', profile.headline], ['summary', profile.summary], ['skills', profile.skills.join('\n')], ['education', profile.education],
      ...profile.experience.map((e, i) => [`experience ${i + 1}`, [e.role, e.company, e.duration, ...e.highlights].filter(Boolean).join('\n')]),
      ...profile.extraSections.map((s) => [str(s.title || s.key || 'extra section'), s.items.map((i) => [i.heading, i.subheading, i.date, i.description].filter(Boolean).join('\n')).join('\n')]),
    ];
    const glyphRules = [
      ['invisible-characters', 'warn', /[\u00AD\u200B-\u200F\u2028-\u202E\u2060\uFEFF]/, 'Invisible characters'],
      ['icon-glyphs', 'warn', /[\uE000-\uF8FF\uFFFD]/, 'Icon-font or unreadable characters'],
      ['emoji', 'warn', /\p{Extended_Pictographic}/u, 'Emoji or pictographs', /[©®™]/g],
      ['ligatures', 'warn', /[\uFB00-\uFB06]/, 'Joined letters (such as ﬁ) that break keyword matching'],
      ['spaced-letters', 'warn', /(?:^|\n)\s*(?:\p{Lu} ){3,}\p{Lu}(?=\s|$)/u, 'Letter-spaced words'],
      ['tabs', 'info', /\t/, 'Tab characters'],
    ];
    for (const [code, severity, rx, label, ignore] of glyphRules) {
      const where = fields.filter(([, value]) => rx.test(ignore ? str(value).replace(ignore, '') : str(value))).map(([name]) => name);
      if (where.length) findings.push(finding(code, severity, `${label} found in ${where.slice(0, 3).join(', ')}${where.length > 3 ? ` and ${where.length - 3} more` : ''}.`));
    }
    const risk = findings.filter((f) => f.severity === 'warn').length;
    const level = risk === 0 ? 'low' : risk <= 2 ? 'medium' : 'high';
    return report(capability, `Formatting risk is ${level}: ${risk ? plural(risk, 'risk') : 'no risks'} found.`, findings, {
      riskLevel: level,
      layout: layout.layout,
      designSaved: layout.designSaved,
      fieldsScanned: fields.length,
    });
  },

  async 'contact-extractability'({ capability, ctx }) {
    const profile = normalizeProfile(ctx.profile);
    const raw = str(profile.rawResumeText);
    const value = (k) => str(profile[k]).trim();
    const digits = value('phone').replace(/\D/g, '');
    const isUrl = (v) => /^(?:https?:\/\/)?(?:[\w-]+\.)+[a-z]{2,}(?:[/?#]\S*)?$/i.test(v);
    const rules = [
      ['fullName', 'Name', true, (v) => v.split(/\s+/).length > 1 && !/\d/.test(v), 'should be a first and last name without digits'],
      ['email', 'Email', true, (v) => /^[\w.+'-]+@(?:[\w-]+\.)+[a-z]{2,}$/i.test(v), 'is not a valid single address'],
      ['phone', 'Phone', true, (v) => digits.length >= 7 && digits.length <= 15 && /^\+?[\d\s().-]+$/.test(v), 'should contain 7–15 digits and no other text'],
      ['location', 'Location', false, (v) => /\p{L}{2,}/u.test(v), 'has no readable city or region'],
      ['linkedInUrl', 'LinkedIn', false, (v) => isUrl(v) && /(?:^|[/.])linkedin\.com\/in\/[^/\s]+/i.test(v), 'is not a linkedin.com/in/ link'],
      ['portfolioUrl', 'Portfolio', false, isUrl, 'is not a plain web address'],
    ];
    const findings = [];
    const fields = rules.map(([key, label, required, valid, problem]) => {
      const v = value(key);
      let status = 'extractable';
      if (!v) {
        status = 'missing';
        if (key !== 'portfolioUrl') findings.push(finding(`${key}-missing`, required ? 'fail' : 'info', `${label} is missing.`));
      } else if (!valid(v)) {
        status = 'malformed';
        findings.push(finding(`${key}-malformed`, required ? 'fail' : 'warn', `${label} ${problem}.`));
      }
      return { key, label, required, status };
    });
    if (raw.trim()) {
      const email = fields.find((f) => f.key === 'email');
      if (email.status === 'extractable' && !raw.toLowerCase().includes(value('email').toLowerCase())) findings.push(finding('email-not-in-import', 'warn', 'The profile email does not appear in the imported resume text.'));
      const phone = fields.find((f) => f.key === 'phone');
      if (phone.status === 'extractable' && !raw.replace(/\D/g, '').includes(digits.slice(-7))) findings.push(finding('phone-not-in-import', 'warn', 'The profile phone number does not appear in the imported resume text.'));
    }
    const ok = fields.filter((f) => f.status === 'extractable').length;
    return report(capability, `${ok} of ${fields.length} contact fields are present and machine-readable.`, findings, {
      extractable: ok,
      fields,
      importedTextChecked: Boolean(raw.trim()),
    });
  },

  async 'date-consistency'({ capability, ctx }) {
    const profile = normalizeProfile(ctx.profile);
    const now = ctx.services?.now ? new Date(ctx.services.now) : new Date();
    const today = { y: now.getFullYear(), m: now.getMonth() + 1 };
    const entries = [
      ...profile.experience.map((e, i) => ({ kind: 'experience', label: [e.role, e.company].filter(Boolean).join(' at ') || `Experience ${i + 1}`, text: str(e.duration).trim() })),
      ...profile.extraSections.flatMap((s) => s.items.filter((i) => str(i.date).trim()).map((i) => ({ kind: str(s.key || 'extra'), label: str(i.heading || s.title || 'Entry'), text: str(i.date).trim() }))),
    ].map((e) => ({ ...e, parsed: parseDuration(e.text) }));
    if (!entries.length) {
      return capabilityText(capability, 'There are no dated entries to check yet. Add experience with a date range first.', { data: { status: 'no-dates', entries: [], findings: [] } });
    }
    const findings = [];
    const styles = new Set();
    for (const { label, parsed } of entries) {
      if (!parsed.ok) {
        findings.push(finding(parsed.code, 'fail', `${label} ${parsed.reason}.`));
        continue;
      }
      const points = [parsed.start, parsed.end].filter((p) => p && !p.present);
      points.forEach((p) => styles.add(p.style));
      if (parsed.end && comparePoints(parsed.start, parsed.end) > 0) findings.push(finding('reversed-range', 'fail', `${label} ends before it begins.`));
      if (points.some((p) => comparePoints(p, today) > 0)) findings.push(finding('future-date', 'warn', `${label} has a date in the future.`));
    }
    if (styles.size > 1) findings.push(finding('mixed-formats', 'warn', `Dates use ${styles.size} formats (${[...styles].join(', ')}); pick one.`));

    const jobs = entries.filter((e) => e.kind === 'experience' && e.parsed.ok && !(e.parsed.end && comparePoints(e.parsed.start, e.parsed.end) > 0));
    const endOf = (j) => j.parsed.end ?? j.parsed.start;
    if (jobs.some((j, i) => i > 0 && (comparePoints(endOf(j), endOf(jobs[i - 1])) || comparePoints(j.parsed.start, jobs[i - 1].parsed.start)) > 0)) {
      findings.push(finding('not-reverse-chronological', 'warn', 'Experience is not listed newest first.'));
    }
    const month = (p) => (p.present ? today.y * 12 + today.m : p.y * 12 + p.m);
    const precise = jobs.filter((j) => j.parsed.end && [j.parsed.start, j.parsed.end].every((p) => p.present || p.m))
      .map((j) => ({ label: j.label, from: month(j.parsed.start), to: month(j.parsed.end) }))
      .sort((a, b) => a.from - b.from);
    // Year-only or unreadable entries could fill a gap, so gaps are reported only when every job has month precision.
    if (precise.length === profile.experience.length) {
      let covered = null;
      for (const job of precise) {
        if (covered && job.from - covered.to > 6) findings.push(finding('employment-gap', 'info', `There are ${job.from - covered.to - 1} months between ${covered.label} and ${job.label}.`));
        if (!covered || job.to > covered.to) covered = job;
      }
    }
    const readable = entries.filter((e) => e.parsed.ok).length;
    return report(capability, `${readable} of ${plural(entries.length, 'dated entry', 'dated entries')} can be read reliably.${findings.length ? '' : ' Formats and order are consistent.'}`, findings, {
      readable,
      total: entries.length,
      formats: [...styles],
      entries: entries.map(({ parsed, ...e }) => ({ ...e, readable: parsed.ok })),
    });
  },

  async 'section-heading-audit'({ capability, ctx }) {
    const profile = normalizeProfile(ctx.profile);
    const layout = resolveLayout(profile);
    const populated = populatedSections(profile);
    const findings = [];
    const core = ['summary', 'experience', 'skills', 'education'];
    const label = (k) => k[0].toUpperCase() + k.slice(1);
    for (const key of core.filter((k) => !populated.includes(k))) {
      findings.push(finding(`${key}-empty`, key === 'summary' ? 'info' : 'fail', `${label(key)} has no content, so its heading will not appear.`));
    }
    for (const key of populated.filter((k) => layout.hiddenSections.includes(k) || !layout.sectionOrder.includes(k))) {
      findings.push(finding(`${key}-hidden`, core.includes(key) ? 'fail' : 'warn', `${label(key)} has content but is hidden in the current layout.`));
    }
    const headings = [
      ...core.filter((k) => populated.includes(k)).map((key) => ({ source: 'profile', text: label(key), standard: true, suggestion: null })),
      ...profile.extraSections.filter((s) => s.items.length).map((s) => {
        const text = str(s.title || s.key);
        const c = classifyHeading(text);
        return { source: 'profile', text, standard: c.standard, suggestion: c.suggestion ?? null };
      }),
      ...headingsInText(profile).map((h) => ({ source: 'imported', text: h.text, line: h.line, standard: h.standard, suggestion: h.suggestion ?? null })),
    ];
    const odd = headings.filter((h) => !h.standard);
    for (const h of odd) {
      findings.push(finding('nonstandard-heading', 'warn', `“${h.text}”${h.source === 'imported' ? ' in the imported text' : ''} is not a standard heading${h.suggestion ? `; use “${h.suggestion}”` : ''}.`));
    }
    return report(capability, `${headings.length - odd.length} of ${plural(headings.length, 'section heading')} use standard names.`, findings, { headings });
  },

  async 'page-fit-analysis'({ capability, ctx }) {
    const profile = normalizeProfile(ctx.profile);
    const layout = resolveLayout(profile);
    const fit = estimatePageFit(profile, layout);
    const m = str(ctx.message).split('[Attached Job Description]')[0].match(/\b(one|two|three|[1-3])[\s-]+pages?\b/i);
    const targetPages = m ? ({ one: 1, two: 2, three: 3 }[m[1].toLowerCase()] ?? Number(m[1])) : 1;
    const excess = fit.units - fit.capacity * targetPages;
    const largest = Object.entries(fit.sections).sort((a, b) => b[1] - a[1])[0];
    const findings = [];
    if (excess > 0) {
      const cutPct = Math.ceil((excess / fit.units) * 100);
      findings.push(finding('over-target', 'warn', `That is over your ${targetPages}-page target; reduce content by about ${cutPct}% or use tighter spacing. The largest part is ${largest[0]} (${Math.round((largest[1] / fit.units) * 100)}%).`));
    } else if (fit.status === 'light') {
      findings.push(finding('sparse', 'info', 'The page is sparse; add verified detail if you have it.'));
    } else {
      findings.push(finding('within-target', 'info', `That is within your ${targetPages}-page target.`));
    }
    return report(capability, `Estimated length: ${plural(fit.pages, 'A4 page')} at ${fit.fillPct}% of one page. Check the preview for the exact count.`, findings, {
      fillPct: fit.fillPct,
      estimatedPages: fit.pages,
      targetPages,
      fitsTarget: excess <= 0,
      fitStatus: fit.status,
      estimate: true,
      designSaved: layout.designSaved,
      sectionShare: Object.fromEntries(Object.entries(fit.sections).map(([k, v]) => [k, Math.round((v / fit.units) * 100)])),
    });
  },

  async 'ocr-confidence-review'({ capability, ctx }) {
    const profile = normalizeProfile(ctx.profile);
    const file = resolveResumeFile(ctx);
    const extraction = ctx.services?.extraction ?? (file ? await extractTextFromFile(file) : null);
    if (extraction && extraction.ocrConfidence == null) {
      const why = extraction.ok
        ? `This file was read as ${str(extraction.type || extraction.engine || 'text')} without OCR, so there is no OCR confidence to review.`
        : `OCR could not be reviewed: ${str(extraction.error) || 'the file could not be read'}.`;
      return capabilityText(capability, why, { data: { status: extraction.ok ? 'ocr-not-used' : 'unreadable', code: extraction.code ?? null } });
    }
    const measured = extraction ? Number(extraction.ocrConfidence) : null;
    const confidence = measured ?? statedOcrConfidence(ctx.message);
    const text = str(extraction?.text ?? (extraction ? '' : profile.rawResumeText));
    const suspicious = suspiciousOcrText(text);
    if (confidence == null && !text.trim()) {
      return capabilityText(capability, 'I need an OCR result to review. Attach the scanned image, or tell me the OCR confidence from your upload.', { data: { status: 'input-required' } });
    }
    const findings = suspicious.slice(0, 20).map((s) => finding('suspicious-text', 'warn', `Line ${s.line}: “${s.text}” (${s.reason}).`));
    const data = { confidence, confidenceSource: measured != null ? 'ocr-engine' : confidence != null ? 'user-reported' : null, suspicious, textChecked: Boolean(text.trim()) };
    if (confidence == null) {
      return report(capability, `No OCR confidence was saved with your imported text, so I can only check the text itself: ${plural(suspicious.length, 'suspicious spot')} found.`, findings, { ...data, decision: 'unknown' });
    }
    if (extraction?.ok === false && extraction.code === 'ocr-empty') {
      return report(capability, 'OCR read too little text to use. Upload a sharper scan.', findings, { ...data, decision: 'rescan', status: 'fail' });
    }
    // Only the confidence band is needed here; the filler satisfies the service's minimum-length check.
    const quality = assessOcrQuality('x'.repeat(MIN_PAGE_CHARS), confidence);
    const decision = !quality.ok ? 'rescan' : quality.warnings.length || suspicious.length ? 'review' : 'accept';
    const advice = {
      rescan: 'This is too low to trust. Upload a sharper scan.',
      review: 'Check names, dates, numbers and contact details by hand before using it.',
      accept: 'This is in the reliable range, but still check names and numbers.',
    }[decision];
    return report(capability, `OCR confidence is ${Math.round(confidence)}%${measured == null ? ' (as you reported it)' : ''}. ${advice}`, findings, {
      ...data,
      decision,
      status: { rescan: 'fail', review: 'warn', accept: 'pass' }[decision],
    });
  },

  async 'pdf-text-layer-check'({ capability, ctx }) {
    const file = resolveResumeFile(ctx);
    if (!file) {
      return capabilityText(capability, 'I need the PDF itself to check its text layer. Attach the file and ask again; saved profile text cannot prove what the PDF contains.', { data: { status: 'file-required' } });
    }
    const type = sniffType(file.fileName, file.bytes).type;
    if (type !== 'pdf') {
      return capabilityText(capability, `This file is not a PDF (detected: ${type}), so there is no PDF text layer to check.`, { data: { status: 'not-a-pdf', type } });
    }
    // the size ceiling applies to the check itself — a file too big to
    // extract must report the size error, not a layer diagnosis produced by
    // parsing what extraction would reject.
    if (file.bytes && file.bytes.length > MAX_BYTES) {
      return capabilityText(capability, `The PDF is too large to check (${(file.bytes.length / 1048576).toFixed(1)} MB) — the ceiling is ${MAX_BYTES / 1048576} MB.`, { data: { status: 'unreadable', code: 'oversized' } });
    }
    // the per-page scan is the layer truth and must run FIRST: extraction now
    // auto-OCRs scanned pages, so its outcome says nothing about the layer —
    // a blank scanned page fails OCR entirely and would wrongly read as
    // 'unreadable' when the honest diagnosis is 'no-text-layer'.
    let scan;
    try {
      scan = await scanPdfPages(file.bytes);
    } catch {
      scan = null;
    }
    if (!scan || !scan.pages.length) {
      const extraction = await extractTextFromFile(file);
      return capabilityText(capability, `The PDF could not be checked: ${extraction.error ?? 'no pages could be read'}.`, { data: { status: 'unreadable', code: extraction.code ?? null } });
    }
    const empty = scan.pages.filter((p) => !p.hasText).map((p) => p.page);
    const findings = [];
    let status = 'text-layer';
    // layer status is derived from the per-page scan, NOT from extraction —
    // extraction now auto-OCRs scanned pages, so it never reports needsOcr
    // anymore and cannot diagnose the layer. the scan is the layer truth.
    // no-text-layer means the document genuinely carries no extractable
    // text — character-level truth matching extraction's own threshold, not
    // the per-page readability flag (a short real text layer is still a text
    // layer). and it can only be claimed when every page was scanned: text
    // beyond the scan cap is text we never saw.
    const totalCharacters = scan.pages.reduce((n, p) => n + (p.characters ?? 0), 0);
    const scannedAll = scan.pageCount <= scan.pages.length;
    const allEmpty = totalCharacters < 20 && scannedAll;
    if (allEmpty) {
      status = 'no-text-layer';
      findings.push(finding('no-text-layer', 'fail', 'No text layer on any page — extraction will OCR the scan automatically, but a text PDF exported from your editor parses more accurately.'));
    } else {
      if (empty.length) {
        status = 'partial';
        findings.push(finding('pages-without-text', 'fail', `Little or no text was found on page${empty.length === 1 ? '' : 's'} ${empty.slice(0, 10).join(', ')}.`));
      }
      if (scan.unmappedPct >= 5) {
        status = 'garbled';
        findings.push(finding('unmapped-characters', 'fail', `${scan.unmappedPct}% of characters have no readable mapping; re-export with standard fonts.`));
      }
    }
    const extraction = await extractTextFromFile(file);
    if (extraction.injectionMarkers?.length) findings.push(finding('embedded-instructions', 'warn', `${plural(extraction.injectionMarkers.length, 'line')} in the PDF look like instructions to an AI and should be removed.`));
    if (scan.pageCount > scan.pages.length) findings.push(finding('pages-not-scanned', 'info', `Only the first ${scan.pages.length} of ${scan.pageCount} pages were checked.`));
    const headline = {
      'text-layer': `The PDF has a selectable text layer on ${scan.pages.length === 1 ? 'its only page' : `all ${scan.pages.length} checked pages`}.`,
      partial: `The PDF has a text layer on ${scan.pages.length - empty.length} of ${scan.pages.length} checked pages.`,
      garbled: 'The PDF has a text layer, but parts of it will not read correctly.',
      'no-text-layer': 'The PDF has no usable text layer; it is probably a scan, and an ATS may read it as blank.',
    }[status];
    return report(capability, headline, findings, { status, ...scan });
  },
};
