import { describe, expect, it } from 'vitest';
// @ts-expect-error no types for the .mjs module
import { parseSalaryText } from './normalize.mjs';

describe('parseSalaryText pay-period honesty (locked matrix)', () => {
  // a period misread is a 12x error in the inventory, and the inventory feeds
  // the market salary signal the negotiation advice is benchmarked against —
  // these rows are the failure modes, not stylistic preferences
  it('monthly k-figures annualize — €5k-6k/month is 60k-72k annual', () => {
    expect(parseSalaryText('€5k-6k per month')).toEqual({ min: 60000, max: 72000 });
    expect(parseSalaryText('€2k-3k monthly')).toEqual({ min: 24000, max: 36000 });
    expect(parseSalaryText('£4k-5k per month')).toEqual({ min: 48000, max: 60000 });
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

  it('LPA path untouched — indian conventions read first', () => {
    const r = parseSalaryText('12-18 LPA');
    expect(r?.min).toBe(1200000);
    expect(r?.max).toBe(1800000);
    expect(r?.currency).toBe('INR');
  });
});
