import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _resetHiringDbForTests, getHiringDb } from './store.mjs';

let tempDir: string;
const originalDataDir = process.env.ORBIT_DATA_DIR;

afterEach(() => {
  _resetHiringDbForTests();
  if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
  if (originalDataDir === undefined) delete process.env.ORBIT_DATA_DIR;
  else process.env.ORBIT_DATA_DIR = originalDataDir;
});

describe('Hiring database store', () => {
  it('creates hiring.db lazily with the latest schema version', () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hiring-store-'));
    process.env.ORBIT_DATA_DIR = tempDir;
    const db = getHiringDb();
    expect(fs.existsSync(path.join(tempDir, 'hiring.db'))).toBe(true);
    expect(db.pragma('user_version', { simple: true })).toBe(2);
  });

  it('opens the current schema idempotently', () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hiring-store-'));
    process.env.ORBIT_DATA_DIR = tempDir;
    const first = getHiringDb();
    first.prepare("INSERT INTO clients (id, name, createdAt, updatedAt) VALUES ('c1', 'Client', 'now', 'now')").run();
    _resetHiringDbForTests();
    const second = getHiringDb();
    expect(second.pragma('user_version', { simple: true })).toBe(2);
    expect(second.prepare('SELECT name FROM clients WHERE id = ?').get('c1')).toEqual({ name: 'Client' });
  });
});
