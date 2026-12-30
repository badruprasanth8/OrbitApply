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

  it('drops education rows misfiled as experience but keeps real education-sector titles', () => {
    const mixed = {
      experience: [
        { role: 'Ausbildung — Bachelor of Arts Personalmanagement', company: 'Hochschule Berlin', duration: '2014 – 2017', highlights: [] },
        { role: 'Education Program Manager', company: 'EdTech Corp', duration: '2020 – Present', highlights: [] },
        { role: 'HR Generalist', company: 'Dell', duration: '2018 – 2020', highlights: [] },
      ],
    };
    const out = reconcileExperienceSpine(mixed, SHANMATHI_LAYOUT);
    const roles = out.experience.map((e) => e.role);
    expect(roles).not.toContain('Ausbildung — Bachelor of Arts Personalmanagement');
    expect(roles).toContain('Education Program Manager');
    expect(roles).toContain('HR Generalist');
  });

it('thin single-role resumes rescue from one spine anchor when the model omits experience (#154)', () => {
  // exact corpus failure: qwen-class models omit the experience key entirely
  // on sparse input — schema-compliance failure, nothing to reconcile. one
  // date anchor is enough deterministic evidence to rebuild the role.
  const thin = [
    'John Smith',
    'john@test.com',
    'EXPERIENCE',
    'HR Generalist — Dell Technologies',
    'Jan 2022 - Present',
    '- Benefits administration',
  ].join('\n');
  expect(segmentExperienceSpine(thin).length).toBe(1);
  const out = reconcileExperienceSpine({}, thin);
  expect(out.rescued).toBe(true);
  expect(out.experience.length).toBe(1);
  expect(out.experience[0].role).toBe('HR Generalist');
  expect(out.experience[0].company).toBe('Dell Technologies');
  // correct model output is never overwritten by the single-anchor rescue
  const good = { experience: [{ role: 'HR Generalist', company: 'Dell Technologies', duration: 'Jan 2022 - Present', highlights: [] }] };
  const untouched = reconcileExperienceSpine(good, thin);
  expect(untouched.experience).toBe(good.experience);
});

it('section headers never become roles — production regression dec-30', () => {
  // production v1.1.28: 'EXPERIENCE' directly above the role line was picked
  // as the role; the real role line demoted into the company field.
  const text = [
    'Priya Sharma',
    'Bengaluru, India | priya@example.com | +91 98765 43210',
    '',
    'EXPERIENCE',
    'HR Operations Manager — Flipkart, Bengaluru',
    'Jan 2021 - Present',
    '- Led HR operations for 2000+ employees',
    '',
    'HR Executive — Wipro, Bengaluru',
    'Mar 2018 - Dec 2020',
    '- Payroll and compliance',
    '',
    'SKILLS',
    'HRIS, Payroll, Onboarding',
  ].join('\n');
  const llm = {
    experience: [
      { role: 'EXPERIENCE', company: 'HR Operations Manager — Flipkart, Bengaluru', duration: '', highlights: [] },
      { role: 'HR Executive', company: 'Wipro', duration: '', highlights: [] },
    ],
  };
  const out = reconcileExperienceSpine(llm, text);
  const roles = out.experience.map((e: any) => e.role);
  expect(roles).not.toContain('EXPERIENCE');
  expect(roles.some((r: string) => /HR Operations Manager/.test(r))).toBe(true);
  expect(roles.some((r: string) => /SKILLS/i.test(r))).toBe(false);
});

});
