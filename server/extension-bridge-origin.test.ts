// Regression tests for the managed-deployment origin gate: the allowlist must
// accept operator-configured hosts exactly, keep loopback defaults, and reject
// lookalike/suffix-sneak hostnames. Env is read at module load, so each case
// re-imports the module with its own environment.
import { describe, it, expect, vi, beforeEach } from 'vitest';

async function loadBridge(origins?: string) {
  vi.resetModules();
  if (origins === undefined) delete process.env.RESUMESCAN_ALLOWED_ORIGINS;
  else process.env.RESUMESCAN_ALLOWED_ORIGINS = origins;
  return import('./extension/bridge.mjs');
}

describe('ALLOWED_ORIGIN', () => {
  beforeEach(() => {
    delete process.env.RESUMESCAN_ALLOWED_ORIGINS;
  });

  it('allows loopback and paired extensions by default, rejects everything else', async () => {
    const { ALLOWED_ORIGIN } = await loadBridge();
    expect(ALLOWED_ORIGIN.test('http://localhost:4177')).toBe(true);
    expect(ALLOWED_ORIGIN.test('http://127.0.0.1')).toBe(true);
    expect(ALLOWED_ORIGIN.test('chrome-extension://abcdefghijklmnopqrstuvwxyzabcdef')).toBe(true);
    expect(ALLOWED_ORIGIN.test('https://evil.example.com')).toBe(false);
    expect(ALLOWED_ORIGIN.test('https://app.resume-scan.com')).toBe(false);
  });

  it('accepts exactly the configured managed hosts', async () => {
    const { ALLOWED_ORIGIN } = await loadBridge('app.resume-scan.com');
    expect(ALLOWED_ORIGIN.test('https://app.resume-scan.com')).toBe(true);
    expect(ALLOWED_ORIGIN.test('http://app.resume-scan.com')).toBe(true);
    // loopback defaults stay intact alongside configured hosts
    expect(ALLOWED_ORIGIN.test('http://localhost:4177')).toBe(true);
  });

  it('rejects lookalike and suffix-sneak hostnames', async () => {
    const { ALLOWED_ORIGIN } = await loadBridge('app.resume-scan.com');
    expect(ALLOWED_ORIGIN.test('https://app.resume-scan.com.evil.com')).toBe(false);
    expect(ALLOWED_ORIGIN.test('https://evil-app.resume-scan.com')).toBe(false);
    expect(ALLOWED_ORIGIN.test('https://appXresume-scanXcom')).toBe(false);
    expect(ALLOWED_ORIGIN.test('https://app.resume-scan.computer')).toBe(false);
  });

  it('ignores malformed entries instead of widening the gate', async () => {
    const { ALLOWED_ORIGIN } = await loadBridge('*.evil.com,,app.resume-scan.com');
    expect(ALLOWED_ORIGIN.test('https://x.evil.com')).toBe(false);
    expect(ALLOWED_ORIGIN.test('https://app.resume-scan.com')).toBe(true);
  });
});
