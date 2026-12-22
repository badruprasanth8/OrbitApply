import { describe, it, expect } from 'vitest';
import { parseUploadedResumeText } from './resumeParser';
import { EMPTY_PROFILE } from '../data/defaults';

const HR_RESUME = `SHANMATHI M
aram010522 @gmail.com
Bengaluru, Karnataka, India
+91 8220421005
Professional Summary
Highly meticulous HR Operations Specialist with MBA in HR & Finance and over 4 years of experience executing end-to-end Hire-to-Retire workflows.
Professional Experience
07/2023 – Present
HR Specialist II
Teva Pharmaceuticals
\u2022 System & Lifecycle Ownership: Execute and manage end-to-end Hire-to-Retire (H2R) transaction workflows within global HRIS platforms
\u2022 Data Integrity: run routine data audit routines across SAP SuccessFactors and RAMCO ecosystems
\u2022 Payroll coordination: align operational transactions with payroll inputs and compliance audits
`;

describe('parseUploadedResumeText — HR resume extraction (QA-22 regression)', () => {
  const out = parseUploadedResumeText(HR_RESUME, { ...EMPTY_PROFILE });

  it('normalizes PDF glyph-spacing artifacts in emails', () => {
    expect(out.email).toBe('aram010522@gmail.com');
  });

  it('extracts "City, State, Country" location lines', () => {
    expect(out.location).toBe('Bengaluru, Karnataka, India');
  });

  it('extracts Indian phone numbers with +91 prefix', () => {
    expect(out.phone).toContain('+91');
    expect(out.phone).toContain('8220421005');
  });

  it('extracts the candidate name from the first line', () => {
    expect(out.fullName).toBe('SHANMATHI M');
  });

  it('matches HR domain skills that the tech-only vocabulary missed', () => {
    const lower = out.skills.map((s) => s.toLowerCase());
    for (const needle of ['payroll', 'hris', 'sap successfactors', 'ramco', 'hire-to-retire']) {
      expect(lower).toContain(needle);
    }
  });

  it('parses unicode-bullet highlights into experience', () => {
    expect(out.experience.length).toBeGreaterThan(0);
    const all = out.experience.flatMap((e) => e.highlights).join(' ');
    expect(all).toContain('Hire-to-Retire');
  });
});
