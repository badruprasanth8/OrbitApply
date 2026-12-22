import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-activity-test-'));
process.env.ORBIT_DATA_DIR = DATA_DIR;

const { queryActivity, normalizeStatus } = await import('./activityTimeline.mjs');

function seedApplications() {
  const Database = require('better-sqlite3');
  const db = new Database(path.join(DATA_DIR, 'orbit-state.db'));
  db.exec('CREATE TABLE IF NOT EXISTS applications (id TEXT PRIMARY KEY, jobId TEXT, jobTitle TEXT, company TEXT, source TEXT, matchScore INTEGER, accountId TEXT, status TEXT, appliedAt TEXT, confirmationCode TEXT, tailoredCoverNote TEXT, payload TEXT)');
  db.exec('CREATE TABLE IF NOT EXISTS snapshots (applicationId TEXT PRIMARY KEY, pdfPath TEXT, coverLetter TEXT, confirmationCode TEXT, createdAt TEXT)');
  const ins = db.prepare(`INSERT INTO applications (id, jobId, jobTitle, company, source, matchScore, accountId, status, appliedAt, confirmationCode, tailoredCoverNote, payload)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const snap = db.prepare('INSERT INTO snapshots (applicationId, pdfPath, coverLetter, confirmationCode, createdAt) VALUES (?, ?, ?, ?, ?)');
  const rows = [
    ['app-1', 'j1', 'Senior Frontend Engineer', 'Razorpay', 'greenhouse', 88, 'acc1', 'submitted', '2026-12-20T10:00:00Z', 'ORB-AAA1', 'note1', JSON.stringify({ location: 'Bengaluru', targetMode: 'company', matchDelta: 12 })],
    ['app-2', 'j2', 'Staff Platform Engineer', 'Stripe', 'greenhouse', 76, 'acc1', 'submitted', '2026-12-20T11:00:00Z', 'ORB-BBB2', 'note2', JSON.stringify({ location: 'Remote (Global)', targetMode: 'job' })],
    ['app-3', 'j3', 'Backend Engineer', 'Zepto', 'lever', 65, 'acc1', 'failed', '2026-12-21T09:00:00Z', 'ORB-CCC3', 'note3', JSON.stringify({ location: 'Mumbai', targetMode: 'job' })],
    ['app-4', 'j4', 'Fullstack Engineer', 'Postman', 'greenhouse', 91, 'acc1', 'awaiting_input', '2026-12-21T12:00:00Z', 'ORB-DDD4', 'note4', JSON.stringify({ location: 'Bengaluru', targetMode: 'company' })],
    ['app-5', 'j5', 'Frontend Engineer', 'Atlassian', 'greenhouse', 83, 'acc1', 'interviewing', '2026-12-22T08:00:00Z', 'ORB-EEE5', 'note5', JSON.stringify({ location: 'Bengaluru', targetMode: 'job' })],
  ];
  for (const r of rows) ins.run(...r);
  snap.run('app-1', 'data/snapshots/app-1.pdf', 'Dear Razorpay team — my fintech design-system work…', 'ORB-AAA1', '2026-12-20T10:00:00Z');
  db.close();
}

beforeAll(seedApplications);

describe('activity timeline queries', () => {
  it('normalizes statuses into the 4-tone palette', () => {
    expect(normalizeStatus('submitted')).toBe('applied');
    expect(normalizeStatus('interviewing')).toBe('interviewing');
    expect(normalizeStatus('failed')).toBe('failed');
    expect(normalizeStatus('awaiting_input')).toBe('paused');
    expect(normalizeStatus('deferred_daily_cap')).toBe('paused');
  });

  it('lists events newest-first with correct shape', () => {
    const r = queryActivity({});
    expect(r.total).toBe(5);
    expect(r.events[0].id).toBe('app-5'); // newest first
    expect(r.events[0].type).toBe('Application Submitted');
    expect(r.events[0].status).toBe('interviewing');
  });

  it('instant search matches company, title and confirmation code', () => {
    expect(queryActivity({ search: 'razor' }).total).toBe(1);
    expect(queryActivity({ search: 'ORB-BBB2' }).total).toBe(1);
    expect(queryActivity({ search: 'platform' }).total).toBe(1);
    expect(queryActivity({ search: 'nonexistent' }).total).toBe(0);
  });

  it('status / portal / mode filters compose', () => {
    expect(queryActivity({ status: 'failed' }).total).toBe(1);
    expect(queryActivity({ portal: 'lever' }).total).toBe(1);
    expect(queryActivity({ mode: 'company' }).total).toBe(2);
    expect(queryActivity({ status: 'applied', portal: 'greenhouse' }).total).toBe(2);
    expect(queryActivity({ location: 'bengaluru' }).total).toBe(3);
  });

  it('date range filtering bounds the feed', () => {
    expect(queryActivity({ dateFrom: '2026-12-21' }).total).toBe(3);
    expect(queryActivity({ dateTo: '2026-12-20' }).total).toBe(2);
    expect(queryActivity({ dateFrom: '2026-12-21', dateTo: '2026-12-21' }).total).toBe(2);
  });

  it('paginates with clamping and exposes facets', () => {
    const r = queryActivity({ pageSize: 2, page: 1 });
    expect(r.events).toHaveLength(2);
    expect(r.pages).toBe(3);
    const clamped = queryActivity({ pageSize: 2, page: 99 });
    expect(clamped.page).toBe(3);
    expect(clamped.events).toHaveLength(1);
    expect(r.facets.portals).toContain('greenhouse');
    expect(r.facets.locations).toContain('Bengaluru');
  });

  it('expandable detail carries the immutable snapshot (pdf + cover letter + match delta)', () => {
    const r = queryActivity({ search: 'Razorpay' });
    const ev = r.events[0];
    expect(ev.snapshot).toBeTruthy();
    expect(ev.snapshot!.pdfPath).toContain('app-1.pdf');
    expect(ev.snapshot!.coverLetter).toContain('Razorpay');
    expect(ev.matchDelta).toBe(12);
  });
});

describe('location combination persistence', () => {
  it('preferredLocations + workModes survive a workspace save/load round-trip', async () => {
    const { saveWorkspaceStateSync, loadWorkspaceStateSync, _resetStoreForTests } = await import('../state/store.mjs');
    _resetStoreForTests?.();
    const profile = {
      fullName: 'Maya Chen',
      preferredLocations: ['Bengaluru', 'Remote (India)', 'Singapore'],
      workModes: ['Remote', 'Hybrid'],
      workMode: 'remote' as const,
    };
    saveWorkspaceStateSync({ profile });
    const back = loadWorkspaceStateSync();
    expect(back.profile.preferredLocations).toEqual(['Bengaluru', 'Remote (India)', 'Singapore']);
    expect(back.profile.workModes).toEqual(['Remote', 'Hybrid']);
  });

  it('multi-combination selections preserve order and duplicates are impossible by Set semantics', () => {
    // mirrors the GlobeLocationPicker toggle logic — Set-backed multi-select
    const toggle = (list: string[], item: string) => {
      const next = new Set(list);
      if (next.has(item)) next.delete(item);
      else next.add(item);
      return [...next];
    };
    let sel: string[] = [];
    sel = toggle(sel, 'Bengaluru');
    sel = toggle(sel, 'Remote (India)');
    sel = toggle(sel, 'Hybrid' as never);
    sel = toggle(sel, 'Bengaluru'); // toggles OFF
    expect(sel).toEqual(['Remote (India)', 'Hybrid']);
    sel = toggle(sel, 'Bengaluru');
    sel = toggle(sel, 'Bengaluru');
    expect(sel).toEqual(['Remote (India)', 'Hybrid']); // double-toggle returns to original
  });
});
