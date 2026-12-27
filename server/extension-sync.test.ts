import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createApp } from './index.mjs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// Extension broker sync contract: prepare-fill payload shape, per-tab job
// correlation keys, cover-note honesty floor, confirm-submitted gate,
// qa-memory save, origin restriction, SSE stream.

describe('extension broker sync endpoints', () => {
  let server: Server;
  let base: string;
  let token: string;

  beforeAll(async () => {
    const app = await createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    // the broker requires an active profile to tailor against — seed one
    await fetch(`${base}/api/state`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profile: {
          fullName: 'Test Candidate',
          email: 'test@example.com',
          phone: '+91 9999999999',
          location: 'Bengaluru',
          headline: 'HR Operations Specialist',
          yearsExperience: 4,
          skills: ['HRIS', 'Onboarding', 'Payroll'],
          experience: [{ role: 'HR Executive', company: 'Teva', duration: '2021–present', highlights: ['Onboarded 200+ employees'] }],
        },
      }),
    });
    const rotate = await fetch(`${base}/api/extension/pairing-code/rotate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const { code } = await rotate.json();
    const pair = await fetch(`${base}/api/extension/pair`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, deviceName: 'vitest-device' }) });
    const j = await pair.json();
    token = j.token;
    expect(token).toBeTruthy();
  }, 20000);

  afterAll(async () => {
    await new Promise((r) => server.close(r));
  });

  const auth = () => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${token}` });

  it('rejects unauthenticated calls with 401', async () => {
    const res = await fetch(`${base}/api/extension/prepare-fill`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    expect(res.status).toBe(401);
  });

  it('rejects disallowed origins with 403', async () => {
    const res = await fetch(`${base}/api/extension/profile`, {
      headers: { Authorization: `Bearer ${token}`, Origin: 'https://evil.example.com' },
    });
    expect(res.status).toBe(403);
    const j = await res.json();
    expect(j.error).toBe('origin-not-allowed');
  });

  it('allows chrome-extension and localhost origins', async () => {
    const res = await fetch(`${base}/api/extension/profile`, {
      headers: { Authorization: `Bearer ${token}`, Origin: 'chrome-extension://abcdefghijklmnopqrstuvwxyzabcdef' },
    });
    expect(res.status).toBe(200);
    const res2 = await fetch(`${base}/api/extension/profile`, {
      headers: { Authorization: `Bearer ${token}`, Origin: 'http://localhost:5173' },
    });
    expect(res2.status).toBe(200);
  });

  it('prepare-fill returns jobId + pdfHash + non-empty cover note (honesty floor)', async () => {
    const res = await fetch(`${base}/api/extension/prepare-fill`, {
      method: 'POST',
      headers: auth(),
      body: JSON.stringify({
        jobUrl: 'https://jobs.lever.co/acme-corp/hr-partner-123',
        jobTitle: 'HR & Talent Partner',
        company: 'Acme Corp',
        jdText: 'HR & Talent Partner at Acme Corp. We need someone with HRIS experience, onboarding, offboarding, employee lifecycle management and payroll coordination. 3+ years in people operations.',
      }),
    });
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j.ok).toBe(true);
    expect(typeof j.jobId).toBe('string');
    expect(j.jobId.length).toBe(16);
    expect(typeof j.pdfHash).toBe('string');
    expect(j.pdfHash.length).toBe(64); // sha256 hex
    expect(j.coverNoteChars).toBeGreaterThan(20);
    expect(j.coverNote.trim().length).toBeGreaterThan(20);
    expect(j.coverNote).toContain('Acme Corp');
    expect(j.pdfBase64.length).toBeGreaterThan(1000);
  });

  it('fallback cover note weaves a real evidence fragment instead of filler', async () => {
    // thin JD forces the honesty-floor fallback path — the note must still be
    // evidence-bound: a real highlight fragment from the seeded profile, never
    // generic filler or invented metrics
    const res = await fetch(`${base}/api/extension/prepare-fill`, {
      method: 'POST',
      headers: auth(),
      body: JSON.stringify({ jobUrl: 'https://jobs.lever.co/acme/thin-jd-' + Date.now(), jobTitle: 'People Ops', company: 'Acme Corp', jdText: 'thin' }),
    });
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j.ok).toBe(true);
    expect(j.coverNote.length).toBeGreaterThan(20);
    // seeded highlight: 'Onboarded 200+ employees' → fragment woven as "I onboarded 200+ employees"
    expect(j.coverNote.toLowerCase()).toContain('onboarded 200+ employees');
    expect(j.coverNote).not.toContain('I am excited to apply');
  });

  it('jobId is stable per job URL and differs across jobs (per-tab correlation)', async () => {
    const mk = (url: string) => fetch(`${base}/api/extension/prepare-fill`, {
      method: 'POST', headers: auth(),
      body: JSON.stringify({ jobUrl: url, jobTitle: 'X Role', company: 'Y Co', jdText: 'Some description with sufficient length to trigger analysis 1234567890' }),
    }).then((r) => r.json());
    const a1 = await mk('https://jobs.lever.co/a/job-one');
    const a2 = await mk('https://jobs.lever.co/a/job-one');
    const b = await mk('https://jobs.lever.co/b/job-two');
    expect(a1.jobId).toBe(a2.jobId);
    expect(a1.jobId).not.toBe(b.jobId);
  });

  it('confirm-submitted persists an honest application row', async () => {
    const res = await fetch(`${base}/api/extension/confirm-submitted`, {
      method: 'POST',
      headers: auth(),
      body: JSON.stringify({ jobUrl: 'https://jobs.lever.co/real/posting-9', jobTitle: 'People Ops Lead', company: 'RealCo', coverNote: 'tailored note' }),
    });
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j.ok).toBe(true);
    expect(j.application).toBeTruthy();
    expect(j.application.status).toBe('submitted');
    expect(j.application.company).toBe('RealCo');
    expect(j.application.applyUrl).toBe('https://jobs.lever.co/real/posting-9');
  });

  it('confirm-submitted refuses targetless rows', async () => {
    const res = await fetch(`${base}/api/extension/confirm-submitted`, {
      method: 'POST', headers: auth(), body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
  });

  it('qa-memory save round-trips', async () => {
    const res = await fetch(`${base}/api/qa-memory/save`, {
      method: 'POST', headers: auth(),
      body: JSON.stringify({ question: 'What is your notice period?', answer: '30 days' }),
    });
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j.ok).toBe(true);
    const bad = await fetch(`${base}/api/qa-memory/save`, {
      method: 'POST', headers: auth(), body: JSON.stringify({ question: '', answer: '' }),
    });
    expect(bad.status).toBe(400);
  });

  it('SSE stream connects and emits frames', async () => {
    const controller = new AbortController();
    const res = await fetch(`${base}/api/events`, { signal: controller.signal });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const reader = res.body!.getReader();
    const { value } = await reader.read();
    const text = new TextDecoder().decode(value);
    expect(text).toContain('CONNECTED');
    controller.abort();
  });

  it('fill-report emits events visible in recent feed', async () => {
    await fetch(`${base}/api/extension/fill-report`, {
      method: 'POST', headers: auth(),
      body: JSON.stringify({ url: 'https://jobs.lever.co/real/x', fieldsFilled: ['email', 'phone'], jobId: 'abc' }),
    });
    const res = await fetch(`${base}/api/extension/events/recent`, { headers: auth() });
    const j = await res.json();
    expect(j.ok).toBe(true);
    const types = (j.events ?? []).map((e: { type: string }) => e.type);
    expect(types).toContain('FIELDS_POPULATED');
    expect(types).toContain('AWAITING_USER_SUBMIT');
  });
});
