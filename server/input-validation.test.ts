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

describe('input validation (crash containment)', () => {
  it('POST /api/jobs/scan with string targetRoles returns 400, does not crash', async () => {
    const res = await fetch(`${base}/api/jobs/scan`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ targetRoles: 'not-an-array' }),
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe('invalid');
    // process alive — the pre-fix behavior was a hard crash of the server
    const health = await fetch(`${base}/api/health`);
    expect(health.status).toBe(200);
  });

  it('PUT /api/state rejects wrongly-shaped keys without corrupting state', async () => {
    const res = await fetch(`${base}/api/state`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ accounts: 'not-an-array' }),
    });
    expect(res.status).toBe(400);
    const state = await (await fetch(`${base}/api/state`)).json();
    expect(Array.isArray(state.accounts)).toBe(true);
  });

  it('POST /api/jobs/scan with non-string entries returns 400, not 500', async () => {
    const res = await fetch(`${base}/api/jobs/scan`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ targetRoles: ['engineer', 42] }),
    });
    expect(res.status).toBe(400);
  });
});
