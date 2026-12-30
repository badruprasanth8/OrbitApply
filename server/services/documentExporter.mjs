/**
 * Document exporter — native editable .docx generation plus shared filename
 * logic. The PDF/HTML rendering pipeline lives in services/parametricExporter.mjs
 * (the single parametric inline-styled engine shared with the live preview) —
 * no duplicate template compilation exists here.
 */

const SERIF_FAMILIES = ['Georgia', 'Source Serif 4', 'Playfair Display'];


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
  const visibleExp = (profile.experience ?? []).filter((e) => !e.excluded);
  if (visibleExp.length > 0) {
    expParas.push(sectionHead('Experience'));
    for (const e of visibleExp) {
      expParas.push(new Paragraph({
        children: [
          new TextRun({ text: `${e.role ?? ''}${e.company ? ` — ${e.company}` : ''}`, bold: true, size, font }),
          new TextRun({ text: `\t${e.duration ?? ''}`, size: size - 1, color: '6B7280', font }),
        ],
        spacing: { before: 120, after: 40 },
      }));
      const excl = Array.isArray(e.excludedHighlights) ? e.excludedHighlights : [];
      for (const h of (e.highlights ?? []).filter((x, hi) => x && !excl.includes(hi))) {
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

  // two/mixed-column layouts become a native borderless Word table — fully editable
  const useTable = (d.columns === 'two' || d.columns === 'mix') && sidebarParas.length > 0;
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
    creator: 'resume-scan',
    title: `${profile.fullName ?? 'Resume'} — Resume`,
    sections: [{
      properties: {
        page: {
          size: design?.pageFormat === 'Letter' ? { width: 12240, height: 15840 } : { width: 11906, height: 16838 }, // twips per page format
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
