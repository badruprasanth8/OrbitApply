import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { X } from 'lucide-react';
import type { AccountItem, AccountProvider } from '../types';
import { ProviderIcon } from './ProviderIcon';

const PROVIDER_PRESETS: Record<AccountProvider, { label: string; url: string; color: string; imap?: string }> = {
  google: { label: 'Google / Gmail', url: 'https://mail.google.com', color: '#EA4335' },
  hotmail: { label: 'Hotmail / Outlook', url: 'https://outlook.live.com/mail/', color: '#0078D4' },
  email: { label: 'Email Account', url: 'https://webmail.example.com', color: '#10B981', imap: 'imap.example.com' },
  linkedin: { label: 'LinkedIn', url: 'https://www.linkedin.com/jobs/', color: '#0A66C2' },
};

const inputCls =
  'w-full bg-[#F1F3F5] rounded-md px-3 py-2 text-sm text-[#0F172A] outline-none focus:bg-white focus:shadow-[0_0_0_2px_#0052CC] transition-all';

export function AddAccountModal({
  onAdd,
  onClose,
}: {
  onAdd: (account: AccountItem) => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const [provider, setProvider] = useState<AccountProvider>('google');
  const preset = PROVIDER_PRESETS[provider];
  const [label, setLabel] = useState(preset.label);
  const [email, setEmail] = useState('');
  const [url, setUrl] = useState(preset.url);
  const [imapHost, setImapHost] = useState(preset.imap ?? '');
  const [cloudStreamUrl, setCloudStreamUrl] = useState('');

  const switchProvider = (p: AccountProvider) => {
    setProvider(p);
    const pr = PROVIDER_PRESETS[p];
    setLabel(pr.label);
    setUrl(pr.url);
    setImapHost(pr.imap ?? '');
  };

  const submit = () => {
    const id = `acct-${provider}-${Date.now().toString(36)}`;
    onAdd({
      id,
      provider,
      label: label.trim() || preset.label,
      email: email.trim(),
      url: url.trim() || preset.url,
      status: 'needs_auth',
      accentColor: preset.color,
      partition: `persist:orbit_${provider}_${Date.now().toString(36)}`,
      unreadCount: 0,
      imapHost: imapHost.trim() || undefined,
      cloudStreamUrl: cloudStreamUrl.trim() || undefined,
    });
    onClose();
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15 }}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0F172A]/20 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <motion.div
        initial={{ scale: 0.96, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 380, damping: 30 }}
        className="w-[520px] max-w-[calc(100vw-24px)] max-h-[90vh] overflow-y-auto rounded-t-2xl sm:rounded-lg surface-elevated p-4 sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-5">
          <h2 className="font-display text-lg font-semibold text-[#0F172A]">Add Account</h2>
          <button onClick={onClose} className="text-[#475569] hover:text-[#0F172A] transition-colors">
            <X size={18} />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-5">
          {(Object.keys(PROVIDER_PRESETS) as AccountProvider[]).map((p) => {
            const active = provider === p;
            return (
              <button
                key={p}
                onClick={() => switchProvider(p)}
                className={`flex items-center gap-2.5 px-3 py-2.5 rounded-md border text-left transition-all ${
                  active ? 'border-[#0052CC] bg-[#EBF4FF]' : 'border-transparent bg-[#F1F3F5] hover:bg-[#E2E8F0]'
                }`}
              >
                <ProviderIcon provider={p} size={18} />
                <span className="text-xs font-medium text-[#0F172A]">
                  {p === 'google' && 'Google / Gmail'}
                  {p === 'hotmail' && 'Hotmail / Outlook'}
                  {p === 'email' && 'Email (Webmail / IMAP)'}
                  {p === 'linkedin' && 'LinkedIn'}
                </span>
              </button>
            );
          })}
        </div>

        <div className="space-y-3">
          <div>
            <label className="block font-mono text-[11px] tracking-widest text-[#475569] mb-1">LABEL</label>
            <input className={inputCls} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="My Gmail" />
          </div>
          <div>
            <label className="block font-mono text-[11px] tracking-widest text-[#475569] mb-1">EMAIL ADDRESS</label>
            <input className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          </div>
          <div>
            <label className="block font-mono text-[11px] tracking-widest text-[#475569] mb-1">SIGN-IN URL</label>
            <input className={inputCls} value={url} onChange={(e) => setUrl(e.target.value)} />
          </div>
          {provider === 'email' && (
            <div>
              <label className="block font-mono text-[11px] tracking-widest text-[#475569] mb-1">IMAP HOST (OPTIONAL)</label>
              <input className={inputCls} value={imapHost} onChange={(e) => setImapHost(e.target.value)} placeholder="imap.example.com" />
            </div>
          )}
          <div>
            <label className="block font-mono text-[11px] tracking-widest text-[#475569] mb-1">CLOUD REMOTE BROWSER STREAM URL (OPTIONAL)</label>
            <input
              className={inputCls}
              value={cloudStreamUrl}
              onChange={(e) => setCloudStreamUrl(e.target.value)}
              placeholder="https://your-browserless-or-novnc-stream"
            />
          </div>
        </div>

        <div className="flex gap-2 mt-6">
          <button
            onClick={submit}
            className="flex-1 py-2.5 rounded-full bg-[#0F172A] hover:bg-[#0F172A]/90 text-white font-semibold text-sm transition-colors"
          >
            Add Account
          </button>
          <button
            onClick={onClose}
            className="px-5 py-2.5 rounded-full bg-[#F1F3F5] text-[#0F172A] text-sm hover:bg-[#E2E8F0] transition-colors"
          >
            Cancel
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}