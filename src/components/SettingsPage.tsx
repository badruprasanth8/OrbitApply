import { useEffect, useState } from 'react';
import { useHostedMode } from './HostedAccountMenu';
import { Mail, Sparkles, Gauge, FileCheck, ShieldCheck, Activity, ChevronLeft, Check, Puzzle, RefreshCw, Trash2 } from 'lucide-react';
import type { AccountItem, ResumeProfile } from '../types';
import { AccountsWorkspace } from './AccountsWorkspace';
import { FormIntelligencePanel } from './FormIntelligencePanel';
import { CredentialVaultCard } from './CredentialVaultCard';
import { ServiceTopologyPanel } from './ServiceTopologyPanel';
import { QaMemoryBankPanel } from './QaMemoryBankPanel';
import { DataPurgeControls } from './DataPurgeControls';
import { ProfilePortabilityCard } from './ProfilePortabilityCard';
import { PluginSetupModal } from './PluginSetupModal';
import { ProviderIcon } from './ProviderIcon';

type SectionId = 'email' | 'ai' | 'pace' | 'answers' | 'privacy' | 'diagnostics' | 'copilot';

interface SectionMeta {
  id: SectionId;
  icon: typeof Mail;
  title: string;
  summary: string;
  testid: string;
}

const SECTIONS: SectionMeta[] = [
  { id: 'email', icon: Mail, title: 'Email & OTP Setup', summary: 'Connect Gmail or Outlook so verification codes reach you automatically.', testid: 'settings-card-email' },
  { id: 'ai', icon: Sparkles, title: 'AI Provider Config', summary: 'Choose where AI runs — local model, cloud API, or free paste-back.', testid: 'settings-card-ai' },
  { id: 'pace', icon: Gauge, title: 'Submission Pace & Safety', summary: 'How fast applications go out, and the encrypted credential vault.', testid: 'settings-card-pace' },
  { id: 'answers', icon: FileCheck, title: 'Saved Screening Answers', summary: 'Answers reused across application forms — never guessed.', testid: 'settings-card-answers' },
  { id: 'copilot', icon: Puzzle, title: 'Browser Extension', summary: 'Pair the Chrome extension — fill applications inside your own browser.', testid: 'settings-card-copilot' },
  { id: 'privacy', icon: ShieldCheck, title: 'Privacy & Data Guarantee', summary: 'Where your data lives, and what never leaves it.', testid: 'settings-card-privacy' },
  { id: 'diagnostics', icon: Activity, title: 'System Diagnostics', summary: 'Hardware, services, and technical details for power users.', testid: 'settings-card-diagnostics' },
];

/**
 * Settings — full-page 3×2 card grid in the Executive Light system. Replaces the legacy
 * slide-over drawer. IMPORTANT: this page is never unmounted while hidden
 * because Electron webview partitions inside AccountsWorkspace must survive.
 */
export function SettingsPage({
  visible,
  accounts,
  activeAccountId,
  onSelectAccount,
  onUpdateAccount,
  onDeleteAccount,
  onSyncToProfile,
  profile,
  onUseTempEmailInProfile,
  requestedSection,
  onConsumeRequestedSection,
  notify,
}: {
  visible: boolean;
  accounts: AccountItem[];
  activeAccountId: string;
  onSelectAccount: (id: string) => void;
  onUpdateAccount: (a: AccountItem) => void;
  onDeleteAccount: (id: string) => void;
  onSyncToProfile: (patch: Partial<ResumeProfile>) => void;
  profile: ResumeProfile;
  onUseTempEmailInProfile: (email: string) => void;
  requestedSection?: SectionId | null;
  onConsumeRequestedSection?: () => void;
  notify: (msg: string) => void;
}) {
  const hosted = useHostedMode();
  const [section, setSection] = useState<SectionId | null>(null);
  const active = accounts.find((a) => a.id === activeAccountId) ?? accounts[0];

  useEffect(() => {
    if (!visible) setSection(null);
  }, [visible]);

  // Deep-link support: warning badges elsewhere in the app can land the user
  // directly inside the right settings section (e.g. Email & OTP Setup).
  useEffect(() => {
    if (visible && requestedSection) {
      setSection(requestedSection);
      onConsumeRequestedSection?.();
    }
  }, [visible, requestedSection, onConsumeRequestedSection]);

  const meta = SECTIONS.find((s) => s.id === section);

  return (
    <div
      className="absolute inset-0 overflow-y-auto bg-[#F8FAFC]"
      style={{ display: visible ? 'block' : 'none' }}
      data-testid="settings-page"
      aria-hidden={!visible}
    >
      <div className="max-w-[1100px] mx-auto px-8 py-8">
        {!section && (
          <>
            <h1 className="text-xl font-bold text-[#0F172A] tracking-tight">Settings</h1>
            <p className="text-sm text-[#64748B] mt-1 mb-6">Everyday setup lives here — nothing technical unless you ask for it.</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4" data-testid="settings-grid">
              {SECTIONS.map((s) => {
                const Icon = s.icon;
                return (
                  <button
                    key={s.id}
                    data-testid={s.testid}
                    onClick={() => setSection(s.id)}
                    className="surface-card p-5 text-left hover:border-[#0052CC]/40 hover:shadow-[0_2px_8px_rgba(15,23,42,0.06)] transition-all group"
                  >
                    <div className="w-9 h-9 rounded-lg bg-[#EFF6FF] text-[#0052CC] flex items-center justify-center mb-3 group-hover:bg-[#0052CC] group-hover:text-white transition-colors">
                      <Icon size={17} />
                    </div>
                    <div className="text-sm font-semibold text-[#0F172A] mb-1">{s.title}</div>
                    <div className="text-xs text-[#64748B] leading-relaxed">{s.summary}</div>
                  </button>
                );
              })}
            </div>
          </>
        )}

        {section && meta && (
          <div data-testid={`settings-section-${section}`}>
            <button
              data-testid="settings-back"
              onClick={() => setSection(null)}
              className="flex items-center gap-1.5 text-xs font-medium text-[#0052CC] hover:text-[#0747A6] mb-4"
            >
              <ChevronLeft size={14} /> All settings
            </button>
            <h2 className="text-lg font-bold text-[#0F172A] tracking-tight mb-4">{meta.title}</h2>
          </div>
        )}

        {/* Email — kept mounted even when its section is not selected so webview sessions survive */}
        <div style={{ display: section === 'email' ? 'block' : 'none' }}>
          <div className="flex items-center gap-2 mb-3 overflow-x-auto">
            {accounts.map((a) => {
              const selected = a.id === active?.id;
              return (
                <button
                  key={a.id}
                  onClick={() => onSelectAccount(a.id)}
                  className={`shrink-0 flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium border transition-colors ${
                    selected ? 'border-[#0052CC] bg-[#EFF6FF] text-[#0052CC]' : 'border-[#E2E8F0] bg-white text-[#334155] hover:bg-[#F8FAFC]'
                  }`}
                >
                  <ProviderIcon provider={a.provider} size={15} status={a.status === 'connected' ? 'connected' : a.status === 'syncing' ? 'syncing' : 'needs_auth'} />
                  {a.label}
                  <span className={`w-1.5 h-1.5 rounded-full ${a.status === 'connected' ? 'bg-emerald-500' : a.status === 'syncing' ? 'bg-[#0052CC]' : 'bg-[#D97706]'}`} />
                </button>
              );
            })}
          </div>
          <div className="surface-card overflow-hidden" style={{ height: 'calc(100vh - 260px)', minHeight: 420 }}>
            {accounts.map((a) => (
              <div key={a.id} className="absolute inset-0" style={{ position: 'relative', height: '100%', display: a.id === active?.id ? 'block' : 'none' }}>
                <AccountsWorkspace
                  account={a}
                  visible={visible && section === 'email' && a.id === active?.id}
                  onUpdateAccount={onUpdateAccount}
                  onDeleteAccount={onDeleteAccount}
                  onSyncToProfile={onSyncToProfile}
                  notify={notify}
                />
              </div>
            ))}
          </div>
        </div>

        {section === 'ai' && (
          <div className="space-y-4 max-w-[860px]">
            <ServiceTopologyPanel notify={notify} />
          </div>
        )}

        {section === 'pace' && (
          <div className="space-y-4 max-w-[860px]">
            <div className="surface-card p-5">
              <h3 className="text-sm font-bold text-[#0F172A] mb-1">Submission pace</h3>
              <p className="text-xs text-[#64748B] leading-relaxed mb-3">
                Choose how many applications go out at once in the Apply tab — Gentle (1 at a time), Balanced (2), or Fast (4).
                resume-scan never hits the same employer portal twice at the same time, whatever you pick.
              </p>
              <div className="flex items-center gap-2 text-xs text-[#334155]">
                <Check size={13} className="text-emerald-600" /> The pace selector sits at the top of the Apply tab, next to Pause All.
              </div>
            </div>
            <CredentialVaultCard notify={notify} />
            <DataPurgeControls notify={notify} />
          </div>
        )}

        {section === 'answers' && (
          <div className="max-w-[860px]">
            <QaMemoryBankPanel notify={notify} />
          </div>
        )}

        {section === 'privacy' && (
          <div className="surface-card p-6 max-w-[720px]" data-testid="settings-privacy-detail">
            <h3 className="text-sm font-bold text-[#0F172A] mb-3">{hosted ? 'Where your data lives' : 'What leaves your machine'}</h3>
            {hosted ? (
              <ul className="space-y-2.5 text-[13px] text-[#334155] leading-relaxed">
                <li className="flex gap-2"><Check size={14} className="text-emerald-600 mt-0.5 shrink-0" /> Your resume and profile live in your own isolated workspace container on resume-scan servers — never shared with other users. Application history can be purged from the data controls, and deleting your account erases everything including the workspace itself.</li>
                <li className="flex gap-2"><Check size={14} className="text-emerald-600 mt-0.5 shrink-0" /> Applications go only to the employers you approve, containing only what you reviewed.</li>
                <li className="flex gap-2"><Check size={14} className="text-emerald-600 mt-0.5 shrink-0" /> AI enhancement never invents facts — missing numbers become placeholders you fill in.</li>
                <li className="flex gap-2"><Check size={14} className="text-emerald-600 mt-0.5 shrink-0" /> Portal passwords are stored encrypted (AES-256) in your workspace database.</li>
                <li className="flex gap-2"><Check size={14} className="text-emerald-600 mt-0.5 shrink-0" /> Free-tier AI runs on a small shared model on our servers; connect your own provider key and inference never touches our hardware.</li>
              </ul>
            ) : (
              <ul className="space-y-2.5 text-[13px] text-[#334155] leading-relaxed">
                <li className="flex gap-2"><Check size={14} className="text-emerald-600 mt-0.5 shrink-0" /> Your resume and profile stay on this device — in a local database you can delete any time.</li>
                <li className="flex gap-2"><Check size={14} className="text-emerald-600 mt-0.5 shrink-0" /> Applications go only to the employers you approve, containing only what you reviewed.</li>
                <li className="flex gap-2"><Check size={14} className="text-emerald-600 mt-0.5 shrink-0" /> AI enhancement never invents facts — missing numbers become placeholders you fill in.</li>
                <li className="flex gap-2"><Check size={14} className="text-emerald-600 mt-0.5 shrink-0" /> Portal passwords are encrypted on-device (AES-256) and never leave it in readable form.</li>
                <li className="flex gap-2"><Check size={14} className="text-emerald-600 mt-0.5 shrink-0" /> No analytics, tracking, or telemetry is sent to resume-scan or anyone else.</li>
              </ul>
            )}
            <ProfilePortabilityCard notify={notify} />
            {/* the copy above literally promises 'purged from the data controls'
                — yet the controls lived only under Submission Pace & Safety, a
                section whose name says nothing about data deletion (production
                verify: users could not find them even when they existed). the
                promise and the control now share one surface. */}
            <div className="mt-4">
              <DataPurgeControls notify={notify} />
            </div>
          </div>
        )}

        {section === 'copilot' && <CopilotDetail notify={notify} />}

        {section === 'diagnostics' && (
          <DiagnosticsDetail
            profile={profile}
            onUseTempEmailInProfile={onUseTempEmailInProfile}
            notify={notify}
          />
        )}
      </div>
    </div>
  );
}


function CopilotDetail({ notify }: { notify: (msg: string) => void }) {
  const [pairing, setPairing] = useState<{ code: string; expiresAt: number } | null>(null);
  const [devices, setDevices] = useState<Array<{ name: string; pairedAt: string; lastSeenAt: string | null; tokenSuffix: string }>>([]);
  const [setupOpen, setSetupOpen] = useState(false);
  // hosted-cloud pairing needs the tenant-prefixed backend url — the extension
  // defaults to localhost, and before this surfaced, cloud users were handed a
  // pairing code with no way to know what backend address to enter (the
  // dogfooding session hit exactly this wall). /api/me exists only on the
  // cloud layer; desktop/local users keep the localhost default silently.
  const [cloudBackendUrl, setCloudBackendUrl] = useState<string | null>(null);
  useEffect(() => {
    fetch('/api/me').then((r) => (r.ok ? r.json() : null)).then((me) => {
      if (me?.tenant && typeof me.tenant === 'string') {
        setCloudBackendUrl(`${window.location.origin}/t/${me.tenant}`);
      }
    }).catch(() => { /* not hosted — desktop default applies */ });
  }, []);

  const refresh = async () => {
    try {
      const [codeRes, devRes] = await Promise.all([
        fetch('/api/extension/pairing-code').then((r) => r.json()),
        fetch('/api/extension/devices').then((r) => r.json()),
      ]);
      if (codeRes?.ok) setPairing({ code: codeRes.code, expiresAt: codeRes.expiresAt });
      if (devRes?.ok) setDevices(devRes.devices ?? []);
    } catch { /* backend starting */ }
  };

  useEffect(() => {
    refresh();
    // 5s polling on two endpoints is 24 req/min just for sitting on this page —
    // with the dashboard's own pollers and the extension heartbeat all sharing
    // the cloud layer's per-ip budget, a settings page left open contributed to
    // the self-inflicted 429 storm. 15s keeps pairing feel responsive enough
    // (the user acts in human time) at a third of the budget cost.
    const t = setInterval(refresh, 15000);
    return () => clearInterval(t);
  }, []);

  const rotate = async () => {
    // honesty contract: a failed mutation must NEVER toast success — the
    // eacces incident toasted 'generated' on a 500 and the user-trust damage
    // of a false success is exactly what this product exists to kill.
    try {
      const res = await fetch('/api/extension/pairing-code/rotate', { method: 'POST' });
      const json = await res.json().catch(() => null);
      if (!res.ok || json?.ok === false) {
        notify('Could not generate a code — ' + String(json?.error ?? ('server returned ' + res.status)).slice(0, 120));
        return;
      }
      refresh();
      notify('Fresh pairing code generated');
    } catch {
      notify('Could not generate a code — backend unreachable, try again in a moment');
    }
  };

  const revoke = async (suffix: string) => {
    await fetch('/api/extension/devices/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tokenSuffix: suffix }),
    });
    refresh();
    notify('Device disconnected');
  };

  return (
    <div className="space-y-4 max-w-[860px]" data-testid="settings-copilot-detail">
      <div className="surface-card p-6">
        <h3 className="text-sm font-bold text-[#0F172A] mb-2">Pair the browser extension</h3>
        <p className="text-[13px] text-[#334155] leading-relaxed mb-4">
          The resume-scan Form Fill extension fills application forms inside your own Chrome — using your real browser sessions,
          so portals see you, not an automation framework. You always review and click submit yourself.
        </p>
        <button
          onClick={() => setSetupOpen(true)}
          data-testid="copilot-download-btn"
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0052CC] text-white text-sm font-semibold shadow-[0_4px_14px_rgba(0,82,204,0.25)] hover:bg-[#0747A6] transition-colors mb-5"
        >
          <Puzzle size={15} /> Download Chrome Plugin (.zip)
        </button>
        <PluginSetupModal open={setupOpen} onClose={() => setSetupOpen(false)} notify={notify} />
        <ol className="text-[13px] text-[#334155] leading-relaxed space-y-1.5 mb-5 list-decimal list-inside">
          <li>In Chrome, open <span className="font-mono text-xs bg-[#F1F5F9] px-1.5 py-0.5 rounded">chrome://extensions</span> and enable Developer mode</li>
          <li>Click <b>Load unpacked</b> and choose the <span className="font-mono text-xs bg-[#F1F5F9] px-1.5 py-0.5 rounded">extension/</span> folder inside resume-scan</li>
          <li>Click the resume-scan icon in the toolbar{cloudBackendUrl ? <> — set the backend address to <span className="font-mono text-xs bg-[#F1F5F9] px-1.5 py-0.5 rounded select-all" data-testid="cloud-backend-url">{cloudBackendUrl}</span> and</> : null} enter this code:</li>
        </ol>
        <div className="flex items-center gap-3">
          <div className="font-mono text-2xl font-bold tracking-[0.35em] text-[#0052CC] bg-[#EFF6FF] border border-[#0052CC]/20 rounded-xl px-5 py-3" data-testid="pairing-code">
            {pairing?.code ?? '······'}
          </div>
          <button
            onClick={rotate}
            className="flex items-center gap-1.5 text-xs font-medium text-[#334155] border border-[#E2E8F0] rounded-lg px-3 py-2 hover:bg-[#F8FAFC]"
          >
            <RefreshCw size={13} /> New code
          </button>
        </div>
        <p className="text-[11px] text-[#64748B] mt-2">Single-use, expires in 10 minutes. Generating a new code never disconnects already-paired browsers.</p>
      </div>

      <div className="surface-card p-6">
        <h3 className="text-sm font-bold text-[#0F172A] mb-3">Paired browsers</h3>
        {devices.length === 0 && <p className="text-[13px] text-[#64748B]">No browsers paired yet — once paired, they appear here.</p>}
        <div className="space-y-2">
          {devices.map((d) => (
            <div key={d.tokenSuffix} className="flex items-center justify-between border border-[#E2E8F0] rounded-lg px-3 py-2.5">
              <div className="flex items-center gap-2.5">
                <span className={'w-2 h-2 rounded-full ' + (d.lastSeenAt && Date.now() - new Date(d.lastSeenAt).getTime() < 60000 ? 'bg-emerald-500' : 'bg-[#CBD5E1]')} />
                <div>
                  <div className="text-[13px] font-medium text-[#0F172A]">{d.name}</div>
                  <div className="text-[11px] text-[#64748B]">
                    paired {new Date(d.pairedAt).toLocaleDateString()}
                    {d.lastSeenAt ? ' · last seen ' + new Date(d.lastSeenAt).toLocaleTimeString() : ' · not seen yet'}
                  </div>
                </div>
              </div>
              <button onClick={() => revoke(d.tokenSuffix)} className="text-[#64748B] hover:text-[#991B1B] transition-colors" title="Disconnect">
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="surface-card p-6">
        <h3 className="text-sm font-bold text-[#0F172A] mb-2">How filling works</h3>
        <ul className="space-y-2 text-[13px] text-[#334155] leading-relaxed">
          <li className="flex gap-2"><Check size={14} className="text-emerald-600 mt-0.5 shrink-0" /> Open any supported application page (Lever, Greenhouse, Workday, Ashby, SmartRecruiters, Workable) — a blue Fill with resume-scan button appears.</li>
          <li className="flex gap-2"><Check size={14} className="text-emerald-600 mt-0.5 shrink-0" /> One click fills every empty field with your verified profile and attaches your tailored resume — filled fields glow cobalt so you can review exactly what was written.</li>
          <li className="flex gap-2"><Check size={14} className="text-emerald-600 mt-0.5 shrink-0" /> You read it, fix anything, and click submit yourself. Every fill is logged in your local audit trail.</li>
        </ul>
      </div>
    </div>
  );
}

function DiagnosticsDetail({
  profile,
  onUseTempEmailInProfile,
  notify,
}: {
  profile: ResumeProfile;
  onUseTempEmailInProfile: (email: string) => void;
  notify: (msg: string) => void;
}) {
  const [resources, setResources] = useState<{ cpu?: { cores?: number; model?: string }; ram?: { totalGb?: number; freeGb?: number }; platform?: string } | null>(null);
  const [devToolsOpen, setDevToolsOpen] = useState(false);
  const [services, setServices] = useState<Array<{ id: string; status: string; detail?: string }>>([]);

  useEffect(() => {
    fetch('/api/system/resources').then((r) => r.json()).then(setResources).catch(() => setResources(null));
    fetch('/api/services/status').then((r) => r.json()).then((d) => setServices(d.services ?? [])).catch(() => setServices([]));
  }, []);

  return (
    <div className="space-y-4 max-w-[860px]" data-testid="settings-diagnostics-detail">
      <div className="surface-card p-5">
        <h3 className="text-sm font-bold text-[#0F172A] mb-3">Hardware</h3>
        {resources ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[13px] text-[#334155] tabular-nums">
            <div>CPU cores: <strong>{resources.cpu?.cores || '—'}</strong></div>
            <div>Total RAM: <strong>{resources.ram?.totalGb ?? '—'} GB</strong></div>
            <div>Free RAM: <strong>{resources.ram?.freeGb ?? '—'} GB</strong></div>
          </div>
        ) : (
          <p className="text-xs text-[#64748B]">Hardware information unavailable.</p>
        )}
      </div>
      <div className="surface-card p-5">
        <h3 className="text-sm font-bold text-[#0F172A] mb-3">Services</h3>
        <div className="space-y-1.5">
          {services.length === 0 && <p className="text-xs text-[#64748B]">Service status unavailable.</p>}
          {services.map((svc) => (
            <div key={svc.id} className="flex items-center gap-2 text-[13px] text-[#334155]">
              <span className={`w-1.5 h-1.5 rounded-full ${svc.status === 'online' ? 'bg-emerald-500' : 'bg-[#D97706]'}`} />
              <span className="font-medium">{svc.id}</span>
              <span className="text-xs text-[#64748B]">{svc.status}{svc.detail ? ` — ${svc.detail.replace(/fetch failed|TypeError[^,;]*/gi, 'not reachable')}` : ''}</span>
            </div>
          ))}
        </div>
      </div>
      <DataPurgeControls notify={notify} />
      <div className="border-t border-[#E2E8F0] pt-4">
        <button
          onClick={() => setDevToolsOpen((v) => !v)}
          className="flex items-center gap-2 text-[11px] font-medium text-[#64748B] uppercase tracking-wider mb-3 hover:text-[#0F172A] transition-colors"
          data-testid="dev-tools-toggle"
        >
          <span className={`inline-block transition-transform ${devToolsOpen ? 'rotate-90' : ''}`}>▸</span>
          Developer tooling — form-mapping engines and end-to-end test harness
        </button>
        {devToolsOpen && (
          <FormIntelligencePanel
            profile={profile}
            onUseTempEmailInProfile={onUseTempEmailInProfile}
            notify={notify}
          />
        )}
      </div>
    </div>
  );
}
