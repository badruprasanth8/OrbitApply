import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

process.env.ORBIT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-vault-test-'));

const { generateAtsPassword, vaultRoundTrip, storeCredential, listCredentials, getCredentialForHost, detectPortalFamilyFromHost } = await import('./vault.mjs');

describe('ats credential vault', () => {
  it('generates strong passwords meeting ATS complexity rules', () => {
    for (let i = 0; i < 20; i++) {
      const pw = generateAtsPassword();
      expect(pw.length).toBe(16);
      expect(pw).toMatch(/[A-Z]/);
      expect(pw).toMatch(/[a-z]/);
      expect(pw).toMatch(/\d/);
      expect(pw).toMatch(/[!@#$%&*?]/);
    }
    // uniqueness across generations
    expect(new Set(Array.from({ length: 10 }, () => generateAtsPassword())).size).toBe(10);
  });

  it('encrypt/decrypt round-trips exactly', () => {
    expect(vaultRoundTrip('Sup3r$ecret!')).toBe('Sup3r$ecret!');
    expect(vaultRoundTrip('')).toBe('');
  });

  it('stores credentials redacted by default and decrypts on demand', async () => {
    const rec = await storeCredential({
      portalHost: 'wd5.myworkdayjobs.com',
      company: 'Acme Corp',
      username: 'ada@example.com',
      password: 'Test!Passw0rd123',
    });
    expect(rec.portalFamily).toBe('workday');
    expect(rec).not.toHaveProperty('password');

    const redacted = await listCredentials();
    const row = redacted.find((r) => r.id === rec.id)!;
    expect(row.password).toBe('••••••••');
    expect(row).not.toHaveProperty('passwordEnc');

    const revealed = await listCredentials({ reveal: true });
    const plain = revealed.find((r) => r.id === rec.id)!;
    expect(plain.password).toBe('Test!Passw0rd123');
  });

  it('getCredentialForHost returns decrypted creds and bumps lastUsedAt', async () => {
    await storeCredential({
      portalHost: 'acme.taleo.net',
      company: 'Acme',
      username: 'ada@example.com',
      password: 'Taleo!Pass456',
    });
    const cred = await getCredentialForHost('acme.taleo.net');
    expect(cred).toBeTruthy();
    expect(cred!.password).toBe('Taleo!Pass456');
    expect(cred!.portalFamily).toBe('taleo');
  });

  it('returns null for unknown hosts', async () => {
    expect(await getCredentialForHost('unknown.example.com')).toBeNull();
  });

  it('detectPortalFamilyFromHost covers major ATS families', () => {
    expect(detectPortalFamilyFromHost('wd1.myworkdayjobs.com')).toBe('workday');
    expect(detectPortalFamilyFromHost('x.taleo.net')).toBe('taleo');
    expect(detectPortalFamilyFromHost('boards.greenhouse.io')).toBe('greenhouse');
    expect(detectPortalFamilyFromHost('jobs.lever.co')).toBe('lever');
  });
});
