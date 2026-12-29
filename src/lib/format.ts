export function formatRelativeDate(iso?: string): { label: string; exact: string } {
  if (!iso) return { label: '—', exact: '' };
  // Already-relative strings pass through untouched
  if (/ago|just now|yesterday/i.test(iso)) return { label: iso, exact: iso };

  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return { label: iso, exact: iso };

  const exact = date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  const diffHr = Math.floor(diffMs / 3600000);
  const diffDay = Math.floor(diffMs / 86400000);

  if (diffMs < 0) {
    return { label: date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), exact };
  }
  if (diffMin < 1) return { label: 'Just now', exact };
  if (diffMin < 60) return { label: `${diffMin}m ago`, exact };
  if (diffHr < 24) return { label: `${diffHr}h ago`, exact };
  if (diffDay < 7) return { label: `${diffDay}d ago`, exact };
  return {
    label: date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
    exact,
  };
}

export function formatCurrency(n?: number): string {
  if (n == null || n <= 0) return '—';
  return `$${n.toLocaleString('en-US')}`;
}

export const SUPPORTED_CURRENCIES = ['INR', 'USD', 'EUR', 'GBP'] as const;
export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];

const CURRENCY_SYMBOLS: Record<string, string> = { INR: '₹', USD: '$', EUR: '€', GBP: '£' };

export function normalizeCurrency(value: string | null | undefined): SupportedCurrency {
  const upper = String(value ?? '').trim().toUpperCase();
  return (SUPPORTED_CURRENCIES as readonly string[]).includes(upper) ? (upper as SupportedCurrency) : 'USD';
}

/**
 * compact salary figure in the user's currency. INR uses the Indian lakh
 * convention (₹12L, ₹6.5L) with en-IN digit grouping below a lakh — that is
 * how compensation is actually discussed in India; western currencies keep
 * the k notation. values are raw annual figures in that currency.
 */
export function formatSalaryFigure(value: number, currency: SupportedCurrency = 'USD'): string {
  const symbol = CURRENCY_SYMBOLS[currency] ?? '$';
  if (currency === 'INR') {
    if (value >= 100000) {
      const lakhs = value / 100000;
      const rounded = lakhs >= 100 ? Math.round(lakhs) : Math.round(lakhs * 10) / 10;
      return `${symbol}${rounded}L`;
    }
    return `${symbol}${Math.round(value).toLocaleString('en-IN')}`;
  }
  return value >= 1000 ? `${symbol}${Math.round(value / 1000)}k` : `${symbol}${value}`;
}

export function formatSalaryRange(min?: number, max?: number, fallback = 'Salary N/A', currency: SupportedCurrency = 'USD'): string {
  const k = (v: number) => formatSalaryFigure(v, currency);
  if (min && max) return `${k(min)}–${k(max)}`;
  if (min) return `${k(min)}+`;
  if (max) return `up to ${k(max)}`;
  return fallback;
}

export function formatDuration(value: number, unit: 'us' | 'ms'): string {
  if (unit === 'us') {
    if (value < 1000) return `${Math.round(value)} μs`;
    const ms = value / 1000;
    if (ms < 1000) return `${ms < 10 ? ms.toFixed(1) : Math.round(ms)} ms`;
    return `${(ms / 1000).toFixed(1)} s`;
  }
  if (value < 1000) return `${Math.round(value)} ms`;
  return `${(value / 1000).toFixed(1)} s`;
}
