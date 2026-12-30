import { describe, expect, it } from 'vitest';
// @ts-expect-error no types for the .mjs module
import { draftScreeningReply, analyzeOfferCtc, sanitizeMarketSalary } from './copilotGenerators.mjs';

const PROFILE = {
  fullName: 'Shanmathi Murali', location: 'Bengaluru', minSalary: 900000, yearsExperience: 5,
  skills: ['hr operations', 'successfactors'],
  experience: [{ role: 'HR Operations Specialist', company: 'TechCorp', duration: '2021 - Present', highlights: ['managed employee lifecycle administration across india and apac markets'] }],
};
const RECRUITER = 'Are you currently based in Bengaluru? The role requires working from the office 3 days per week. What are your current salary expectations? Do you have previous experience supporting HR operations across APAC markets? Would you be open to a brief introductory call?';

describe('draftScreeningReply (#213)', () => {
  it('grounds location, salary and experience in profile facts', () => {
    const out = draftScreeningReply(PROFILE, RECRUITER);
    expect(out).toContain('based in Bengaluru');
    expect(out).toContain('LPA');
    expect(out).toContain('TechCorp');
    expect(out).toContain('apac');
  });

  it('flags gaps instead of fabricating — the anti-rejection premise', () => {
    const thin = { fullName: 'X', skills: [], experience: [] };
    const out = draftScreeningReply(thin, 'Do you have experience with kubernetes clusters?');
    expect(out).toContain('NO evidence');
    expect(out).not.toContain('Yes — at');
  });

  it('bracket-fills facts only the user knows instead of guessing', () => {
    const out = draftScreeningReply(PROFILE, 'What is your notice period? Are you open to a quick call?');
    expect(out).toContain('[your notice period');
    expect(out).toContain('[2-3 time slots');
  });

  it('asks for the recruiter message when nothing is detectable', () => {
    expect(draftScreeningReply(PROFILE, 'hi')).toContain('Paste the recruiter');
  });
});

describe('analyzeOfferCtc offer parsing (#238 — adversarial matrix, locked)', () => {
  // every row is a failure mode the review loop actually caught; if parsing
  // regresses the negotiation advice becomes wrong by multiples, not percents
  const EUR = { count: 8, median: 95000, low: 80000, high: 110000, currency: 'EUR' };
  const run = (msg, market = EUR) => analyzeOfferCtc({}, msg, market);

  it('monthly rates annualize — €5k/month is €60k, not €5k', () => {
    const mkt = { count: 8, median: 55000, low: 45000, high: 70000, currency: 'EUR' };
    expect(run('they offer €5k per month', mkt)).toContain('inside your market');
  });

  it('biweekly is x26 not x52 — weekly is a substring of biweekly', () => {
    expect(run('€2.5k biweekly')).toContain('BELOW');
  });

  it('payday prose never rescales an annual rate', () => {
    expect(run('€90k per annum, paid biweekly')).toContain('inside your market');
  });

  it('part-time hourly uses the stated workweek, not 2080', () => {
    expect(run('60 euros per hour for a 20-hour workweek')).toContain('BELOW');
  });

  it('full-time hourly default still applies when unstated', () => {
    expect(run('60 euros per hour')).toContain('ABOVE');
  });

  it('cross-currency offers honestly refuse the comparison', () => {
    const inr = { count: 8, median: 2000000, low: 1600000, high: 2400000, currency: 'INR' };
    expect(run('they offered $120k', inr)).toContain('will not compare across currencies');
  });

  it('LPA figures read as annual INR', () => {
    const inr = { count: 8, median: 2000000, low: 1600000, high: 2400000, currency: 'INR' };
    expect(run('they offered 18 LPA fixed', inr)).toContain('inside your market');
  });

  it('period-before-amount — monthly salary €8k is €96k annual', () => {
    expect(run('monthly salary €8k')).toContain('inside your market');
  });

  it('annual review prose never suppresses an explicit monthly rate', () => {
    // '€8k/month with an annual review' — /month is the rate, 'annual review'
    // is HR prose; bare 'annual' is not a pay-period marker
    expect(run('€8k/month with an annual review')).toContain('inside your market');
  });

  it('payday schedules never rescale the rate — paid monthly is not monthly pay', () => {
    expect(run('€96k annual salary, paid monthly')).toContain('inside your market');
  });

  it('contract length is not a pay period — for a year is duration, not rate', () => {
    expect(run('€8k/month for a year')).toContain('inside your market');
  });

  it('periods never leak across clause boundaries between amounts', () => {
    // the bonus's yearly period must not reach the base — clause scoping
    expect(run('€2k per year bonus + €8k/month base')).toContain('inside your market');
  });

  it('multiline pasted offers keep their periods — newline is not a clause end', () => {
    expect(run('monthly salary\n€8k')).toContain('inside your market');
  });

  it('rate labels are not payday schedules — gross pay monthly is the rate', () => {
    expect(run('Gross pay monthly: €8k')).toContain('inside your market');
  });

  it('installment schedules are not rates — a year tightly attached is annual', () => {
    expect(run('€96k a year in monthly installments')).toContain('inside your market');
  });

  it('year-end bonus prose is not an annual rate', () => {
    expect(run('€8k/month with a year-end bonus')).toContain('inside your market');
  });

  it('periods never leak across lines in pasted multiline offers', () => {
    expect(run('base €90k\nmonthly allowance €1k')).toContain('inside your market');
  });

  it('pronoun-subject pay constructions are schedules, not rates', () => {
    // 'we pay monthly' is payday prose; 'gross pay monthly' stays a label —
    // the pronoun subject is the decidable separation
    expect(run('€96k base salary and we pay monthly')).toContain('inside your market');
  });

  it('period words modifying salary nouns are rates, not schedules', () => {
    // 'we pay monthly salaries of X' — monthly modifies the noun
    expect(run('We pay monthly salaries of €8k')).toContain('inside your market');
  });

  it('the parsed figure is stated transparently — misparse is user-correctable', () => {
    expect(run('they offer €90k')).toContain('Reading your offer as');
  });

  it('malformed market signals degrade to no-signal, never gospel', () => {
    expect(sanitizeMarketSalary({ count: 99, median: 1, low: 5, high: 2, currency: 'xx' })).toBeNull();
    expect(sanitizeMarketSalary({ count: 8, median: 95000, low: 80000, high: 110000, currency: 'EUR' })?.median).toBe(95000);
    expect(sanitizeMarketSalary(null)).toBeNull();
    expect(sanitizeMarketSalary('garbage')).toBeNull();
  });
});
