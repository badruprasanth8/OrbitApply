const STATUS_DOT: Record<string, string> = {
  connected: '#34d399',
  needs_auth: '#fbbf24',
  syncing: '#22d3ee',
};

export function ProviderIcon({
  provider,
  size = 16,
  status,
}: {
  provider: 'google' | 'hotmail' | 'email' | 'linkedin' | string;
  size?: number;
  status?: 'connected' | 'needs_auth' | 'syncing';
}) {
  const mark = (() => {
    switch (provider) {
      case 'google':
        return (
          <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
            <rect x="2" y="4" width="20" height="16" rx="3" fill="#1f2937" />
            <path d="M2.5 6.5 12 14l9.5-7.5" stroke="#EA4335" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            <path d="M2.5 6.5 12 14l9.5-7.5" stroke="#f87171" strokeWidth="0.9" strokeLinecap="round" strokeLinejoin="round" fill="none" opacity="0.5" />
          </svg>
        );
      case 'hotmail':
        return (
          <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
            <rect x="2" y="4" width="20" height="16" rx="3" fill="#0078D4" />
            <path d="M3.5 6.8 12 13.6l8.5-6.8" stroke="#fff" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            <path d="M4 17.5h6" stroke="#bfdbfe" strokeWidth="1.4" strokeLinecap="round" opacity="0.7" />
          </svg>
        );
      case 'email':
        return (
          <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
            <rect x="2" y="4" width="20" height="16" rx="3" fill="#10B981" />
            <path d="M3.5 6.8 12 13.6l8.5-6.8" stroke="#ecfdf5" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            <circle cx="17.5" cy="16.5" r="2.6" fill="#064e3b" stroke="#a7f3d0" strokeWidth="1.2" />
            <path d="M16.6 16.5l.7.7 1.3-1.4" stroke="#a7f3d0" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          </svg>
        );
      case 'linkedin':
        return (
          <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
            <rect x="2" y="2" width="20" height="20" rx="4" fill="#0A66C2" />
            <path d="M7.2 10v7" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
            <circle cx="7.2" cy="7" r="1.3" fill="#fff" />
            <path d="M11 17v-7h2.4v1.1c.5-.8 1.4-1.3 2.5-1.3 1.9 0 3.1 1.2 3.1 3.6V17h-2.4v-3.3c0-1.1-.5-1.8-1.4-1.8-1 0-1.8.7-1.8 1.9V17H11z" fill="#fff" />
          </svg>
        );
      default:
        return (
          <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
            <rect x="2" y="4" width="20" height="16" rx="3" fill="#334155" />
            <path d="M3.5 6.8 12 13.6l8.5-6.8" stroke="#cbd5e1" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          </svg>
        );
    }
  })();

  if (!status) return mark;

  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }}>
      {mark}
      <span
        className={`absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full border border-[#E2E8F0] ${status === 'syncing' ? 'animate-pulse-soft' : ''}`}
        style={{ background: STATUS_DOT[status] ?? '#64748b' }}
      />
    </span>
  );
}
