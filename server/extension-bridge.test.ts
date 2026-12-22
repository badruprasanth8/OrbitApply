import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createApp } from './index.mjs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

let server: Server;
let base: string;

beforeAll(async () => {
  const app = createApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  const { port } = server.address() as AddressInfo;
  base = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
});

describe('extension bridge — pairing trust model', () => {
  it('issues a single-use pairing code and exchanges it for a device token', async () => {
    const codeRes = await (await fetch(`${base}/api/extension/pairing-code`)).json();
    expect(codeRes.ok).toBe(true);
    expect(codeRes.code).toMatch(/^[A-Z2-9]{6}$/);

    const pair = await (
      await fetch(`${base}/api/extension/pair`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: codeRes.code, deviceName: 'vitest-device' }),
      })
    ).json();
    expect(pair.ok).toBe(true);
    expect(pair.token).toMatch(/^orbxt_[a-f0-9]{48}$/);
  });

  it('rejects a wrong pairing code', async () => {
    const pair = await (
      await fetch(`${base}/api/extension/pair`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'ZZZZZZ', deviceName: 'vitest-device' }),
      })
    ).json();
    expect(pair.ok).toBe(false);
    expect(pair.error).toBeTruthy();
  });

  it('rejects unauthenticated profile access with 401', async () => {
    const res = await fetch(`${base}/api/extension/profile`, {
      headers: { Authorization: 'Bearer orbxt_deadbeef' },
    });
    expect(res.status).toBe(401);
    const noHeader = await fetch(`${base}/api/extension/profile`);
    expect(noHeader.status).toBe(401);
  });

  it('serves the sanitized profile payload to a paired device', async () => {
    const codeRes = await (await fetch(`${base}/api/extension/pairing-code`)).json();
    const pair = await (
      await fetch(`${base}/api/extension/pair`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: codeRes.code, deviceName: 'vitest-device-2' }),
      })
    ).json();
    expect(pair.ok).toBe(true);

    const res = await fetch(`${base}/api/extension/profile`, {
      headers: { Authorization: `Bearer ${pair.token}` },
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    // sanitized contract: only fill-relevant fields, no internal workspace keys
    expect(typeof body.profile.fullName).toBe('string');
    expect(typeof body.profile.email).toBe('string');
    expect(body.profile).not.toHaveProperty('rawResumeText');
    expect(body.profile).not.toHaveProperty('humanInputMemory');
  });

  it('devices list shows paired browsers without exposing full tokens', async () => {
    const res = await (await fetch(`${base}/api/extension/devices`)).json();
    expect(res.ok).toBe(true);
    expect(Array.isArray(res.devices)).toBe(true);
    for (const d of res.devices) {
      expect(d).not.toHaveProperty('token');
      expect(typeof d.tokenSuffix).toBe('string');
      expect(d.tokenSuffix.length).toBe(6);
    }
  });
});
