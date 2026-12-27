import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createApp } from './index.mjs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// The 1-click plugin downloader must serve a real, valid ZIP archive
// containing the extension runtime — users load this into Chrome directly.

describe('GET /api/extension/download', () => {
  let server: Server;
  let base: string;

  beforeAll(async () => {
    const app = await createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 20000);

  afterAll(async () => {
    await new Promise((r) => server.close(r));
  });

  it('returns HTTP 200 with zip content headers', async () => {
    const res = await fetch(`${base}/api/extension/download`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/zip');
    expect(res.headers.get('content-disposition')).toContain('resume-scan-browser-extension.zip');
  });

  it('serves a valid ZIP archive containing manifest.json and content.js', async () => {
    const res = await fetch(`${base}/api/extension/download`);
    const buf = Buffer.from(await res.arrayBuffer());
    expect(buf.length).toBeGreaterThan(1000);
    // PK local file header signature at the start
    expect(buf[0]).toBe(0x50); // P
    expect(buf[1]).toBe(0x4b); // K
    expect(buf[2]).toBe(0x03);
    expect(buf[3]).toBe(0x04);
    // End-of-central-directory record must exist (PK\x05\x06)
    let eocd = -1;
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 4096); i--) {
      if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x05 && buf[i + 3] === 0x06) {
        eocd = i;
        break;
      }
    }
    expect(eocd).toBeGreaterThan(-1);
    // Entry filenames appear as plaintext inside zip headers
    const asText = buf.toString('latin1');
    expect(asText).toContain('manifest.json');
    expect(asText).toContain('content.js');
    expect(asText).toContain('background.js');
    expect(asText).toContain('popup.html');
    // Dev artifacts must never ship in the user-facing bundle
    expect(asText).not.toContain('README.md');
  });
});
