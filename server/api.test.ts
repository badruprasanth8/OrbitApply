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

describe('resume-scan api', () => {
  it('GET /api/health returns ok', async () => {
    const res = await fetch(`${base}/api/health`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.service).toBe('resume-scan-api');
    expect(typeof body.uptimeSec).toBe('number');
  });

  it('GET + PUT /api/state round-trips workspace state', async () => {
    const initial = await (await fetch(`${base}/api/state`)).json();
    expect(Array.isArray(initial.accounts)).toBe(true);
    expect(initial.autoApplyConfig).toBeTruthy();

    const accounts = [
      {
        id: 'acc-1',
        provider: 'google',
        label: 'Personal Gmail',
        email: 'me@gmail.com',
        url: 'https://mail.google.com',
        status: 'connected',
        accentColor: '#4285f4',
        partition: 'persist:orbit_acc-1',
        unreadCount: 3,
      },
    ];
    const put = await fetch(`${base}/api/state`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accounts }),
    });
    expect(put.status).toBe(200);

    const after = await (await fetch(`${base}/api/state`)).json();
    expect(after.accounts).toHaveLength(1);
    expect(after.accounts[0].email).toBe('me@gmail.com');
  });

  it('capability approval accepts only explicit boolean true', async () => {
    const res = await fetch(`${base}/api/capabilities/archive-application/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'archive finished workflows after approval',
        profile: { fullName: 'Ada Lovelace' },
        sessionId: `approval-${Date.now()}`,
        profileId: 'p1',
        approved: 'false',
      }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.approvalRequired).toBe(true);
    expect(body.result.noOp).toBe(true);
  });

  it('capability execution endpoints are rate limited', async () => {
    let saw429 = false;
    for (let i = 0; i < 70; i += 1) {
      const res = await fetch(`${base}/api/capabilities/not-a-real-capability/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'inspect resume evidence', sessionId: `rate-${i}`, profileId: 'p1' }),
      });
      if (res.status === 429) { saw429 = true; break; }
    }
    expect(saw429).toBe(true);
  });

  it('POST /api/applications/apply validates and persists an application', async () => {
    const badRes = await fetch(`${base}/api/applications/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(badRes.status).toBe(400);

    const res = await fetch(`${base}/api/applications/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        job: { id: 'j-1', title: 'Senior Software Engineer', company: 'Acme', url: 'https://example.com', matchScore: 88, source: 'Remotive' },
        profile: { fullName: 'Ada Lovelace' },
        accountId: 'acc-1',
        accountLabel: 'Personal Gmail',
        mode: 'auto',
        tailoredCoverNote: 'Excited to apply!',
      }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.application.confirmationCode).toMatch(/^ORB-[0-9A-Z]{4}$/);
    expect(body.application.status).toBe('submitted');
    expect(body.application.jobTitle).toBe('Senior Software Engineer');

    const state = await (await fetch(`${base}/api/state`)).json();
    expect(state.applications.some((a: { jobId: string }) => a.jobId === 'j-1')).toBe(true);
  });
});

// the scan boundary fan-out scales with the watchlist — 150+ verified
// employers each answering real network probes in ci. four malformed-input
// iterations × worst-case adapter timeouts legitimately exceed a minute now;
// the assertion (never a 500) is unchanged, only the harness budget grew.
describe('scan watchedIds boundary (regression: #262 round-2 security finding)', () => {
  it('malformed watchedIds shapes never crash the scan boundary', async () => {
    // parallel by design: the serial loop quadrupled real fan-out duration for
    // no reason — the four shapes exercise the same boundary independently and
    // the server handles concurrent scans. wall time becomes one scan, not four.
    // narrow the incidental fan-out with a domain filter: the watchedIds
    // boundary is what is under test, not inventory scale — scanning every
    // employer was never the point, and at 170+ employers the real network
    // fan-out outlasts any honest ci budget. telecom is the smallest segment.
    const responses = await Promise.all([
      { watchedIds: 'not-an-array' },
      { watchedIds: 42 },
      { watchedIds: [null, undefined, 42, {}, []] },
      { watchedIds: { nested: true } },
    ].map((malformed) => fetch(`${base}/api/jobs/scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetRoles: [], skills: [], workMode: 'any', preferredLocations: [], minSalary: 0,
        domains: ['telecom'],
        ...malformed,
      }),
    })));
    for (const res of responses) {
      // the boundary answer may be a validation 400 or a degraded scan — but
      // never a 500: malformed input must not crash the endpoint.
      expect(res.status).not.toBe(500);
    }
  }, 150_000);
});
