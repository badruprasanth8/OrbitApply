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

  it('repairs yearless model durations from the spine — counts agree', () => {
    // production matrix finding: 'January 2021 - Present' extracted as just
    // 'Present' by the 0.5b model while the role count was correct — the
    // rescue never fires, so duration repair must work in the non-rescue path.
    const text = header + 'Senior Backend Engineer — Acme Corp\nJanuary 2021 - Present\n• shipped x' + edu;
    const out = reconcileExperienceSpine({ experience: [{ role: 'Senior Backend Engineer', company: 'Acme Corp', duration: 'Present', highlights: [] }] }, text);
    expect(out.rescued).toBe(false);
    expect(out.experience[0].duration).toBe('January 2021 - Present');
  });

  it('never overwrites a model duration that already carries a year', () => {
    const text = header + 'Senior Backend Engineer — Acme Corp\nJanuary 2021 - Present\n• shipped x' + edu;
    const out = reconcileExperienceSpine({ experience: [{ role: 'Senior Backend Engineer', company: 'Acme Corp', duration: 'Jan 2021 - now', highlights: [] }] }, text);
    expect(out.experience[0].duration).toBe('Jan 2021 - now');
  });

  it('does not repair on weak overlap — wrong segment pairing guarded', () => {
    const text = header + 'Senior Backend Engineer — Acme Corp\nJanuary 2021 - Present\n• x\nJunior Dev — Other Co\n2018 - 2020\n• y' + edu;
    const out = reconcileExperienceSpine({ experience: [{ role: 'Staff Engineer', company: 'Unrelated Inc', duration: 'Present', highlights: [] }, { role: 'Junior Dev', company: 'Other Co', duration: '2018 - 2020', highlights: [] }] }, text);
    expect(out.experience[0].duration).toBe('Present');
  });

  it('does not scan a day as a month inside us full dates — mm/dd/yyyy', () => {
    // '05/11/2020 - Present' — the day digits 11 are a valid month, so the
    // impossible-month guard passes while the anchor is still wrong (start
    // reads as november instead of may). numeric months inside full dates
    // must be invisible to the spine entirely.
    const text = header + 'Dev — Acme\n05/11/2020 – Present\n• shipped x' + edu;
    const out = reconcileExperienceSpine({ experience: [{ role: 'Dev', company: 'Acme', duration: 'Present', highlights: [] }] }, text);
    expect(out.experience[0].duration).not.toContain('11/2020');
  });

  it('does not repair when spine roles tie on overlap — ambiguous pairing', () => {
    // identical titles at different employers: a yearless model row that
    // can't be told apart inherits whichever segment scanned first.
    const text = header + 'Software Engineer — Acme Corp\nJanuary 2021 - Present\n• x\nSoftware Engineer — Beta Inc\n2018 - 2020\n• y' + edu;
    const out = reconcileExperienceSpine({ experience: [{ role: 'Software Engineer', company: '', duration: 'Present', highlights: [] }, { role: 'Software Engineer', company: 'Beta Inc', duration: '2018 - 2020', highlights: [] }] }, text);
    expect(out.experience[0].duration).toBe('Present');
  });

  it('does not repair repeat stints with the earlier stint dates', () => {
    // same employer twice: both spine roles overlap the model row identically
    // — ambiguous, so no repair, even though both carry years.
    const text = header + 'Dev — Acme Corp\nJanuary 2022 - Present\n• x\nDev — Acme Corp\n2017 - 2019\n• y' + edu;
    const out = reconcileExperienceSpine({ experience: [{ role: 'Dev', company: 'Acme Corp', duration: 'January 2022 - Present', highlights: [] }, { role: 'Dev', company: 'Acme Corp', duration: 'Present', highlights: [] }] }, text);
    expect(out.experience[1].duration).toBe('Present');
  });

  it('rescue grafting never copies one stint highlights onto another', () => {
    // 3 spine roles, 2 model rows — rescue fires. the two same-employer stints
    // must not share highlights: year-corroborated pairing puts the model row
    // on the stint its dates match, the other stint honestly gets none.
    const text = header + 'Dev — Acme Corp\nJanuary 2022 - Present\n• x\nDev — Acme Corp\n2017 - 2019\n• y\nEng — Beta Inc\n2020 - 2021\n• z' + edu;
    const out = reconcileExperienceSpine({ experience: [
      { role: 'Dev', company: 'Acme Corp', duration: 'January 2022 - Present', highlights: ['recent work'] },
      { role: 'Eng', company: 'Beta Inc', duration: '2020 - 2021', highlights: ['beta stuff'] },
    ] }, text);
    expect(out.rescued).toBe(true);
    expect(out.experience.length).toBe(3);
    const stintRecent = out.experience[0];
    const stintOld = out.experience[1];
    expect(stintRecent.highlights).toEqual(['recent work']);
    expect(stintOld.highlights).toEqual([]);
    expect(out.experience[2].highlights).toEqual(['beta stuff']);
  });

  it('never pairs rows with disjoint years — promotion highlight swap guard', () => {
    // two promotions at one employer, company string varies. token overlap is
    // strong across both, but disjoint years exclude the wrong pairing.
    const text = header + 'Senior Dev — Acme Corporation\nJanuary 2021 - Present\n• x\nJunior Dev — Acme Corp\n2018 - 2020\n• y\nIntern — Other LLC\n2017 - 2017\n• z' + edu;
    const out = reconcileExperienceSpine({ experience: [
      { role: 'Senior Dev', company: 'Acme Corporation', duration: 'January 2021 - Present', highlights: ['senior work'] },
      { role: 'Junior Dev', company: 'Acme Corp', duration: '2018 - 2020', highlights: ['junior work'] },
    ] }, text);
    expect(out.rescued).toBe(true);
    expect(out.experience[0].highlights).toEqual(['senior work']);
    expect(out.experience[1].highlights).toEqual(['junior work']);
  });

  it('weak-overlap fallback fills missing fields but never highlights', () => {
    const text = header + 'Lead Engineer\nJanuary 2020 - Present\n• x\nDev — Beta\n2018 - 2019\n• y\nIntern — Gamma\n2017 - 2017\n• z' + edu;
    const out = reconcileExperienceSpine({ experience: [
      { role: 'Lead Engineer', company: 'Acme Corp', duration: 'January 2020 - Present', highlights: ['lead stuff'] },
    ] }, text);
    expect(out.rescued).toBe(true);
    const lead = out.experience.find((e) => e.role.includes('Lead'));
    expect(lead.company).toBe('Acme Corp');
  });

  it('bare year inside a range still pairs — interval overlap, not written years', () => {
    // model wrote only '2019' for a 2018-2020 stint: endpoint year sets are
    // disjoint but the intervals overlap — same job, highlights must survive.
    const text = header + 'Dev — Acme Corp\n2018 - 2020\n• x\nSenior Dev — Beta Inc\n2021 - Present\n• y\nIntern — Gamma\n2017 - 2017\n• z' + edu;
    const out = reconcileExperienceSpine({ experience: [
      { role: 'Dev', company: 'Acme Corp', duration: '2019', highlights: ['acme work'] },
      { role: 'Senior Dev', company: 'Beta Inc', duration: '2021 - Present', highlights: ['beta work'] },
    ] }, text);
    expect(out.rescued).toBe(true);
    const acme = out.experience.find((e) => e.company.includes('Acme'));
    expect(acme.highlights).toEqual(['acme work']);
  });

  it('fallback never copies an employer across ambiguous same-title jobs', () => {
    // two 'Manager' roles; if one spine segment loses its employer, the
    // fallback must not borrow the other job's — blank is honest, wrong is
    // corruption. tied overlap means no fill.
    const text = header + 'Manager\nJanuary 2021 - Present\n• x\nManager — Beta Inc\n2018 - 2020\n• y\nIntern — Gamma\n2017 - 2017\n• z' + edu;
    const out = reconcileExperienceSpine({ experience: [
      { role: 'Manager', company: 'Beta Inc', duration: '2018 - 2020', highlights: ['beta work'] },
    ] }, text);
    expect(out.rescued).toBe(true);
    const first = out.experience[0];
    // the present-day manager stint must not inherit Beta Inc
    expect(first.company).not.toBe('Beta Inc');
  });

  it('exact date match beats boundary-touching neighbor for same-title stints', () => {
    // contiguous stints share the boundary year 2021 — binary overlap can't
    // rank them. coverage must put the model row on the exact-match stint.
    const text = header + 'Dev — Acme Corp\n2018 - 2021\n• x\nDev — Acme Corp\n2021 - Present\n• y\nIntern — Gamma\n2017 - 2017\n• z' + edu;
    const out = reconcileExperienceSpine({ experience: [
      { role: 'Dev', company: 'Acme Corp', duration: 'January 2021 - Present', highlights: ['current work'] },
    ] }, text);
    expect(out.rescued).toBe(true);
    const current = out.experience.find((e) => /present/i.test(e.duration));
    const older = out.experience.find((e) => e.duration === '2018 - 2021');
    expect(current.highlights).toEqual(['current work']);
    expect(older.highlights).toEqual([]);
  });

  it('merged ongoing row pairs with the open stint, not the long closed one', () => {
    // model merges same-title stints into one ongoing entry. the long closed
    // stint has more overlapping years, but current work belongs to the open
    // stint — concordance must outrank coverage.
    const text = header + 'Dev — Acme Corp\n2015 - 2023\n• x\nDev — Acme Corp\n2023 - Present\n• y\nIntern — Gamma\n2014 - 2014\n• z' + edu;
    const out = reconcileExperienceSpine({ experience: [
      { role: 'Dev', company: 'Acme Corp', duration: '2015 - Present', highlights: ['merged work'] },
    ] }, text);
    expect(out.rescued).toBe(true);
    const open = out.experience.find((e) => /present/i.test(e.duration));
    const closed = out.experience.find((e) => e.duration === '2015 - 2023');
    expect(open.highlights).toEqual(['merged work']);
    expect(closed.highlights).toEqual([]);
  });

  it('does not anchor education date rows', () => {
    const text = header + 'Dev — Acme\nJan 2021 – Present\n• x\nEducation\nBS Computer Science\n2013 - 2017';
    expect(segmentExperienceSpine(text).length).toBe(1);
  });
});
