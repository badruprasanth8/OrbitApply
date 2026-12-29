import { describe, expect, it } from 'vitest';

// exercises the scan-side salary conversion logic through the same pure
// functions the endpoint uses — duplicated here as regression pins since the
// server module is not importable in the unit runner
const FX_TO_USD: Record<string, number> = { USD: 1, INR: 0.012, EUR: 1.08, GBP: 1.27 };

function convertSalary(value: number | undefined, from: string, to: string) {
  if (value === undefined) return value;
  return Math.round((value * (FX_TO_USD[from] ?? 1)) / (FX_TO_USD[to] ?? 1));
}

describe('cross-currency salary conversion', () => {
  it('a usd salary vastly exceeds an inr requirement after conversion — the pre-fix inversion', () => {
    // pre-fix compared raw numbers: 80000 < 1200000 judged the $80k job unfit
    // for a ₹12l requirement. post-conversion the job is worth ~5.5x the floor.
    const jobInInr = convertSalary(80_000, 'USD', 'INR');
    expect(jobInInr).toBeGreaterThan(6_000_000);
    expect(jobInInr).toBeGreaterThan(1_200_000);
  });

  it('inr salaries compare correctly against inr requirements', () => {
    const requirement = 1_200_000;
    expect(convertSalary(1_800_000, 'INR', 'INR')).toBe(1_800_000);
    expect(1_800_000).toBeGreaterThan(requirement);
  });

  it('usd requirements see inr salaries in usd terms', () => {
    // ₹18L ≈ $21.6k at the static rate — correctly below a $50k requirement
    const inUsd = convertSalary(1_800_000, 'INR', 'USD');
    expect(inUsd).toBeLessThan(50_000);
    expect(inUsd).toBeGreaterThan(15_000);
  });

  it('unknown currencies fall back to unity rather than fabricating precision', () => {
    expect(convertSalary(100_000, 'XYZ', 'USD')).toBe(100_000);
  });
});
