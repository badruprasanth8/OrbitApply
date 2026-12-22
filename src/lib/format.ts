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

export function formatSalaryRange(min?: number, max?: number, fallback = 'Salary N/A'): string {
  const k = (v: number) => (v >= 1000 ? `$${Math.round(v / 1000)}k` : `$${v}`);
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
