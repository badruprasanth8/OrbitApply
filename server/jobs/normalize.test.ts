import { describe, expect, it } from 'vitest';
// @ts-expect-error no types for the .mjs module
import { parseSalaryText } from './normalize.mjs';

describe('parseSalaryText pay-period honesty (locked matrix)', () => {
  // a period misread is a 12x error in the inventory, and the inventory feeds
  // the market salary signal the negotiation advice is benchmarked against —
  // these rows are the failure modes, not stylistic preferences
  it('monthly k-figures annualize — €5k-6k/month is 60k-72k annual', () => {
    expect(parseSalaryText('€5k-6k per month')).toEqual({ min: 60000, max: 72000, currency: 'EUR' });
    expect(parseSalaryText('€2k-3k monthly')).toEqual({ min: 24000, max: 36000, currency: 'EUR' });
    expect(parseSalaryText('£4k-5k per month')).toEqual({ min: 48000, max: 60000, currency: 'GBP' });
  });

  it('single-digit k figures parse at all — the EU monthly norm', () => {
    // '\d{2,3}' demanded two digits once; '5k' silently fell to title estimates
    const r = parseSalaryText('€5k-6k per month');
    expect(r).not.toBeNull();
  });

  it('annual figures pass through unscaled, explicit or unmarked', () => {
    expect(parseSalaryText('$80k-$95k')).toEqual({ min: 80000, max: 95000 });
    expect(parseSalaryText('$90k-$100k per annum')).toEqual({ min: 90000, max: 100000 });
    expect(parseSalaryText('$110k - $130k yearly')).toEqual({ min: 110000, max: 130000 });
  });

  it('range without the first k still parses', () => {
    expect(parseSalaryText('$80-95k')).toEqual({ min: 80000, max: 95000 });
  });

  it('bonus periods never distort the base range in either direction', () => {
    // monthly bonus must not scale an annual base; annual bonus must not
    // suppress a monthly base — comp-structure words bound the clause
    expect(parseSalaryText('€50k-60k plus monthly bonus')).toEqual({ min: 50000, max: 60000, currency: 'EUR' });
    expect(parseSalaryText('€4k-5k/month base; annual bonus')).toEqual({ min: 48000, max: 60000, currency: 'EUR' });
    expect(parseSalaryText('$80k-$95k with quarterly bonus')).toEqual({ min: 80000, max: 95000 });
  });

  it('currency is preserved — euro and pound never become dollars', () => {
    expect(parseSalaryText('€5k-6k per month')?.currency).toBe('EUR');
    expect(parseSalaryText('£4k-5k per month')?.currency).toBe('GBP');
  });

  it('slash-period forms annualize — /week x52', () => {
    expect(parseSalaryText('$2k-3k/week')).toEqual({ min: 104000, max: 156000 });
  });

  it('labels before the range count — postings lead with the period', () => {
    expect(parseSalaryText('monthly salary: €5k-6k')).toEqual({ min: 60000, max: 72000, currency: 'EUR' });
  });

  it('decimal k figures parse exactly — 4.5k is not 5k', () => {
    expect(parseSalaryText('€4.5k-€6k per month')).toEqual({ min: 54000, max: 72000, currency: 'EUR' });
  });

  it('payday schedules never rescale — paid monthly in parens is not the rate', () => {
    expect(parseSalaryText('€60k-75k annual base (paid monthly)')).toEqual({ min: 60000, max: 75000, currency: 'EUR' });
  });

  it('bonus clauses never leak backward into the base range', () => {
    expect(parseSalaryText('monthly bonus. $1k-2k per week')).toEqual({ min: 52000, max: 104000 });
  });

  it('before/after windows never join into phantom constructions', () => {
    // 'you will be paid' before + 'monthly' after is a monthly RATE —
    // joining the windows would manufacture 'paid monthly' and strip it
    expect(parseSalaryText('You will be paid €5k-€6k monthly')).toEqual({ min: 60000, max: 72000, currency: 'EUR' });
  });

  it('annual salary review is HR process prose, not the rate', () => {
    expect(parseSalaryText('€5k-6k monthly. annual salary review cycle')).toEqual({ min: 60000, max: 72000, currency: 'EUR' });
  });

  it('payable-monthly schedule forms never rescale annual ranges', () => {
    expect(parseSalaryText('$80k-95k annual, payable monthly')).toEqual({ min: 80000, max: 95000 });
  });

  it('abbreviations never cut a label from its range', () => {
    expect(parseSalaryText('monthly salary approx. €5k-6k')).toEqual({ min: 60000, max: 72000, currency: 'EUR' });
  });

  it('comp-structure words bound the before-direction too', () => {
    expect(parseSalaryText('monthly bonus plus base salary $80k-95k')).toEqual({ min: 80000, max: 95000 });
  });

  it('with-benefits tails never cut the salary label', () => {
    // 'with' is not a comp-structure boundary — 'with benefits' is packaging
    expect(parseSalaryText('Monthly salary with benefits: €5k-6k')).toEqual({ min: 60000, max: 72000, currency: 'EUR' });
    expect(parseSalaryText('$80k-$95k with quarterly bonus')).toEqual({ min: 80000, max: 95000 });
  });

  it('comp phrases cut at their start — cadence words never bleed into base pay', () => {
    expect(parseSalaryText('$80k-$95k with monthly bonus')).toEqual({ min: 80000, max: 95000 });
    expect(parseSalaryText('Monthly travel allowance with base salary $80k-$95k')).toEqual({ min: 80000, max: 95000 });
    expect(parseSalaryText('€50k-60k plus monthly bonus')).toEqual({ min: 50000, max: 60000, currency: 'EUR' });
  });

  it('comp phrases are excised as a unit — cadence never bleeds into base pay', () => {
    expect(parseSalaryText('With monthly bonus, base salary: $80k-$95k')).toEqual({ min: 80000, max: 95000 });
    expect(parseSalaryText('$80k-$95k annual plus monthly equity grants')).toEqual({ min: 80000, max: 95000 });
    expect(parseSalaryText('monthly stipend plus base salary $80k-95k')).toEqual({ min: 80000, max: 95000 });
    expect(parseSalaryText('$80k-$95k monthly bonus with commission')).toEqual({ min: 80000, max: 95000 });
    expect(parseSalaryText('€5k-6k per month plus annual bonus')).toEqual({ min: 60000, max: 72000, currency: 'EUR' });
  });

  it('installment schedules are payday prose, never pay periods', () => {
    expect(parseSalaryText('Paid in monthly installments (plus bonus), $80k-95k')).toEqual({ min: 80000, max: 95000 });
    expect(parseSalaryText('$80k-95k, payable in monthly installments')).toEqual({ min: 80000, max: 95000 });
  });

  it('LPA path untouched — indian conventions read first', () => {
    const r = parseSalaryText('12-18 LPA');
    expect(r?.min).toBe(1200000);
    expect(r?.max).toBe(1800000);
    expect(r?.currency).toBe('INR');
  });
});
