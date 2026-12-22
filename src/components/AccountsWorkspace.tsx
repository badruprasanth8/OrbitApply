import { useRef, useState } from 'react';
import {
  ArrowLeft, ArrowRight, RotateCw, Home, ExternalLink, Trash2, RefreshCcw, Cloud, MonitorSmartphone, Eraser,
} from 'lucide-react';
import type { AccountItem, ResumeProfile } from '../types';

interface WebviewElement extends HTMLElement {
  goBack?: () => void;
  goForward?: () => void;
  reload?: () => void;
  loadURL?: (url: string) => void;
  getURL?: () => string;
}

const STATUS_META: Record<AccountItem['status'], { label: string; cls: string }> = {
  connected: { label: 'Connected', cls: 'bg-emerald-400/15 text-[#10B981] border-emerald-400/30' },
  needs_auth: { label: 'Needs Sign-In', cls: 'bg-[#D97706]/15 text-[#D97706] border-amber-400/30' },
  syncing: { label: 'Syncing', cls: 'bg-[#EBF4FF] text-[#0066CC] border-[#0066CC]/30' },
};

export function AccountsWorkspace({
  account,
  visible,
  onUpdateAccount,
  onDeleteAccount,
  onSyncToProfile,
  notify,
}: {
  account: AccountItem;
  visible: boolean;
  onUpdateAccount: (a: AccountItem) => void;
  onDeleteAccount: (id: string) => void;
  onSyncToProfile: (patch: Partial<ResumeProfile>) => void;
  notify: (msg: string) => void;
}) {
  const webviewRef = useRef<WebviewElement | null>(null);
  const [showStreamInput, setShowStreamInput] = useState(false);
  const isDesktop = Boolean(window.orbitDesktop?.isDesktop);
  const statusMeta = STATUS_META[account.status];

  const nav = (action: 'back' | 'forward' | 'reload' | 'home') => {
    const wv = webviewRef.current;
    if (!wv) return;
    try {
      if (action === 'back') wv.goBack?.();
      else if (action === 'forward') wv.goForward?.();
      else if (action === 'reload') wv.reload?.();
      else if (action === 'home' && wv.loadURL) wv.loadURL(account.url);
      else if (action === 'home') wv.setAttribute('src', account.url);
    } catch {
      // webview not yet ready
    }
  };

  const openExternal = () => {
    if (window.orbitDesktop) {
      void window.orbitDesktop.openExternal(account.url);
    } else {
      window.open(account.url, '_blank', 'noopener');
    }
  };

  const syncToScanner = () => {
    const patch: Partial<ResumeProfile> = {};
    if (account.email) patch.email = account.email;
    if (account.provider === 'linkedin') patch.linkedInUrl = 'https://www.linkedin.com/';
    if (Object.keys(patch).length === 0) {
      notify(`No email set on ${account.label} yet — edit account metadata first`);
      return;
    }
    onSyncToProfile(patch);
    notify(`Synced ${account.label} into Scanner profile`);
  };

  const clearSession = async () => {
    if (window.orbitDesktop) {
      const ok = await window.orbitDesktop.clearPartition(account.partition);
      notify(ok ? `Session cleared for ${account.label}` : 'Could not clear session');
    } else {
      notify('Session clearing is only available in Desktop mode');
    }
  };

  const launchPopup = () => {
    window.open(account.url, `orbit-${account.id}`, 'width=1100,height=760,noopener');
    onUpdateAccount({ ...account, status: 'connected', lastSyncedAt: new Date().toISOString() });
    notify(`Launched sign-in popup for ${account.label}`);
  };

  return (
    <div className="flex flex-col h-full" style={{ display: visible ? 'flex' : 'none' }}>
      {/* Browser toolbar */}
      <div className="flex items-center gap-2 px-3 py-2 border-b border-[#E2E6EA] bg-white backdrop-blur-xl">
        <span className="flex items-center gap-2 px-2.5 py-1 rounded-lg border border-[#E2E6EA] bg-[#F8F6F2]">
          <span className="w-2 h-2 rounded-full" style={{ background: account.accentColor }} />
          <span className="text-xs font-medium text-[#1F2937]">{account.label}</span>
        </span>
        <span className={`px-2 py-0.5 rounded-full border text-[11px] font-mono tracking-wide ${statusMeta.cls}`}>
          {statusMeta.label}
        </span>

        <div className="flex items-center gap-1 ml-3">
          {isDesktop && (
            <>
              <button onClick={() => nav('back')} className="p-1.5 rounded-lg text-[#5B6470] hover:text-[#1F2937] hover:bg-[#F1F3F5]" title="Back">
                <ArrowLeft size={14} />
              </button>
              <button onClick={() => nav('forward')} className="p-1.5 rounded-lg text-[#5B6470] hover:text-[#1F2937] hover:bg-[#F1F3F5]" title="Forward">
                <ArrowRight size={14} />
              </button>
              <button onClick={() => nav('reload')} className="p-1.5 rounded-lg text-[#5B6470] hover:text-[#1F2937] hover:bg-[#F1F3F5]" title="Reload">
                <RotateCw size={14} />
              </button>
              <button onClick={() => nav('home')} className="p-1.5 rounded-lg text-[#5B6470] hover:text-[#1F2937] hover:bg-[#F1F3F5]" title="Home">
                <Home size={14} />
              </button>
            </>
          )}
          <button onClick={openExternal} className="p-1.5 rounded-lg text-[#5B6470] hover:text-[#1F2937] hover:bg-[#F1F3F5]" title="Open in external browser">
            <ExternalLink size={14} />
          </button>
        </div>

        <div className="flex-1" />

        <button
          onClick={syncToScanner}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-[#EEEDFE] text-[#0066CC] text-xs font-semibold hover:bg-[#E4E0FC] transition-colors"
        >
          <RefreshCcw size={12} />
          Sync to Scanner Profile
        </button>
        {isDesktop && (
          <button
            onClick={() => void clearSession()}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#E2E6EA] text-[#5B6470] text-xs hover:bg-[#F1F3F5] transition-colors"
          >
            <Eraser size={12} />
            Clear Session
          </button>
        )}
        <button
          onClick={() => onDeleteAccount(account.id)}
          className="p-1.5 rounded-lg text-[#5B6470] hover:text-[#BE123C] hover:bg-red-400/10 transition-colors"
          title="Delete account"
        >
          <Trash2 size={14} />
        </button>
      </div>

      {/* Content */}
      {isDesktop ? (
        <div className="flex-1 relative">
          <webview
            ref={(el) => { webviewRef.current = el as WebviewElement | null; }}
            src={account.url}
            partition={account.partition}
            allowpopups="true"
            className="orbit-webview"
          />
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-5">
          <div className="max-w-3xl mx-auto space-y-4">
            {/* Mode explainer */}
            <div className="surface-card p-5">
              <div className="flex items-center gap-3 mb-2">
                <Cloud size={18} className="text-[#0066CC]" />
                <h3 className="font-display text-base font-semibold text-[#1F2937]">Cloud Session Command Center</h3>
              </div>
              <p className="text-sm text-[#5B6470] leading-relaxed">
                You are running in <span className="text-[#0066CC] font-medium">Cloud Web mode</span>. Sign-in sessions open in a
                secure browser popup on this device. For fully persistent, isolated in-app sessions (Google, Hotmail, LinkedIn tabs
                that stay signed in), run the <span className="text-[#1F2937] font-medium">OrbitApply Desktop app</span> — each account
                gets its own isolated Electron session partition.
              </p>
              <div className="flex flex-wrap items-center gap-2 mt-4">
                <button
                  onClick={launchPopup}
                  className="px-4 py-2.5 rounded-md bg-[#0066CC] hover:bg-[#0066CC]/90 text-white font-semibold text-sm transition-colors glow-cyan"
                >
                  Launch Live Sign-In Popup
                </button>
                <button
                  onClick={() => setShowStreamInput((v) => !v)}
                  className="px-4 py-2.5 rounded-md border border-[#E2E6EA] text-[#1F2937] text-sm hover:bg-[#F1F3F5] transition-colors"
                >
                  {showStreamInput ? 'Hide Stream Config' : 'Cloud Remote Browser Stream'}
                </button>
                <span className="flex items-center gap-1.5 font-mono text-[11px] tracking-widest text-[#5B6470]">
                  <MonitorSmartphone size={11} /> CLOUD MODE
                </span>
              </div>
            </div>

            {/* Stream config + embed */}
            {showStreamInput && (
              <div className="surface-card p-5">
                <label className="block font-mono text-[11px] tracking-widest text-[#5B6470] mb-1.5">
                  REMOTE BROWSER STREAM URL (WebRTC / noVNC / Browserless)
                </label>
                <input
                  className="w-full bg-[#F1F3F5] border-0 shadow-none rounded-md px-3 py-2 text-sm text-[#1F2937] outline-none transition-all duration-150 ease-out focus:bg-white focus:shadow-[0_0_0_2px_#0066CC]"
                  placeholder="https://your-self-hosted-browser-stream"
                  value={account.cloudStreamUrl ?? ''}
                  onChange={(e) => onUpdateAccount({ ...account, cloudStreamUrl: e.target.value || undefined })}
                />
                {showStreamUrlValid(account) && (
                  <div className="mt-3 rounded-md overflow-hidden border border-[#E2E6EA] h-[420px]">
                    <iframe src={account.cloudStreamUrl} className="w-full h-full bg-white" title="Remote browser stream" />
                  </div>
                )}
              </div>
            )}

            {/* Metadata editor */}
            <div className="surface-card p-5">
              <h3 className="font-display text-sm font-semibold text-[#1F2937] mb-4">Account Metadata</h3>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-mono text-[11px] tracking-widest text-[#5B6470] mb-1">EMAIL ADDRESS</label>
                  <input
                    className="w-full bg-[#F1F3F5] border-0 shadow-none rounded-md px-3 py-2 text-sm text-[#1F2937] outline-none transition-all duration-150 ease-out focus:bg-white focus:shadow-[0_0_0_2px_#0066CC]"
                    value={account.email}
                    onChange={(e) => onUpdateAccount({ ...account, email: e.target.value })}
                    placeholder="you@example.com"
                  />
                </div>
                <div>
                  <label className="block font-mono text-[11px] tracking-widest text-[#5B6470] mb-1">SIGN-IN URL</label>
                  <input
                    className="w-full bg-[#F1F3F5] border-0 shadow-none rounded-md px-3 py-2 text-sm text-[#1F2937] outline-none transition-all duration-150 ease-out focus:bg-white focus:shadow-[0_0_0_2px_#0066CC]"
                    value={account.url}
                    onChange={(e) => onUpdateAccount({ ...account, url: e.target.value })}
                  />
                </div>
                {account.provider === 'email' && (
                  <div>
                    <label className="block font-mono text-[11px] tracking-widest text-[#5B6470] mb-1">IMAP / SMTP HOST</label>
                    <input
                      className="w-full bg-[#F1F3F5] border-0 shadow-none rounded-md px-3 py-2 text-sm text-[#1F2937] outline-none transition-all duration-150 ease-out focus:bg-white focus:shadow-[0_0_0_2px_#0066CC]"
                      value={account.imapHost ?? ''}
                      onChange={(e) => onUpdateAccount({ ...account, imapHost: e.target.value || undefined })}
                      placeholder="imap.example.com"
                    />
                  </div>
                )}
                <div className="col-span-2">
                  <label className="block font-mono text-[11px] tracking-widest text-[#5B6470] mb-1">NOTES</label>
                  <textarea
                    className="w-full bg-[#F1F3F5] border-0 shadow-none rounded-md px-3 py-2 text-sm text-[#1F2937] outline-none transition-all duration-150 ease-out focus:bg-white focus:shadow-[0_0_0_2px_#0066CC] h-16 resize-none"
                    value={account.notes ?? ''}
                    onChange={(e) => onUpdateAccount({ ...account, notes: e.target.value || undefined })}
                    placeholder="Recovery emails, aliases, OTP notes…"
                  />
                </div>
              </div>
              <div className="flex items-center gap-2 mt-4">
                <button
                  onClick={() =>
                    onUpdateAccount({
                      ...account,
                      status: account.status === 'connected' ? 'needs_auth' : 'connected',
                      lastSyncedAt: new Date().toISOString(),
                    })
                  }
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                    account.status === 'connected'
                      ? 'border-emerald-400/40 bg-emerald-400/15 text-[#10B981]'
                      : 'border-[#E2E6EA] text-[#1F2937] hover:bg-[#F1F3F5]'
                  }`}
                >
                  {account.status === 'connected' ? '✓ Marked Connected' : 'Quick Mark Connected'}
                </button>
                <span className="font-mono text-[11px] text-[#5B6470]">
                  {account.lastSyncedAt ? `last synced ${new Date(account.lastSyncedAt).toLocaleString()}` : 'never synced'}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function showStreamUrlValid(account: AccountItem): boolean {
  return Boolean(account.cloudStreamUrl && /^https?:\/\//.test(account.cloudStreamUrl));
}
