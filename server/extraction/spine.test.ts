import { describe, it, expect } from 'vitest';
import { segmentExperienceSpine, reconcileExperienceSpine } from './spine.mjs';

// regression matrix for the date-anchored extraction spine — every format
// here was either production-validated or review-caught. the spine is the
// deterministic defense against small-model segmentation failures; a regex
// regression here silently corrupts user profiles.

const header = 'A Person\na@example.com\nExperience\n';
const edu = '\nEducation\nBS — University, 2017';

describe('spine date anchoring', () => {
  it('anchors named-month ranges', () => {
    const text = header + 'Dev — Acme\nJan 2021 – Present\n• shipped x' + edu;
    expect(segmentExperienceSpine(text).length).toBe(1);
  });

  it('anchors bare-year ranges', () => {
    const text = header + 'Dev — Acme\n2021 - Present\n• shipped x' + edu;
    expect(segmentExperienceSpine(text).length).toBe(1);
  });

  it('anchors mm/yyyy numeric ranges incl. numeric end-dates', () => {
    const text = header + 'Lead DS — Fractal\n03/2022 - Present\n• x\nDS — Mu Sigma\n07/2019 - 02/2022\n• y' + edu;
    expect(segmentExperienceSpine(text).length).toBe(2);
  });

  it('anchors year-first numeric ranges (east-asian standard)', () => {
    const text = header + 'Senior Engineer — Alibaba\n2021/03 - Present\n• x\nEngineer — Tencent\n2018/06 - 2021/02\n• y' + edu;
    expect(segmentExperienceSpine(text).length).toBe(2);
  });

  it('captures oct-dec end months in full — alternation-order regression', () => {
    const text = header + 'Senior Engineer — Alibaba, Hangzhou\n2021/03 - 2023/10\n• x\nEngineer — Tencent, Shenzhen\n2018/06 - 2021/02\n• y' + edu;
    const out = reconcileExperienceSpine({ experience: [{ role: 'merged', company: '', duration: '', highlights: [] }] }, text);
    expect(out.rescued).toBe(true);
    expect(out.experience[0].duration).toBe('2021/03 - 2023/10');
  });

  it('does not scan impossible months from us full dates', () => {
    // 05/15/2020 — '15/2020' must never read as month 15
    const text = header + 'Dev — Acme\n05/15/2020 – Present\n• shipped x' + edu;
    const segs = segmentExperienceSpine(text);
    if (segs.length === 1) {
      const out = reconcileExperienceSpine({ experience: [] }, text);
      expect(out.experience[0]?.duration ?? '').not.toContain('15/2020');
    }
  });

  it('does not anchor typographic-bullet highlight lines', () => {
    const text = header + 'Senior Dev — Acme\nJan 2019 - Present\n• Grew revenue 2018-2020 by 40%\n• Other work' + edu;
    expect(segmentExperienceSpine(text).length).toBe(1);
  });

  it('anchors german named months', () => {
    const text = 'Hans Müller\nh@example.de\nBerufserfahrung\nSoftwareentwickler — Siemens AG\nMärz 2020 – heute\n• x\nJunior Entwickler — SAP\nJuni 2017 – Februar 2020\n• y\nAusbildung\nInformatik — TU Berlin';
    expect(segmentExperienceSpine(text).length).toBe(2);
  });

  it('does not anchor education date rows', () => {
    const text = header + 'Dev — Acme\nJan 2021 – Present\n• x\nEducation\nBS Computer Science\n2013 - 2017';
    expect(segmentExperienceSpine(text).length).toBe(1);
  });
});
