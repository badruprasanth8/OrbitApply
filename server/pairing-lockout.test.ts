import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.ORBIT_DATA_DIR = path.join(os.tmpdir(), `orbit-suite-w${process.env.VITEST_POOL_ID ?? 1}-pairing`);

const { createApp } = await import('./index.mjs');

describe('extension pairing lockout', () => {
  let server: ReturnType<ReturnType<typeof createApp>['listen']>;
  let base: string;

  beforeAll(async () => {
    fs.mkdirSync(process.env.ORBIT_DATA_DIR!, { recursive: true });
    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address();
    base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
  });

  afterAll(async () => {
    await new Promise((r) => server.close(r));
    fs.rmSync(process.env.ORBIT_DATA_DIR!, { recursive: true, force: true });
  });

  it('burns the pairing code after five consecutive failures', async () => {
    const res0 = await fetch(`${base}/api/extension/pairing-code/rotate`, { method: 'POST' });
    const { code } = await res0.json() as { code: string };
    expect(code).toBeTruthy();
    for (let i = 0; i < 5; i++) {
      await fetch(`${base}/api/extension/pair`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'ZZZZZZ', deviceName: 'attacker' }),
      });
    }
    // the correct code is now burned too — the user must rotate
    const res = await fetch(`${base}/api/extension/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, deviceName: 'honest-user' }),
    });
    const body = await res.json() as { error?: string };
    expect(res.status).toBe(403);
    expect(body.error).toMatch(/expired|locked/);
    // a fresh rotation works fine
    const res2 = await fetch(`${base}/api/extension/pairing-code/rotate`, { method: 'POST' });
    const { code: code2 } = await res2.json() as { code: string };
    const res3 = await fetch(`${base}/api/extension/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: code2, deviceName: 'honest-user' }),
    });
    expect(res3.status).toBe(200);
  });

  it('unknown api routes answer with JSON not html', async () => {
    const res = await fetch(`${base}/api/definitely-not-a-route`, { method: 'POST' });
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toMatch(/json/);
    const body = await res.json() as { code?: string };
    expect(body.code).toBe('not-found');
  });
});
