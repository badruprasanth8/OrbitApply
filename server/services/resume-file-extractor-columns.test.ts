// Regression coverage for two-column resume extraction — the defect class that
// surfaced in production: sidebar text interleaved into main-column paragraphs
// and the candidate name (largest type, in the narrow sidebar) was buried under
// section headers, so the parser adopted "SUMMARY" as the full name.
import { describe, expect, it } from 'vitest';
// @ts-expect-error — plain-JS module without type declarations
import { extractTextFromFile } from './resumeFileExtractor.mjs';

// minimal hand-built PDF with a two-column layout: narrow sidebar on the left
// carrying the name in large type + contact details, wide main column carrying
// section headers and paragraph text. positions mirror real template output.
function buildTwoColumnPdf(): Buffer {
  const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const lines: string[] = [];
  // sidebar items: x=40, narrow. name in 20pt at top, contact in 9pt below
  const sidebar: Array<[string, number, number, number]> = [
    ['Aarav Sharma', 40, 750, 20],
    ['CONTACT', 40, 700, 9],
    ['aarav@example.com', 40, 685, 9],
    ['+91 9800000000', 40, 670, 9],
    ['SKILLS', 40, 640, 9],
    ['react', 40, 625, 9],
    ['typescript', 40, 610, 9],
  ];
  // main column: x=220, wide — section headers + body text
  const main: Array<[string, number, number, number]> = [
    ['SUMMARY', 220, 750, 11],
    ['Senior frontend engineer with eight years of experience building design', 220, 730, 10],
    ['systems and accessible component libraries for scale-ups.', 220, 716, 10],
    ['EXPERIENCE', 220, 690, 11],
    ['Staff Engineer — Acme Corp', 220, 672, 10],
    ['Led the component platform team across four product surfaces.', 220, 658, 10],
  ];
  for (const [text, x, y, size] of [...sidebar, ...main]) {
    lines.push(`BT /F1 ${size} Tf 1 0 0 1 ${x} ${y} Tm (${esc(text)}) Tj ET`);
  }
  const stream = lines.join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefPos = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
  return Buffer.from(pdf, 'binary');
}

describe('two-column pdf extraction', () => {
  it('leads with the candidate name, not the section header', async () => {
    const result = await extractTextFromFile({ fileName: 'two-column.pdf', bytes: buildTwoColumnPdf() });
    expect(result.ok).toBe(true);
    const text: string = result.text;
    // the largest-type item — the name — must surface before section headers
    expect(text.indexOf('Aarav Sharma')).toBeGreaterThanOrEqual(0);
    expect(text.indexOf('Aarav Sharma')).toBeLessThan(text.indexOf('SUMMARY'));
  });

  it('keeps main-column paragraphs contiguous — no sidebar interleaving', async () => {
    const result = await extractTextFromFile({ fileName: 'two-column.pdf', bytes: buildTwoColumnPdf() });
    const text: string = result.text;
    // the summary sentence spans multiple rows; sidebar items at nearby y must
    // not shred it. the full phrase must survive contiguously.
    expect(text).toContain('Senior frontend engineer with eight years of experience building design');
    expect(text).toContain('systems and accessible component libraries for scale-ups.');
    expect(text).toContain('Led the component platform team across four product surfaces.');
  });
});
