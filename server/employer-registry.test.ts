import { describe, it, expect } from 'vitest';
// @ts-expect-error mjs module without types
import { validateEmployerEntry, loadEmployerRegistry } from './services/employerRegistry.mjs';

describe('open employer registry', () => {
  it('accepts valid entries', () => {
    const r = validateEmployerEntry({
      name: 'Acme', city: 'Bengaluru', country: 'India',
      careersUrl: 'https://boards.greenhouse.io/acme', atsPortal: 'greenhouse',
    });
    expect(r.valid).toBe(true);
    expect(r.errors).toHaveLength(0);
  });

  it('rejects entries missing required fields', () => {
    const r = validateEmployerEntry({ name: 'Acme' });
    expect(r.valid).toBe(false);
    expect(r.errors.some((e: string) => e.includes('city'))).toBe(true);
    expect(r.errors.some((e: string) => e.includes('careersUrl'))).toBe(true);
  });

  it('rejects aggregator URLs — registry is direct-ATS only', () => {
    for (const url of ['https://www.linkedin.com/jobs/view/123', 'https://in.indeed.com/cmp/acme', 'https://glassdoor.com/acme']) {
      const r = validateEmployerEntry({ name: 'A', city: 'B', country: 'C', careersUrl: url });
      expect(r.valid).toBe(false);
      expect(r.errors.some((e: string) => e.includes('aggregator'))).toBe(true);
    }
  });

  it('rejects unknown ATS portals and malformed URLs', () => {
    expect(validateEmployerEntry({ name: 'A', city: 'B', country: 'C', careersUrl: 'https://x.com', atsPortal: 'workdayy' }).valid).toBe(false);
    expect(validateEmployerEntry({ name: 'A', city: 'B', country: 'C', careersUrl: 'not a url' }).valid).toBe(false);
  });

  it('loads the real registry directory with valid entries and zero skipped', () => {
    const { entries, skipped } = loadEmployerRegistry();
    expect(entries.length).toBeGreaterThanOrEqual(5);
    expect(skipped).toHaveLength(0);
    const names = entries.map((e: { name: string }) => e.name);
    expect(names).toContain('Zerodha');
    expect(names).toContain('Freshworks');
    expect(names).toContain('Zoho');
  });

  it('skips invalid files without breaking the load', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const os = await import('node:os');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reg-test-'));
    fs.writeFileSync(path.join(dir, 'good.json'), JSON.stringify({ name: 'GoodCo', city: 'Pune', country: 'India', careersUrl: 'https://jobs.lever.co/good' }));
    fs.writeFileSync(path.join(dir, 'bad.json'), '{ not json');
    fs.writeFileSync(path.join(dir, 'incomplete.json'), JSON.stringify({ name: 'NoCity' }));
    const { entries, skipped } = loadEmployerRegistry(dir);
    expect(entries).toHaveLength(1);
    expect(entries[0].name).toBe('GoodCo');
    expect(skipped).toHaveLength(2);
  });
});
