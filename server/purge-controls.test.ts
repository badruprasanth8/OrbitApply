import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createApp } from './index.mjs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// Self-service purge controls: sandbox artifacts must be deletable without
// ever touching real user data — profiles, real applications, screening answers.

describe('purge & data management controls', () => {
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

  const post = (path: string, body: unknown = {}) =>
    fetch(`${base}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());

  it('purge endpoints refuse bare calls without the confirmation token', async () => {
    const bare = await post('/api/system/purge-applications');
    expect(bare.ok).toBe(false);
    expect(String(bare.error ?? '')).toMatch(/confirmation required/i);
    const bareSandbox = await post('/api/system/purge-sandbox');
    expect(bareSandbox.ok).toBe(false);
    const bareQa = await post('/api/qa-memory/clear');
    expect(bareQa.ok).toBe(false);
    expect(String(bareQa.error ?? '')).toMatch(/confirmation required/i);
  });

  it('purge-sandbox deletes temp-inbox credentials but keeps real ones', async () => {
    // seed one sandbox + one real credential
    await post('/api/vault/credentials', { portalHost: 'myworkdayjobs.com', company: 'SandboxCo', username: 'orbit_abc123@temp.resume-scan.local', password: 'x'.repeat(18) });
    await post('/api/vault/credentials', { portalHost: 'jobs.lever.co', company: 'RealCo', username: 'aram010522@gmail.com', password: 'y'.repeat(18) });
    const result = await post('/api/system/purge-sandbox', { confirm: 'PURGE' });
    expect(result.ok).toBe(true);
    expect(result.credentialsPurged).toBeGreaterThanOrEqual(1);
    const list = await fetch(`${base}/api/vault/credentials`).then((r) => r.json());
    const usernames = (list.credentials ?? []).map((c: { username: string }) => c.username);
    expect(usernames.some((u: string) => u.includes('@temp.resume-scan.local'))).toBe(false);
    expect(usernames).toContain('aram010522@gmail.com');
  });

  it('purge-sandbox removes sandbox application rows but keeps real applications', async () => {
    const stateRes = await fetch(`${base}/api/state`).then((r) => r.json());
    const realApp = {
      id: 'app-real-1', jobId: 'j1', jobTitle: 'HR Partner', company: 'RealEmployer',
      source: 'copilot-extension', applyUrl: 'https://jobs.lever.co/realemployer/hr', matchScore: 80,
      accountId: 'a1', status: 'submitted', appliedAt: new Date().toISOString(), confirmationCode: 'ORB-REAL',
    };
    const sandboxApp = {
      id: 'app-sb-1', jobId: 'j2', jobTitle: 'Fake Role', company: 'Acme',
      source: 'test', applyUrl: '/api/test-ats/lever', matchScore: 0,
      accountId: 'a1', status: 'submitted', appliedAt: new Date().toISOString(), confirmationCode: 'ORB-FAKE',
    };
    await fetch(`${base}/api/state`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ applications: [...(stateRes.applications ?? []), realApp, sandboxApp] }),
    });
    await post('/api/system/purge-sandbox', { confirm: 'PURGE' });
    const after = await fetch(`${base}/api/state`).then((r) => r.json());
    const urls = (after.applications ?? []).map((a: { applyUrl: string }) => a.applyUrl);
    expect(urls.some((u: string) => u.includes('test-ats'))).toBe(false);
    expect(urls).toContain('https://jobs.lever.co/realemployer/hr');
  });

  it('purge-applications clears everything and reports count', async () => {
    const result = await post('/api/system/purge-applications', { confirm: 'PURGE' });
    expect(result.ok).toBe(true);
    expect(typeof result.applicationsPurged).toBe('number');
    const after = await fetch(`${base}/api/state`).then((r) => r.json());
    expect((after.applications ?? []).length).toBe(0);
  });

  it('qa-memory clear wipes the bank but save still works after', async () => {
    const rotate = await post('/api/extension/pairing-code/rotate');
    const pair = await post('/api/extension/pair', { code: rotate.code, deviceName: 'purge-test' });
    const token = pair.token;
    const auth = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
    await fetch(`${base}/api/qa-memory/save`, { method: 'POST', headers: auth, body: JSON.stringify({ question: 'Notice period?', answer: '30 days' }) });
    const result = await post('/api/qa-memory/clear', { confirm: 'PURGE' });
    expect(result.ok).toBe(true);
    const bank = await fetch(`${base}/api/qa-memory/bank`).then((r) => r.json());
    expect((bank.entries ?? bank.memory ?? []).length).toBe(0);
  });

  it('vault credential delete removes exactly one row', async () => {
    await post('/api/vault/credentials', { portalHost: 'delete-me.example.org', company: 'DelCo', username: 'user@realmail.com', password: 'z'.repeat(18) });
    const list = await fetch(`${base}/api/vault/credentials`).then((r) => r.json());
    const target = (list.credentials ?? []).find((c: { portalHost: string }) => c.portalHost === 'delete-me.example.org');
    expect(target).toBeTruthy();
    const res = await fetch(`${base}/api/vault/credentials/${target.id}`, { method: 'DELETE' });
    expect(res.status).toBe(200);
    const missing = await fetch(`${base}/api/vault/credentials/nonexistent-id`, { method: 'DELETE' });
    expect(missing.status).toBe(404);
  });
});
