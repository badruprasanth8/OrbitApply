import { describe, expect, it } from 'vitest';
import { formatSalaryFigure, formatSalaryRange, normalizeCurrency } from './format';

describe('locale-aware salary formatting', () => {
  it('formats INR in lakh style', () => {
    expect(formatSalaryFigure(1200000, 'INR')).toBe('₹12L');
    expect(formatSalaryFigure(650000, 'INR')).toBe('₹6.5L');
    expect(formatSalaryFigure(1800000, 'INR')).toBe('₹18L');
  });

  it('formats sub-lakh INR with indian digit grouping', () => {
    expect(formatSalaryFigure(85000, 'INR')).toBe('₹85,000');
  });

  it('keeps western k notation for usd/eur/gbp', () => {
    expect(formatSalaryFigure(120000, 'USD')).toBe('$120k');
    expect(formatSalaryFigure(95000, 'EUR')).toBe('€95k');
    expect(formatSalaryFigure(80000, 'GBP')).toBe('£80k');
  });

  it('ranges respect the currency end to end', () => {
    expect(formatSalaryRange(1200000, 1800000, 'N/A', 'INR')).toBe('₹12L–₹18L');
    expect(formatSalaryRange(120000, 150000, 'N/A', 'USD')).toBe('$120k–$150k');
    expect(formatSalaryRange(undefined, undefined, 'Salary N/A', 'INR')).toBe('Salary N/A');
  });

  it('normalizeCurrency falls back to USD for unknown or missing values', () => {
    expect(normalizeCurrency('INR')).toBe('INR');
    expect(normalizeCurrency('inr')).toBe('INR');
    expect(normalizeCurrency('XYZ')).toBe('USD');
    expect(normalizeCurrency(undefined)).toBe('USD');
    expect(normalizeCurrency('')).toBe('USD');
  });

  it('defaults to USD formatting when no currency is given — backward compatible', () => {
    expect(formatSalaryRange(120000, 150000, 'N/A')).toBe('$120k–$150k');
  });
});
