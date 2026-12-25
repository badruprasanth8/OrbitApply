import { useCallback, useEffect, useState } from 'react';
import { Vault, Copy, RefreshCcw, Eye, EyeOff, Check, Trash2 } from 'lucide-react';

interface VaultCredential {
  id: string;
  portalHost: string;
  portalFamily: string;
  company: string;
  username: string;
  password?: string;
  createdAt: string;
  lastUsedAt?: string;
  status: string;
}

/**
 * ATS Credential Vault — view/copy/rotate auto-generated Workday/Taleo/portal
 * account passwords. Credentials are AES-256-GCM encrypted at rest in SQLite;
 * reveal decrypts on demand over localhost only.
 */
export function CredentialVaultCard({ notify }: { notify?: (msg: string) => void }) {
  const [credentials, setCredentials] = useState<VaultCredential[]>([]);
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState<string | null>(null);
  const [rotating, setRotating] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/vault/credentials');
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setLoadError(data?.error ?? `vault request failed (${res.status})`);
        setCredentials([]);
      } else {
        setLoadError(null);
        setCredentials(Array.isArray(data.credentials) ? data.credentials : []);
      }
    } catch {
      setLoadError('server unreachable — is the API running?');
      setCredentials([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const reveal = async (cred: VaultCredential) => {
    if (revealed[cred.id]) {
      setRevealed((r) => {
        const next = { ...r };
        delete next[cred.id];
        return next;
      });
      return;
    }
    try {
      const res = await fetch('/api/vault/credentials/reveal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: 'REVEAL' }),
      });
      const data = await res.json();
      const full = (data?.credentials ?? []).find((c: VaultCredential) => c.id === cred.id);
      if (full?.password) setRevealed((r) => ({ ...r, [cred.id]: full.password }));
      else notify?.(data?.error ?? 'Could not decrypt credential');
    } catch {
      notify?.('Could not decrypt credential — server unreachable');
    }
  };

  const copy = async (cred: VaultCredential) => {
    let pw = revealed[cred.id];
    if (!pw) {
      try {
        const res = await fetch('/api/vault/credentials/reveal', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ confirm: 'REVEAL' }),
        });
        const data = await res.json();
        pw = (data?.credentials ?? []).find((c: VaultCredential) => c.id === cred.id)?.password;
      } catch {
        /* fall through */
      }
    }
    if (!pw) {
      notify?.('Decrypt first — could not copy password');
      return;
    }
    void navigator.clipboard.writeText(pw);
    setCopied(cred.id);
    notify?.(`Password for ${cred.company || cred.portalHost} copied to clipboard`);
    window.setTimeout(() => setCopied(null), 1600);
  };

  const rotate = async (cred: VaultCredential) => {
    setRotating(cred.id);
    try {
      const res = await fetch('/api/vault/rotate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: cred.id }),
      });
      const data = await res.json();
      if (!res.ok || data?.error) {
        notify?.(`Rotate failed: ${data?.error ?? res.status}`);
      } else {
        setRevealed((r) => {
          const next = { ...r };
          delete next[cred.id];
          return next;
        });
        notify?.(`Password rotated for ${cred.company || cred.portalHost} — update the portal on next login`);
        await refresh();
      }
    } catch {
      notify?.('Rotate failed — server unreachable');
    } finally {
      setRotating(null);
    }
  };

  const remove = async (cred: VaultCredential) => {
    if (!window.confirm(`Delete the saved credential for ${cred.company || cred.portalHost} (${cred.username})?`)) return;
    try {
      const res = await fetch(`/api/vault/credentials/${cred.id}`, { method: 'DELETE' });
      if (!res.ok) {
        notify?.('Delete failed — server error');
        return;
      }
      notify?.(`Credential for ${cred.company || cred.portalHost} deleted`);
      await refresh();
    } catch {
      notify?.('Delete failed — server unreachable');
    }
  };

  return (
    <div data-testid="credential-vault-card" className="surface-card p-5 space-y-3">
      <div className="flex items-center gap-2.5">
        <span className="w-8 h-8 rounded-lg bg-[#EBF4FF] text-[#0052CC] flex items-center justify-center shrink-0">
          <Vault size={15} />
        </span>
        <div className="flex-1 min-w-0">
          <div className="text-sm font-semibold text-[#0F172A]">ATS Credential Vault</div>
          <div className="text-[11px] text-[#475569]">AES-256-GCM encrypted at rest · auto-created portal accounts</div>
        </div>
        <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-[#F1F3F5] text-[#475569]">{credentials.length}</span>
      </div>

      {loading ? (
        <div className="text-xs text-[#475569] py-2">Loading vault…</div>
      ) : loadError ? (
        <div className="text-xs text-[#B45309] py-2 leading-relaxed flex items-center justify-between gap-2">
          <span>Vault unavailable — {loadError}</span>
          <button onClick={() => { setLoading(true); void refresh(); }} className="text-[#0052CC] hover:text-[#0747A6] font-medium shrink-0">retry</button>
        </div>
      ) : credentials.length === 0 ? (
        <div className="text-xs text-[#475569] py-2 leading-relaxed">
          Empty — credentials appear here automatically when workers create Workday/Taleo/iCIMS portal accounts during auto-apply.
        </div>
      ) : (
        <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
          {credentials.map((cred) => (
            <div key={cred.id} data-testid={`vault-row-${cred.id}`} className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2.5">
              <div className="flex items-center gap-2">
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-semibold text-[#0F172A] truncate">{cred.company || cred.portalHost}</div>
                  <div className="text-[10px] text-[#475569] truncate font-mono">{cred.portalHost} · {cred.username}</div>
                </div>
                <span className={`text-[9px] font-semibold px-1.5 py-0.5 rounded-full uppercase tracking-wide shrink-0 ${
                  cred.status === 'active' ? 'bg-[#ECFDF5] text-[#047857]' : 'bg-[#FFFBEB] text-[#B45309]'
                }`}>
                  {cred.portalFamily}
                </span>
              </div>
              <div className="flex items-center gap-1.5 mt-2">
                <code data-testid={`vault-password-${cred.id}`} className="flex-1 min-w-0 text-[11px] font-mono text-[#0F172A] bg-[#F8FAFC] rounded px-2 py-1 truncate">
                  {revealed[cred.id] ?? '••••••••••••'}
                </code>
                <button
                  data-testid={`vault-reveal-${cred.id}`}
                  onClick={() => void reveal(cred)}
                  className="w-7 h-7 rounded-md border border-[#E2E8F0] text-[#475569] flex items-center justify-center hover:text-[#0052CC] hover:border-[#0052CC]/40 transition-colors"
                  title={revealed[cred.id] ? 'Hide password' : 'Reveal (decrypt locally)'}
                >
                  {revealed[cred.id] ? <EyeOff size={12} /> : <Eye size={12} />}
                </button>
                <button
                  data-testid={`vault-copy-${cred.id}`}
                  onClick={() => void copy(cred)}
                  className="w-7 h-7 rounded-md border border-[#E2E8F0] text-[#475569] flex items-center justify-center hover:text-[#0052CC] hover:border-[#0052CC]/40 transition-colors"
                  title="Copy password"
                >
                  {copied === cred.id ? <Check size={12} className="text-[#10B981]" /> : <Copy size={12} />}
                </button>
                <button
                  data-testid={`vault-rotate-${cred.id}`}
                  onClick={() => void rotate(cred)}
                  disabled={rotating === cred.id}
                  className="w-7 h-7 rounded-md border border-[#E2E8F0] text-[#475569] flex items-center justify-center hover:text-[#0052CC] hover:border-[#0052CC]/40 transition-colors disabled:opacity-40"
                  title="Rotate — generate a fresh strong password"
                >
                  <RefreshCcw size={12} className={rotating === cred.id ? 'animate-spin' : ''} />
                </button>
                <button
                  data-testid={`vault-delete-${cred.id}`}
                  onClick={() => void remove(cred)}
                  className="w-7 h-7 rounded-md border border-[#E2E8F0] text-[#475569] flex items-center justify-center hover:text-[#991B1B] hover:border-[#FECACA] hover:bg-[#FEF2F2] transition-colors"
                  title="Delete this credential"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
