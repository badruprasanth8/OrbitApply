import { describe, it, expect } from 'vitest';
import { polishBullet, preservesFacts, hasMetric } from './bulletPolisher';

describe('zero-hallucination bullet polisher', () => {
  it('removes weak openers without altering facts', () => {
    const r = polishBullet('Responsible for managing payroll processing for 500 employees');
    expect(r.enhanced).toContain('Managing payroll processing for 500 employees');
    expect(r.enhanced).not.toMatch(/responsible for/i);
    expect(r.enhanced).not.toContain('[Add metric]'); // already has a metric
    expect(preservesFacts(r.original, r.enhanced)).toBe(true);
  });

  it('inserts [Add metric] placeholder for quantifiable work lacking numbers', () => {
    const r = polishBullet('Managed end-to-end recruitment for technology roles');
    expect(r.metricPlaceholderAdded).toBe(true);
    expect(r.enhanced).toContain('[Add metric]');
    expect(preservesFacts(r.original, r.enhanced)).toBe(true);
  });

  it('never invents numbers — invariant holds across a corpus', () => {
    const corpus = [
      'Responsible for handling employee grievances and disciplinary actions',
      'Worked on HRIS implementation using SAP SuccessFactors',
      'Coordinated onboarding for new joiners across 3 business units',
      'Helped with payroll reconciliation',
      'Conducted 200+ interviews per quarter for lateral hiring',
      'Maintained employee records in RAMCO HRMS',
    ];
    for (const bullet of corpus) {
      const r = polishBullet(bullet);
      expect(preservesFacts(r.original, r.enhanced)).toBe(true);
      // no digits may appear that were not in the original
      const originalDigits = (bullet.match(/\d/g) ?? []).length;
      const enhancedDigits = (r.enhanced.replace(/\[Add metric\]/g, '').match(/\d/g) ?? []).length;
      expect(enhancedDigits).toBeLessThanOrEqual(originalDigits);
    }
  });

  it('detects existing metrics correctly', () => {
    expect(hasMetric('Reduced attrition by 12%')).toBe(true);
    expect(hasMetric('Hired 50 engineers')).toBe(true);
    expect(hasMetric('Improved employee engagement')).toBe(false);
  });

  it('strips filler words and normalizes punctuation', () => {
    const r = polishBullet('Handled various statutory compliance activities');
    expect(r.enhanced).not.toMatch(/\bvarious\b/i);
    expect(r.enhanced).toMatch(/\.$/);
  });

  it('leaves already-strong bullets essentially unchanged', () => {
    const strong = 'Processed full-cycle payroll for 500+ employees across 4 states using RAMCO.';
    const r = polishBullet(strong);
    expect(r.enhanced).toContain('500+');
    expect(r.enhanced).toContain('4 states');
    expect(r.enhanced).toContain('RAMCO');
    expect(preservesFacts(r.original, r.enhanced)).toBe(true);
  });

  it('handles empty input safely', () => {
    const r = polishBullet('');
    expect(r.changed).toBe(false);
    expect(r.enhanced).toBe('');
  });
});
