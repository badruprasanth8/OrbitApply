/**
 * Document exporter — compiles the active profile through the shared
 * Handlebars template (`server/templates/resume.hbs`) into self-contained
 * A4 HTML, then either:
 *   - renders it in headless Chromium to a real selectable-text PDF, or
 *   - builds a native editable .docx via the `docx` package.
 * The PDF is NEVER a screenshot — text stays selectable everywhere.
 */
import fs from 'node:fs';
import path from 'node:path';
import Handlebars from 'handlebars';

const TEMPLATE_PATH = path.resolve(process.cwd(), 'server/templates/resume.hbs');

let compiledTemplate = null;
function template() {
  if (!compiledTemplate) {
    compiledTemplate = Handlebars.compile(fs.readFileSync(TEMPLATE_PATH, 'utf8'));
  }
  return compiledTemplate;
}

/* ---------- shared view-model: mirrors the React preview's layout logic ---------- */

function fontStack(name, fallback = 'sans') {
  const fb = fallback === 'serif' ? 'Georgia, serif' : fallback === 'mono' ? 'monospace' : "'DM Sans', 'Segoe UI', sans-serif";
  return `'${name}', ${fb}`;
}

function hexAlpha(hex, alphaPct) {
  const a = Math.round((alphaPct / 100) * 255).toString(16).padStart(2, '0');
  return `${hex}${a}`;
}

/** crude luminance contrast — same intent as the React getAutoContrastInk */
function contrastInk(hex) {
  const c = hex.replace('#', '');
  const r = parseInt(c.slice(0, 2), 16) / 255;
  const g = parseInt(c.slice(2, 4), 16) / 255;
  const b = parseInt(c.slice(4, 6), 16) / 255;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.55 ? '#0F172A' : '#FFFFFF';
}

const SERIF_FAMILIES = ['Georgia', 'Source Serif 4', 'Playfair Display'];

export function buildViewModel(profile, design = {}) {
  const d = {
    accentColor: design.accentColor ?? '#0052CC',
    fontFamily: design.fontFamily ?? 'DM Sans',
    headingFontFamily: design.headingFontFamily ?? 'DM Sans',
    baseFontPt: design.baseFontPt ?? 10,
    lineHeight: design.lineHeight ?? 1.4,
    marginXMm: design.marginXMm ?? 12,
    marginYMm: design.marginYMm ?? 12,
    columns: design.columns ?? 'one',
    leftColumnPct: design.leftColumnPct ?? 32,
    sidebarSide: design.sidebarSide ?? 'left',
    colorMode: design.colorMode ?? 'accent',
    nameOffsetPt: design.nameOffsetPt ?? 6,
    headingOffsetPt: design.headingOffsetPt ?? 2,
  };
  const accent = d.accentColor;
  const ink = contrastInk(accent);
  const sidebarBg = d.colorMode === 'soft-tint' ? hexAlpha(accent, 10) : d.colorMode === 'accent' ? '#FFFFFF' : accent;
  const sidebarInk = d.colorMode === 'banner' ? ink : '#0F172A';
  const twoColumn = d.columns === 'two';
  // 'mix' = masthead band across the full width + 2-column body beneath it —
  // the editorial family. Previously these fell through to single-column,
  // which is why Editorial Slate rendered nearly identical to plain text.
  const mixLayout = d.columns === 'mix';

  const contactParts = [profile.email, profile.phone, profile.location, profile.linkedInUrl, profile.githubUrl, profile.portfolioUrl].filter(Boolean);

  return {
    fullName: profile.fullName ?? '',
    headline: profile.headline ?? '',
    summary: profile.summary ?? '',
    education: profile.education ?? '',
    skills: (profile.skills ?? []).filter(Boolean),
    experience: (profile.experience ?? []).map((e) => ({
      role: e.role ?? '',
      company: e.company ?? '',
      duration: e.duration ?? '',
      highlights: (e.highlights ?? []).filter(Boolean),
    })),
    extraSections: (profile.extraSections ?? []).map((sec) => ({
      title: sec.title ?? '',
      key: sec.key ?? '',
      items: (sec.items ?? []).map((it) => ({
        heading: it.heading ?? '',
        subheading: it.subheading ?? '',
        date: it.date ?? '',
        description: it.description ?? '',
      })),
    })),
    contactParts,
    twoColumn,
    mixLayout,
    // editorial masthead band: rich accent fill when banner mode, clean white
    // with a thick top rule otherwise — either way unmistakably distinct
    mastheadBg: d.colorMode === 'banner' ? accent : '#FFFFFF',
    mastheadInk: d.colorMode === 'banner' ? ink : '#0F172A',
    mastheadSubInk: d.colorMode === 'banner' ? (ink === '#FFFFFF' ? 'rgba(255,255,255,0.82)' : 'rgba(15,23,42,0.7)') : '#4B5563',
    // editorial body sidebar is a light tint card, never the heavy banner fill
    mixSidebarBg: hexAlpha(accent, 7),
    sidebarRight: d.sidebarSide === 'right',
    leftPct: d.leftColumnPct,
    sidebarBg,
    sidebarInk,
    accent,
    ink,
    inkSoft: ink === '#FFFFFF' ? 'rgba(255,255,255,0.35)' : 'rgba(15,23,42,0.25)',
    tint: hexAlpha(accent, 10),
    fontStack: fontStack(d.fontFamily, SERIF_FAMILIES.includes(d.fontFamily) ? 'serif' : 'sans'),
    headingStack: fontStack(d.headingFontFamily, SERIF_FAMILIES.includes(d.headingFontFamily) ? 'serif' : 'sans'),
    baseFontPt: d.baseFontPt,
    smallPt: Math.max(8, d.baseFontPt - 0.5),
    lineHeight: d.lineHeight,
    marginXpt: Math.round(d.marginXMm * 2.83),
    marginYpt: Math.round(d.marginYMm * 2.83),
    namePt: d.baseFontPt + d.nameOffsetPt,
    headlinePt: Math.max(8.5, d.baseFontPt + 1.5),
    headPt: d.baseFontPt + d.headingOffsetPt,
    sideNamePt: Math.round((d.baseFontPt + d.nameOffsetPt) * 0.8 * 10) / 10,
  };
}

export function renderResumeHtml(profile, design) {
  return template()(buildViewModel(profile, design));
}

/* ---------- PDF via headless Chromium (selectable text, never a screenshot) ---------- */

export async function exportPdfBuffer(profile, design) {
  const html = renderResumeHtml(profile, design);
  const { chromium } = await import('playwright-core');
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
  } catch {
    // fall back to the system Chrome channel when the playwright-managed
    // chromium build is not downloaded on this machine
    browser = await chromium.launch({ headless: true, channel: 'chrome' });
  }
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    const pdf = await page.pdf({
      format: 'A4',
      printBackground: true,
      margin: { top: 0, right: 0, bottom: 0, left: 0 },
    });
    return pdf;
  } finally {
    await browser.close();
  }
}

/* ---------- editable DOCX via the `docx` package ---------- */

export async function exportDocxBuffer(profile, design = {}) {
  const {
    Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType,
    Table, TableRow, TableCell, WidthType, BorderStyle,
  } = await import('docx');

  const d = {
    accentColor: (design.accentColor ?? '#0052CC').replace('#', ''),
    fontFamily: design.fontFamily ?? 'DM Sans',
    baseFontPt: design.baseFontPt ?? 10,
    columns: design.columns ?? 'one',
  };
  const accent = d.accentColor;
  const font = SERIF_FAMILIES.includes(d.fontFamily) ? 'Georgia' : 'Calibri';
  const size = Math.round(d.baseFontPt * 2); // docx uses half-points

  const namePara = new Paragraph({
    children: [new TextRun({ text: profile.fullName ?? '', bold: true, size: size + 12, font })],
    spacing: { after: 60 },
  });
  const headlinePara = profile.headline
    ? new Paragraph({ children: [new TextRun({ text: profile.headline, size: size + 3, color: '4B5563', font })], spacing: { after: 120 } })
    : null;
  const contactLine = [profile.email, profile.phone, profile.location, profile.linkedInUrl, profile.githubUrl, profile.portfolioUrl].filter(Boolean).join(' · ');
  const contactPara = contactLine
    ? new Paragraph({ children: [new TextRun({ text: contactLine, size: size - 1, color: '6B7280', font })], spacing: { after: 200 } })
    : null;

  const sectionHead = (title) => new Paragraph({
    children: [new TextRun({ text: title.toUpperCase(), bold: true, size: size + 2, color: accent, font })],
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 240, after: 100 },
  });

  const summaryParas = profile.summary
    ? [sectionHead('Summary'), new Paragraph({ children: [new TextRun({ text: profile.summary, size, font })], spacing: { after: 120 } })]
    : [];

  const expParas = [];
  if ((profile.experience ?? []).length > 0) {
    expParas.push(sectionHead('Experience'));
    for (const e of profile.experience) {
      expParas.push(new Paragraph({
        children: [
          new TextRun({ text: `${e.role ?? ''}${e.company ? ` — ${e.company}` : ''}`, bold: true, size, font }),
          new TextRun({ text: `\t${e.duration ?? ''}`, size: size - 1, color: '6B7280', font }),
        ],
        spacing: { before: 120, after: 40 },
      }));
      for (const h of (e.highlights ?? []).filter(Boolean)) {
        expParas.push(new Paragraph({
          children: [new TextRun({ text: h, size, font })],
          bullet: { level: 0 },
          spacing: { after: 30 },
        }));
      }
    }
  }

  const skillParas = [];
  if ((profile.skills ?? []).filter(Boolean).length > 0) {
    skillParas.push(sectionHead('Skills'));
    skillParas.push(new Paragraph({
      children: [new TextRun({ text: profile.skills.filter(Boolean).join(' · '), size, font })],
      spacing: { after: 120 },
    }));
  }

  const eduParas = profile.education
    ? [sectionHead('Education'), new Paragraph({ children: [new TextRun({ text: profile.education, size, font })], spacing: { after: 120 } })]
    : [];

  const extraParas = [];
  for (const sec of profile.extraSections ?? []) {
    extraParas.push(sectionHead(sec.title ?? 'Additional'));
    for (const it of sec.items ?? []) {
      extraParas.push(new Paragraph({
        children: [
          new TextRun({ text: `${it.heading ?? ''}${it.subheading ? ` — ${it.subheading}` : ''}`, bold: true, size, font }),
          ...(it.date ? [new TextRun({ text: `\t${it.date}`, size: size - 1, color: '6B7280', font })] : []),
        ],
        spacing: { before: 100, after: 30 },
      }));
      if (it.description) {
        extraParas.push(new Paragraph({ children: [new TextRun({ text: it.description, size, font })], spacing: { after: 60 } }));
      }
    }
  }

  const headerParas = [namePara, headlinePara, contactPara].filter(Boolean);
  const mainParas = [...summaryParas, ...expParas, ...eduParas, ...extraParas];
  const sidebarParas = [...skillParas];

  // two-column layouts become a native borderless Word table — fully editable
  const useTable = d.columns === 'two' && sidebarParas.length > 0;
  const noBorders = {
    top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  };

  const children = useTable
    ? [
        ...headerParas,
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({
              children: [
                new TableCell({
                  width: { size: 32, type: WidthType.PERCENTAGE },
                  borders: noBorders,
                  children: sidebarParas,
                }),
                new TableCell({
                  width: { size: 68, type: WidthType.PERCENTAGE },
                  borders: noBorders,
                  children: mainParas.length > 0 ? mainParas : [new Paragraph({ children: [] })],
                }),
              ],
            }),
          ],
        }),
      ]
    : [...headerParas, ...skillParas, ...mainParas];

  const doc = new Document({
    creator: 'OrbitApply',
    title: `${profile.fullName ?? 'Resume'} — Resume`,
    sections: [{
      properties: {
        page: {
          size: { width: 11906, height: 16838 }, // A4 in twips
          margin: { top: 680, right: 680, bottom: 680, left: 680 },
        },
      },
      children,
    }],
  });

  return Packer.toBuffer(doc);
}

export function resumeFilename(profile, ext) {
  const base = (profile.fullName ?? 'resume').trim().replace(/[^\w\s-]/g, '').replace(/\s+/g, '_') || 'resume';
  return `${base}_Resume.${ext}`;
}
