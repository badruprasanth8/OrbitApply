import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createApp } from './index.mjs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { inflateSync } from 'node:zlib';

/**
 * Export honesty contract: the PDF is real selectable-text (never a
 * screenshot) and the .docx is a valid OOXML archive containing the
 * candidate's editable content.
 */

let server: Server;
let base: string;

beforeAll(async () => {
  const app = createApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => server?.close());

const PROFILE = {
  fullName: 'Export Testperson',
  headline: 'QA Operations Specialist',
  email: 'export@test.dev',
  phone: '+91 9000000000',
  location: 'Bengaluru',
  linkedInUrl: '',
  githubUrl: '',
  portfolioUrl: '',
  summary: 'Meticulous operations specialist with deep audit experience.',
  skills: ['operations', 'compliance', 'sap'],
  experience: [
    {
      role: 'Operations Lead',
      company: 'VerifyCorp',
      duration: '01/2022 — Present',
      highlights: ['Own end-to-end compliance workflows', 'Reduced processing errors measurably'],
    },
  ],
  education: 'MBA Operations',
  extraSections: [],
};

describe('POST /api/export/pdf', () => {
  it('returns a valid %PDF- buffer with correct headers', async () => {
    const res = await fetch(`${base}/api/export/pdf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profile: PROFILE, design: { accentColor: '#0052CC', columns: 'one' } }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('application/pdf');
    expect(res.headers.get('Content-Disposition')).toContain('Export_Testperson_Resume.pdf');
    const buf = Buffer.from(await res.arrayBuffer());
    expect(buf.length).toBeGreaterThan(5000);
    expect(buf.subarray(0, 5).toString()).toBe('%PDF-');
  }, 60000);

  it('embeds real text objects — never a flat image screenshot', async () => {
    const res = await fetch(`${base}/api/export/pdf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profile: PROFILE, design: { accentColor: '#0052CC', columns: 'two' } }),
    });
    const buf = Buffer.from(await res.arrayBuffer());
    // selectable text requires font programs + text-showing operators in content streams
    expect(buf.includes('/Font')).toBe(true);
    // chromium compresses content streams — inflate them and look for Tj/TJ operators
    let foundTextOp = false;
    const streamRegex = /stream\r?\n/g;
    let match;
    while ((match = streamRegex.exec(buf.toString('latin1'))) !== null) {
      const start = match.index + match[0].length;
      const end = buf.indexOf('endstream', start);
      if (end === -1) continue;
      try {
        const inflated = inflateSync(buf.subarray(start, end));
        if (inflated.includes('Tj') || inflated.includes('TJ')) {
          foundTextOp = true;
          break;
        }
      } catch { /* uncompressed or non-zlib stream */ }
    }
    expect(foundTextOp).toBe(true);
  }, 60000);

  it('rejects missing profile honestly', async () => {
    const res = await fetch(`${base}/api/export/pdf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
  });
});

describe('POST /api/export/docx', () => {
  it('returns a valid PK/OOXML archive containing editable candidate content', async () => {
    const res = await fetch(`${base}/api/export/docx`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profile: PROFILE, design: { columns: 'two' } }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('wordprocessingml');
    expect(res.headers.get('Content-Disposition')).toContain('Export_Testperson_Resume.docx');
    const buf = Buffer.from(await res.arrayBuffer());
    // OOXML is a ZIP — PK magic
    expect(buf.subarray(0, 2).toString()).toBe('PK');
    // extract document.xml inside the zip without extra deps: find the
    // local-file-header for word/document.xml and inflate its data
    const latin = buf.toString('latin1');
    const idx = latin.indexOf('word/document.xml');
    expect(idx).toBeGreaterThan(-1);
    // simpler robust check: the raw bytes of short strings often survive in
    // the zip when stored deflated — so inflate properly:
    const { promises: fs } = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const tmp = path.join(os.tmpdir(), `export-test-${Date.now()}.docx`);
    await fs.writeFile(tmp, buf);
    const { execSync } = await import('node:child_process');
    // use python zipfile (always present on this machine) for a definitive read
    const out = execSync(
      `python -c "import zipfile; z = zipfile.ZipFile(r'${tmp}'); print(z.read('word/document.xml').decode('utf-8'))"`,
      { encoding: 'utf-8', maxBuffer: 1024 * 1024 },
    );
    expect(out).toContain('Export Testperson');
    expect(out).toContain('VerifyCorp');
    expect(out).toContain('Own end-to-end compliance workflows');
    await fs.unlink(tmp).catch(() => {});
  }, 30000);

  it('keeps mixed-layout skills in a native Word column table', async () => {
    const res = await fetch(`${base}/api/export/docx`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profile: PROFILE, design: { columns: 'mix' } }),
    });
    expect(res.status).toBe(200);
    const buf = Buffer.from(await res.arrayBuffer());
    const { promises: fs } = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const tmp = path.join(os.tmpdir(), `export-mix-test-${Date.now()}.docx`);
    await fs.writeFile(tmp, buf);
    const { execSync } = await import('node:child_process');
    const out = execSync(
      `python -c "import zipfile; z = zipfile.ZipFile(r'${tmp}'); print(z.read('word/document.xml').decode('utf-8'))"`,
      { encoding: 'utf-8', maxBuffer: 1024 * 1024 },
    );
    expect(out).toContain('<w:tbl>');
    expect(out).toContain('SKILLS');
    await fs.unlink(tmp).catch(() => {});
  }, 30000);

  it('rejects missing profile honestly', async () => {
    const res = await fetch(`${base}/api/export/docx`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profile: null }),
    });
    expect(res.status).toBe(400);
  });
});
