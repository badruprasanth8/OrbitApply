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

describe('state value validation', () => {
  it('rejects junk elements inside valid-shape arrays', async () => {
    const res = await fetch(`${base}/api/state`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ applications: [null, 42, 'string'] }),
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/entries must be objects/);
  });

  it('clamps out-of-range automation numerics instead of storing them', async () => {
    const res = await fetch(`${base}/api/state`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ autoApplyConfig: { parallelJobs: -5, maxApplications: 1e15, minMatchScore: 300 } }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.state.autoApplyConfig.parallelJobs).toBe(1);
    expect(body.state.autoApplyConfig.maxApplications).toBe(500);
    expect(body.state.autoApplyConfig.minMatchScore).toBe(100);
  });

  it('accepts valid entity arrays unchanged', async () => {
    const res = await fetch(`${base}/api/state`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ applications: [{ id: 'valid-1', jobTitle: 'Engineer' }] }),
    });
    expect(res.status).toBe(200);
  });
});

  it('preserves legitimate high lane counts (desktop supports up to 12)', async () => {
    const res = await fetch(`${base}/api/state`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ autoApplyConfig: { parallelJobs: 11 } }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.state.autoApplyConfig.parallelJobs).toBe(11);
  });

describe('sanitize-on-load', () => {
  it('filters junk entries and wrong-shaped collections from legacy state', async () => {
    // write corruption directly through the store, bypassing API validation —
    // preserving whatever workspace exists first: a dev running the suite with
    // ORBIT_DATA_DIR pointed at real data must not lose it to a test fixture.
    const { saveWorkspaceState, loadWorkspaceState } = await import('./state/store.mjs');
    const prior = await loadWorkspaceState();
    try {
      await saveWorkspaceState({
        accounts: 'not-an-array',
        applications: [null, 42, { id: 'good', jobTitle: 'kept' }],
        profile: null,
        autoApplyConfig: {},
      });
      const res = await fetch(`${base}/api/state`);
      const state = await res.json();
      expect(Array.isArray(state.accounts)).toBe(true);
      expect(state.applications).toHaveLength(1);
      expect(state.applications[0].id).toBe('good');
      // legacy-switch keys absent from the fixture stay absent — inventing an
      // empty profiles list would move contact lookups off the legacy path
      expect('profiles' in state).toBe(false);
    } finally {
      if (prior) await saveWorkspaceState(prior);
    }
  });
});

describe('export profile validation', () => {
  it('rejects wrong-typed nested profile fields with 400, not 500', async () => {
    for (const path of ['/api/export/pdf', '/api/export/docx', '/api/export/preview-html']) {
      const res = await fetch(`${base}${path}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profile: { fullName: 'x', skills: 'not-an-array' } }),
      });
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toMatch(/must be an array/);
    }
  });
});


describe('export validation accepts legitimate shapes', () => {
  it('accepts valid profiles with free-text education', async () => {
    const res = await fetch(`${base}/api/export/preview-html`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profile: { fullName: 'Test User', headline: 'Eng', skills: [], experience: [], education: 'B.S. Computer Science' } }),
    });
    expect(res.status).toBe(200);
  });
});
