import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, FlaskConical } from 'lucide-react';
import type { AccountItem, ResumeProfile } from '../types';
import { AccountsWorkspace } from './AccountsWorkspace';
import { FormIntelligencePanel } from './FormIntelligencePanel';
import { CredentialVaultCard } from './CredentialVaultCard';
import { ServiceTopologyPanel } from './ServiceTopologyPanel';
import { ProviderIcon } from './ProviderIcon';

export function AccountsLabDrawer({
  open,
  onClose,
  accounts,
  activeAccountId,
  onSelectAccount,
  onUpdateAccount,
  onDeleteAccount,
  onSyncToProfile,
  profile,
  onUseTempEmailInProfile,
  notify,
}: {
  open: boolean;
  onClose: () => void;
  accounts: AccountItem[];
  activeAccountId: string;
  onSelectAccount: (id: string) => void;
  onUpdateAccount: (a: AccountItem) => void;
  onDeleteAccount: (id: string) => void;
  onSyncToProfile: (patch: Partial<ResumeProfile>) => void;
  profile: ResumeProfile;
  onUseTempEmailInProfile: (email: string) => void;
  notify: (msg: string) => void;
}) {
  const [tab, setTab] = useState<'accounts' | 'ai'>('accounts');

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (open) setTab('accounts');
  }, [open]);

  const active = accounts.find((a) => a.id === activeAccountId) ?? accounts[0];

  return (
    <>
      <AnimatePresence>
        {open && (
          <motion.button
            aria-label="Close accounts drawer"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-[70] bg-[#1F2937]/20 backdrop-blur-[1px]"
          />
        )}
      </AnimatePresence>

      {/* Never unmounted: Electron webview partitions must survive drawer close/open cycles. */}
      <motion.aside
        initial={false}
        animate={{ x: open ? 0 : '104%' }}
        transition={{ type: 'spring', stiffness: 330, damping: 34 }}
        className="fixed right-0 top-0 z-[80] h-full bg-white flex flex-col"
        style={{
          width: 'min(920px, 92vw)',
          boxShadow: '-12px 0 40px rgba(16,24,40,0.12)',
          visibility: open ? 'visible' : 'hidden',
          pointerEvents: open ? 'auto' : 'none',
        }}
        aria-hidden={!open}
      >
        <div className="h-[52px] shrink-0 flex items-center gap-2 px-4">
          <div className="min-w-0">
            <div className="font-display text-sm font-bold text-[#1F2937] leading-tight">Accounts &amp; AI Lab</div>
            <div className="text-[11px] text-[#5B6470] leading-tight">Persistent sign-ins, automation engines and portal tests</div>
          </div>
          <div className="flex-1" />
          <div className="flex rounded-full bg-[#F1F3F5] p-1 gap-1">
            {([
              { id: 'accounts' as const, label: `Accounts (${accounts.length})` },
              { id: 'ai' as const, label: 'AI Lab & E2E' },
            ]).map((item) => (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`relative px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                  tab === item.id ? 'text-white' : 'text-[#5B6470] hover:text-[#1F2937]'
                }`}
              >
                {tab === item.id && (
                  <motion.span
                    layoutId="accountsLabDrawerTab"
                    className="absolute inset-0 rounded-full bg-[#1F2937]"
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                  />
                )}
                <span className="relative z-10 flex items-center gap-1.5">
                  {item.id === 'ai' && <FlaskConical size={11} />}
                  {item.label}
                </span>
              </button>
            ))}
          </div>
          <button
            onClick={onClose}
            className="ml-2 w-8 h-8 rounded-full bg-[#F1F3F5] text-[#5B6470] hover:text-[#1F2937] flex items-center justify-center transition-colors"
            title="Close"
          >
            <X size={15} />
          </button>
        </div>

        <div className="flex-1 min-h-0 relative" style={{ display: tab === 'accounts' ? 'block' : 'none' }}>
          <div className="h-full flex flex-col">
            <div className="shrink-0 flex items-center gap-2 px-4 py-3 overflow-x-auto">
              {accounts.map((a) => {
                const selected = a.id === active?.id;
                return (
                  <button
                    key={a.id}
                    onClick={() => onSelectAccount(a.id)}
                    className={`relative shrink-0 flex items-center gap-2 px-3 py-2 rounded-full text-xs font-medium transition-colors ${
                      selected ? 'text-white' : 'bg-[#F1F3F5] text-[#5B6470] hover:text-[#1F2937]'
                    }`}
                  >
                    {selected && (
                      <motion.span
                        layoutId="drawerAccountPill"
                        className="absolute inset-0 rounded-full bg-[#1F2937]"
                        transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                      />
                    )}
                    <span className="relative z-10 flex items-center gap-2">
                      <ProviderIcon provider={a.provider} size={15} status={a.status === 'connected' ? 'connected' : a.status === 'syncing' ? 'syncing' : 'needs_auth'} />
                      {a.label}
                      <span className={`w-1.5 h-1.5 rounded-full ${a.status === 'connected' ? 'bg-emerald-400' : a.status === 'syncing' ? 'bg-[#0066CC]' : 'bg-[#D97706]'}`} />
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="flex-1 min-h-0 relative border-t border-[#F1F3F5]">
              {accounts.map((a) => (
                <div key={a.id} className="absolute inset-0">
                  <AccountsWorkspace
                    account={a}
                    visible={open && tab === 'accounts' && a.id === active?.id}
                    onUpdateAccount={onUpdateAccount}
                    onDeleteAccount={onDeleteAccount}
                    onSyncToProfile={onSyncToProfile}
                    notify={notify}
                  />
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-5 bg-[#F8F9FA] space-y-4" style={{ display: tab === 'ai' ? 'block' : 'none' }}>
          <ServiceTopologyPanel notify={notify} />
          <CredentialVaultCard notify={notify} />
          <FormIntelligencePanel
            profile={profile}
            onUseTempEmailInProfile={onUseTempEmailInProfile}
            notify={notify}
          />
        </div>
      </motion.aside>
    </>
  );
}
