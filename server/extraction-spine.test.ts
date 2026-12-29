import { describe, it, expect } from 'vitest';
import { segmentExperienceSpine, reconcileExperienceSpine } from './index.mjs';

const SHANMATHI_LAYOUT = `SHANMATHI M
HR Professional
SUMMARY
Experienced HR professional with background in operations.
EXPERIENCE
HR Specialist II
Teva Pharmaceuticals
Jul 2023 – Present
Managed employee lifecycle operations for 200+ staff.
HR Admin / Operations Analyst
EXL Services
Jan 2021 – Jun 2023
Coordinated onboarding for new hires.
EDUCATION
Bachelor of Commerce
Anna University
2016 – 2019`;

describe('extraction spine (#137)', () => {
  it('segments distinct employers at date anchors, excluding education', () => {
    const segs = segmentExperienceSpine(SHANMATHI_LAYOUT);
    expect(segs.length).toBe(2);
  });

  it('education-only dates produce no spine', () => {
    const edu = `John Smith
SUMMARY
Graduate.
EDUCATION
Bachelor of Technology
Anna University
2016 – 2020
Master of Science
MIT
2020 – 2022`;
    expect(segmentExperienceSpine(edu).length).toBe(0);
  });

  it('rebuilds roles when the model merged employers the spine separates', () => {
    // exactly the production failure: qwen returned ONE merged object for two employers
    const mergedLlm = {
      experience: [{ role: 'HR Specialist', company: '', duration: '', highlights: ['managed operations'] }],
    };
    const out = reconcileExperienceSpine(mergedLlm, SHANMATHI_LAYOUT);
    expect(out.rescued).toBe(true);
    expect(out.experience.length).toBe(2);
    const companies = out.experience.map((e) => e.company);
    expect(companies).toContain('Teva Pharmaceuticals');
    expect(companies).toContain('EXL Services');
  });

  it('leaves model output alone when the model separated roles correctly', () => {
    const goodLlm = {
      experience: [
        { role: 'HR Specialist II', company: 'Teva Pharmaceuticals', duration: 'Jul 2023 – Present', highlights: [] },
        { role: 'HR Admin', company: 'EXL Services', duration: 'Jan 2021 – Jun 2023', highlights: [] },
      ],
    };
    const out = reconcileExperienceSpine(goodLlm, SHANMATHI_LAYOUT);
    expect(out.rescued).toBe(false);
    expect(out.experience).toBe(goodLlm.experience);
  });
});
