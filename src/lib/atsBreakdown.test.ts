import { describe, it, expect } from 'vitest';
import { computeAtsBreakdown } from './atsBreakdown';
import type { ResumeProfile, ResumeDesignConfig } from '../types';

function baseProfile(overrides: Partial<ResumeProfile> = {}): ResumeProfile {
  return {
    fullName: 'Test User',
    headline: 'Senior Engineer',
    email: 'test@example.com',
    phone: '+91 98765 43210',
    location: 'Bengaluru',
    linkedInUrl: 'https://linkedin.com/in/test',
    portfolioUrl: '',
    targetRoles: [],
    preferredLocations: [],
    workMode: 'remote',
    minSalary: 0,
    yearsExperience: 5,
    summary: 'A'.repeat(300),
    skills: ['TypeScript', 'React', 'Node.js', 'PostgreSQL', 'Docker', 'Kubernetes', 'AWS', 'GraphQL'],
    experience: [
      {
        role: 'Senior Engineer',
        company: 'Acme',
        duration: 'Jan 2021 – Present',
        highlights: [
          'Led migration of TypeScript services, reducing latency 40%',
          'Built React dashboard used by 2000 customers',
          'Shipped Node.js APIs handling 5M requests/day',
        ],
      },
    ],
    education: 'B.Tech',
    approved: false,
    ...overrides,
  } as ResumeProfile;
}

const singleColumn: ResumeDesignConfig = {
  template: 'atlantic-blue',
  columns: 'one',
  hiddenSections: [],
  sectionOrder: ['summary', 'experience', 'skills', 'education'],
} as unknown as ResumeDesignConfig;

describe('computeAtsBreakdown — expanded checks', () => {
  it('produces all 12 measured checks', () => {
    const r = computeAtsBreakdown(baseProfile(), singleColumn);
    const ids = r.checks.map((c) => c.id);
    for (const id of ['page-fit', 'reading-order', 'contact', 'sections', 'dates', 'quantified-impact', 'action-verbs', 'keyword-evidence', 'summary-substance', 'contact-format', 'photo-risk', 'bullet-length']) {
      expect(ids).toContain(id);
    }
  });

  it('flags malformed email as fail with high-priority fix', () => {
    const r = computeAtsBreakdown(baseProfile({ email: 'not-an-email' }), singleColumn);
    expect(r.checks.find((c) => c.id === 'contact-format')?.status).toBe('fail');
    const imp = r.improvements.find((i) => i.id === 'fix-email');
    expect(imp?.priority).toBe('high');
  });

  it('quantified impact measured from real bullets', () => {
    const r = computeAtsBreakdown(baseProfile(), singleColumn);
    const chk = r.checks.find((c) => c.id === 'quantified-impact');
    expect(chk?.detail).toContain('3 of 3 bullets');
  });

  it('unevidenced skills surface in improvement plan', () => {
    const p = baseProfile({ skills: ['TypeScript', 'Cobol', 'Fortran', 'Pascal', 'Lisp', 'Haskell', 'Erlang', 'Rust'] });
    const r = computeAtsBreakdown(p, singleColumn);
    expect(r.keywordCoverage?.unevidenced.length).toBeGreaterThan(0);
    expect(r.improvements.some((i) => i.id === 'evidence-skills')).toBe(true);
  });

  it('visible photo produces a parse-risk warning and hide suggestion', () => {
    const r = computeAtsBreakdown(baseProfile({ photoUrl: 'data:image/png;base64,xx', showPhoto: true }), singleColumn);
    expect(r.checks.find((c) => c.id === 'photo-risk')?.status).toBe('warn');
    expect(r.improvements.some((i) => i.id === 'hide-photo-strict-ats')).toBe(true);
  });

  it('hidden photo passes the photo check', () => {
    const r = computeAtsBreakdown(baseProfile({ photoUrl: 'data:image/png;base64,xx', showPhoto: false }), singleColumn);
    expect(r.checks.find((c) => c.id === 'photo-risk')?.status).toBe('pass');
  });

  it('empty summary is a failing check with high-priority action', () => {
    const r = computeAtsBreakdown(baseProfile({ summary: '' }), singleColumn);
    expect(r.checks.find((c) => c.id === 'summary-substance')?.status).toBe('fail');
    expect(r.improvements.find((i) => i.id === 'write-summary')?.priority).toBe('high');
  });

  it('improvements are sorted high → medium → low', () => {
    const r = computeAtsBreakdown(baseProfile({ email: 'bad', summary: '', skills: [] }), singleColumn);
    const rank = { high: 0, medium: 1, low: 2 } as const;
    for (let i = 1; i < r.improvements.length; i++) {
      expect(rank[r.improvements[i].priority]).toBeGreaterThanOrEqual(rank[r.improvements[i - 1].priority]);
    }
  });

  it('hidden sections do not count as keyword evidence', () => {
    // TypeScript is only mentioned inside the experience bullets — hiding the
    // experience section means the rendered document carries no evidence of it
    const p = baseProfile({ skills: ['TypeScript', 'React', 'Node.js', 'Docker', 'Kubernetes', 'AWS', 'GraphQL', 'PostgreSQL'], summary: '' });
    const visible = computeAtsBreakdown(p, singleColumn);
    expect(visible.keywordCoverage?.unevidenced).not.toContain('React');
    const hiddenDesign = { ...singleColumn, hiddenSections: ['experience'] } as unknown as ResumeDesignConfig;
    const hidden = computeAtsBreakdown(p, hiddenDesign);
    expect(hidden.keywordCoverage?.unevidenced).toContain('React');
    expect(hidden.checks.find((c) => c.id === 'keyword-evidence')?.detail).toContain('hidden sections excluded');
  });

  it('hidden experience is neither scored nor targeted by advice', () => {
    const p = baseProfile({
      experience: [{ id: 'e1', role: 'Eng', company: 'Acme', duration: 'Jan 2020 - Present', highlights: ['did stuff', 'worked on things'] }],
    });
    const hiddenDesign = { ...singleColumn, hiddenSections: ['experience'] } as unknown as ResumeDesignConfig;
    const r = computeAtsBreakdown(p, hiddenDesign);
    // no advice may target invisible bullets
    expect(r.improvements.find((i) => i.id === 'quantify-bullets')).toBeUndefined();
    expect(r.improvements.find((i) => i.id === 'verb-openings')).toBeUndefined();
    expect(r.improvements.find((i) => i.id === 'trim-long-bullets')).toBeUndefined();
    // the measurement itself must say why nothing is measured
    expect(r.checks.find((c) => c.id === 'quantified-impact')?.detail).toContain('hidden');
    // with experience visible the same profile DOES get bullet advice
    const visible = computeAtsBreakdown(p, singleColumn);
    expect(visible.improvements.find((i) => i.id === 'quantify-bullets')).toBeTruthy();
  });

  it('hidden summary is reported as not measured instead of scored', () => {
    const hiddenDesign = { ...singleColumn, hiddenSections: ['summary'] } as unknown as ResumeDesignConfig;
    const r = computeAtsBreakdown(baseProfile(), hiddenDesign);
    const check = r.checks.find((c) => c.id === 'summary-substance');
    expect(check?.detail).toContain('hidden');
    expect(check?.status).toBe('warn');
    expect(r.improvements.find((i) => i.id === 'write-summary')).toBeUndefined();
  });

  it('hidden summary never produces expand-summary advice', () => {
    const hiddenDesign = { ...singleColumn, hiddenSections: ['summary'] } as unknown as ResumeDesignConfig;
    const r = computeAtsBreakdown(baseProfile({ summary: 'short' }), hiddenDesign);
    expect(r.improvements.find((i) => i.id === 'expand-summary')).toBeUndefined();
    expect(r.improvements.find((i) => i.id === 'write-summary')).toBeUndefined();
    // visible thin summary still advises expansion with a real length
    const visible = computeAtsBreakdown(baseProfile({ summary: 'short' }), singleColumn);
    const advice = visible.improvements.find((i) => i.id === 'expand-summary');
    expect(advice).toBeTruthy();
    expect(advice!.evidence).not.toContain('-1');
  });

  it('no invented content — every improvement cites evidence', () => {
    const r = computeAtsBreakdown(baseProfile({ skills: [], summary: '' }), singleColumn);
    for (const imp of r.improvements) {
      expect(imp.evidence.length).toBeGreaterThan(3);
      expect(imp.action.length).toBeGreaterThan(10);
    }
  });
});
