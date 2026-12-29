import { describe, expect, it } from 'vitest';
import { parseUploadedResumeText } from './resumeParser';
import type { ResumeProfile } from '../types';

const blank: ResumeProfile = {
  fullName: '', headline: '', email: '', phone: '', location: '', linkedInUrl: '', portfolioUrl: '',
  targetRoles: [], preferredLocations: [], workMode: 'any', minSalary: 0, yearsExperience: 0,
  summary: '', skills: [], experience: [], education: '', approved: false,
} as unknown as ResumeProfile;

describe('summary extraction', () => {
  it('captures the professional summary verbatim', () => {
    const text = [
      'Aarav Sharma',
      'Senior Frontend Engineer',
      'aarav@example.com',
      '',
      'SUMMARY',
      'Senior frontend engineer with eight years of experience building design',
      'systems and accessible component libraries for scale-ups.',
      '',
      'EXPERIENCE',
      'Staff Engineer — Acme Corp',
    ].join('\n');
    const out = parseUploadedResumeText(text, blank);
    expect(out.summary).toContain('eight years of experience building design');
    expect(out.summary).toContain('scale-ups');
    expect(out.summary).not.toContain('EXPERIENCE');
    expect(out.summary).not.toContain('Staff Engineer');
  });

  it('never adopts a section header as the candidate name', () => {
    // the exact production defect: fullName extracted as the literal string SUMMARY
    const text = [
      'SUMMARY',
      'Aarav Sharma',
      'Senior frontend engineer with eight years of experience.',
      '',
      'CONTACT',
      'aarav@example.com',
    ].join('\n');
    const out = parseUploadedResumeText(text, blank);
    expect(out.fullName).not.toBe('SUMMARY');
    expect(out.fullName).toBe('Aarav Sharma');
  });

  it('still finds the real name when it genuinely leads', () => {
    const text = ['Aarav Sharma', 'Senior Frontend Engineer', 'aarav@example.com'].join('\n');
    const out = parseUploadedResumeText(text, blank);
    expect(out.fullName).toBe('Aarav Sharma');
    expect(out.headline).toBe('Senior Frontend Engineer');
  });
});

describe('month-name date ranges', () => {
  it('anchors experience extraction on jul-style month names', () => {
    const text = [
      'Aarav Sharma',
      'Senior Frontend Engineer',
      'aarav@example.com',
      '',
      'EXPERIENCE',
      'Jul 2023 – Present',
      'Staff Engineer — Acme Corp',
      '• Led the component platform team across four product surfaces.',
      '',
      'Jun 2019 – Dec 2022',
      'Senior Engineer — Globex',
      '• Built the design system from scratch.',
    ].join('\n');
    const out = parseUploadedResumeText(text, blank);
    expect(out.experience.length).toBe(2);
    expect(out.experience[0].duration).toMatch(/Jul 2023/);
    expect(out.experience[1].company ?? '').toMatch(/Globex/i);
    expect(out.experience[1].highlights?.[0] ?? '').toMatch(/design system/i);
  });
});
