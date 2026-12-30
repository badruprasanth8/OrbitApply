import { useEffect, useRef, useState } from 'react';
import { LogOut, Settings2, Download, User, ShieldCheck } from 'lucide-react';

// In hosted (multi-tenant cloud) mode the workspace runs behind the resume-scan
// cloud service, which owns authentication with a session cookie. The tenant
// app itself is identity-agnostic — this chip is the entire account surface:
// sign out posts to the cloud service on the same origin, then the login
// redirect happens naturally.
export function useHostedMode(): boolean {
  const [hosted, setHosted] = useState(false);
  useEffect(() => {
    let alive = true;
    fetch('/api/config/platform').then((r) => r.json()).then((data) => {
      if (alive && data?.hosted === true) setHosted(true);
    }).catch(() => {});
    return () => { alive = false; };
  }, []);
  return hosted;
}

export function HostedAccountMenu() {
  const hosted = useHostedMode();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  if (!hosted) return null;

  const signOut = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/logout', { method: 'POST' });
      if (!res.ok) throw new Error(`status ${res.status}`);
      window.location.href = '/login';
    } catch {
      // navigating anyway would be a lie — the session cookie is still valid
      // and the service would silently reopen the workspace on this browser
      setBusy(false);
      setError('Sign-out failed — check your connection. You are still signed in.');
    }
  };

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        data-testid="account-menu-button"
        aria-expanded={open}
        className="w-8 h-8 rounded-full bg-[#0052CC]/10 text-[#0052CC] flex items-center justify-center hover:bg-[#0052CC]/20 transition-colors"
        title="Account"
      >
        <User size={14} />
      </button>
      {open && (
        <div className="absolute right-0 top-9 w-44 rounded-lg border border-[#E2E8F0] bg-white shadow-lg py-1 z-50">
          <a
            href="/account"
            data-testid="account-settings-link"
            className="flex items-center gap-2 px-3 py-2 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
          >
            <Settings2 size={13} /> Account settings
          </a>
          <a
            href="/api/account/export"
            data-testid="account-export-link"
            download
            className="flex items-center gap-2 px-3 py-2 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
          >
            <Download size={13} /> Download my data
          </a>
          <a
            href="/privacy"
            target="_blank"
            rel="noreferrer"
            data-testid="privacy-policy-link"
            className="flex items-center gap-2 px-3 py-2 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
          >
            <ShieldCheck size={13} /> Privacy policy
          </a>
          <button
            onClick={() => void signOut()}
            disabled={busy}
            data-testid="sign-out-button"
            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-50"
          >
            <LogOut size={13} /> {busy ? 'Signing out…' : 'Sign out'}
          </button>
          {error && <p role="alert" className="px-3 py-1.5 text-[10px] text-[#B91C1C] leading-snug">{error}</p>}
        </div>
      )}
    </div>
  );
}
