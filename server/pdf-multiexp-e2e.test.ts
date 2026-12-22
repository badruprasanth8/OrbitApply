/**
 * P1.1 end-to-end verification — real Shanmathi PDF bytes -> pdfjs-dist extraction
 * -> parseUploadedResumeText must yield both Teva and EXL experience entries.
 * Runs entirely in node via the pdfjs legacy build; no file fixtures committed.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { parseUploadedResumeText } from '../src/lib/resumeParser';
import { EMPTY_PROFILE } from '../src/data/defaults';

const PDF_PATH = 'C:/Users/Badru/Downloads/Shanmathi Murali_HR.pdf';

async function extractText(pdfPath: string): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const data = new Uint8Array(fs.readFileSync(pdfPath));
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
  const lines: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    let lastY: number | null = null;
    let line = '';
    for (const item of content.items as Array<{ str: string; transform: number[] }>) {
      const y = Math.round(item.transform[5]);
      if (lastY !== null && Math.abs(y - lastY) > 2) {
        lines.push(line.trim());
        line = '';
      }
      line += item.str;
      lastY = y;
    }
    if (line.trim()) lines.push(line.trim());
  }
  return lines.join('\n');
}

describe('P1.1 e2e: real PDF -> multi-experience extraction', () => {
  it('extracts both Teva and EXL entries from the real resume bytes', async () => {
    if (!fs.existsSync(PDF_PATH)) {
      console.warn('PDF not present on this machine — skipping');
      return;
    }
    const text = await extractText(PDF_PATH);
    expect(text.length).toBeGreaterThan(500);
    const out = parseUploadedResumeText(text, { ...EMPTY_PROFILE });
    const companies = out.experience.map((e) => (e.company + ' ' + e.role).toLowerCase()).join('|');
    expect(companies).toContain('teva');
    expect(companies).toContain('exl');
    expect(out.experience.length).toBeGreaterThanOrEqual(2);
    // education-section degree durations must not appear as experience
    expect(companies).not.toContain('mba');
    expect(out.email).toBe('aram010522@gmail.com');
  });
});
