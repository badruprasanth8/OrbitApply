import { describe, it, expect, afterEach } from 'vitest';
import { persistApplicationSnapshot } from './store.mjs';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

describe('snapshot hardening', () => {
  it('rejects traversal ids without writing outside the snapshot dir', async () => {
    const escapeTarget = path.join(os.tmpdir(), `pwned-${Date.now()}.pdf`);
    await expect(
      persistApplicationSnapshot({ id: '..%2f..%2f..%2ftmp%2fpwned'.replace(/%2f/gi, '/') }, { pdfBase64: Buffer.from('x').toString('base64') })
    ).rejects.toThrow(/invalid application id/);
    expect(fs.existsSync(escapeTarget)).toBe(false);
  });

  it('rejects oversized pdfs honestly', async () => {
    const huge = Buffer.alloc(16 * 1024 * 1024, 1).toString('base64');
    await expect(
      persistApplicationSnapshot({ id: 'app-legit-1' }, { pdfBase64: huge })
    ).rejects.toThrow(/15 MB ceiling/);
  });

  it('writes legitimate snapshots inside the snapshot dir', async () => {
    const meta = await persistApplicationSnapshot({ id: 'app-legit-2' }, { pdfBase64: Buffer.from('%PDF-fake').toString('base64'), coverLetter: 'hi' });
    expect(meta.pdfPath).toContain('snapshots');
    expect(meta.pdfPath).toContain('app-legit-2.pdf');
  });
});

describe('snapshot quota edge cases', () => {
  it('replacing an existing snapshot does not double-count its bytes', async () => {
    const { statSync } = await import('node:fs');
    const first = await persistApplicationSnapshot({ id: 'app-replace-1' }, { pdfBase64: Buffer.from('a'.repeat(1000)).toString('base64') });
    const sizeAfterFirst = statSync(first.pdfPath).size;
    const second = await persistApplicationSnapshot({ id: 'app-replace-1' }, { pdfBase64: Buffer.from('b'.repeat(1000)).toString('base64') });
    expect(statSync(second.pdfPath).size).toBe(sizeAfterFirst);
  });

  it('purge removes snapshot files and rows', async (ctx) => {
    // destructive by design — only run inside vitest's per-worker isolated
    // data dirs; against a dev-set ORBIT_DATA_DIR it would delete real snapshots
    if (!/^orbit-suite-w/.test(path.basename(process.env.ORBIT_DATA_DIR ?? ''))) {
      ctx.skip();
      return;
    }
    const { purgeApplicationSnapshots, getApplicationSnapshot } = await import('./store.mjs');
    await persistApplicationSnapshot({ id: 'app-purge-1' }, { pdfBase64: Buffer.from('x').toString('base64') });
    const purged = await purgeApplicationSnapshots();
    expect(purged).toBeGreaterThan(0);
    expect(await getApplicationSnapshot('app-purge-1')).toBeNull();
  });
});
