import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { migrateLegacyUserData } = require('../electron/userDataMigration.cjs');

describe('legacy desktop user-data migration', () => {
  it('copies legacy OrbitApply orbit-data into the renamed userData directory once', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'resume-scan-migrate-'));
    const appData = path.join(root, 'appData');
    const userData = path.join(root, 'userData');
    const legacyFile = path.join(appData, 'OrbitApply', 'orbit-data', 'state', 'workspace.sqlite');
    fs.mkdirSync(path.dirname(legacyFile), { recursive: true });
    fs.writeFileSync(legacyFile, 'saved workspace');

    expect(migrateLegacyUserData({ appDataDir: appData, userDataDir: userData })).toBe(true);
    expect(fs.readFileSync(path.join(userData, 'orbit-data', 'state', 'workspace.sqlite'), 'utf8')).toBe('saved workspace');

    fs.writeFileSync(path.join(userData, 'orbit-data', 'state', 'workspace.sqlite'), 'new workspace');
    expect(migrateLegacyUserData({ appDataDir: appData, userDataDir: userData })).toBe(false);
    expect(fs.readFileSync(path.join(userData, 'orbit-data', 'state', 'workspace.sqlite'), 'utf8')).toBe('new workspace');
  });

  it('does nothing when no legacy data exists', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'resume-scan-migrate-empty-'));
    expect(migrateLegacyUserData({ appDataDir: path.join(root, 'appData'), userDataDir: path.join(root, 'userData') })).toBe(false);
  });
});
