import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Orbit, FileCheck, Zap, X, Clapperboard, Home, FileText, Target, FlaskConical, Settings, BarChart3 } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import type { AccountItem, ApplicationRecord, AutoApplyConfig, NamedProfile, ResumeProfile, ScannerStage, WorkspaceMode } from './types';
import { DEFAULT_ACCOUNTS, DEFAULT_AUTO_APPLY_CONFIG, EMPTY_PROFILE, PROFILE_TAB_COLORS, buildPresetProfiles } from './data/defaults';
import type { ProfileTabOps } from './components/ProfileStage';
import { getState, putState } from './lib/api';
import { initWasmEngine, getWasmEngineState, analyzeResume } from './wasm/engine';
import { ScannerWorkspace } from './components/ScannerWorkspace';
import { AddAccountModal } from './components/AddAccountModal';
import { ApplicationsDrawer } from './components/ApplicationsDrawer';
import { AccountsLabDrawer } from './components/AccountsLabDrawer';
import type { ScannerStageCompositionProps } from './motion/ScannerStageComposition';

const MotionBanner = lazy(() =>
  import('./motion/MotionBanner').then((m) => ({ default: m.MotionBanner }))
);

interface Toast {
  id: number;
  message: string;
}

let toastId = 0;

const RAIL_ITEMS: Array<{ id: WorkspaceMode; label: string; icon: 'home' | 'file' | 'target' | 'zap' | 'chart' | 'flask' }> = [
  { id: 'status', label: 'Status', icon: 'home' },
  { id: 'studio', label: 'Resume Gallery', icon: 'file' },
  { id: 'market', label: 'Market & .hbs', icon: 'target' },
  { id: 'autopilot', label: 'Auto-Apply', icon: 'zap' },
  { id: 'analytics', label: 'Analytics', icon: 'chart' },
  { id: 'ailab', label: 'AI Lab', icon: 'flask' },
];

function RailIcon({ icon, size = 27 }: { icon: string; size?: number }) {
  switch (icon) {
    case 'home': return <Home size={size} strokeWidth={1.9} />;
    case 'file': return <FileText size={size} strokeWidth={1.9} />;
    case 'target': return <Target size={size} strokeWidth={1.9} />;
    case 'zap': return <Zap size={size} strokeWidth={1.9} />;
    case 'chart': return <BarChart3 size={size} strokeWidth={1.9} />;
    default: return <FlaskConical size={size} strokeWidth={1.9} />;
  }
}

export default function App() {
  const [accounts, setAccounts] = useState<AccountItem[]>(DEFAULT_ACCOUNTS);
  const [profiles, setProfiles] = useState<NamedProfile[]>(() => [
    { id: 'np-starter', tabName: 'My Profile', color: PROFILE_TAB_COLORS[0], profile: { ...EMPTY_PROFILE } },
  ]);
  const [activeProfileId, setActiveProfileId] = useState('np-starter');
  const [applications, setApplications] = useState<ApplicationRecord[]>([]);
  const [autoApplyConfig, setAutoApplyConfig] = useState<AutoApplyConfig>(DEFAULT_AUTO_APPLY_CONFIG);
  const [scannerStage, setScannerStage] = useState<ScannerStage>('profile');
  const [otpAwaitingCount, setOtpAwaitingCount] = useState(0);

  useEffect(() => {
    const handler = (e: Event) => setOtpAwaitingCount((e as CustomEvent<{ count: number }>).detail?.count ?? 0);
    window.addEventListener('orbit:otp-awaiting', handler);
    return () => window.removeEventListener('orbit:otp-awaiting', handler);
  }, []);
  const [mode, setMode] = useState<WorkspaceMode>('status');
  const [activeAccountId, setActiveAccountId] = useState(DEFAULT_ACCOUNTS[0]?.id ?? '');
  const [showAddAccount, setShowAddAccount] = useState(false);
  const [showApplications, setShowApplications] = useState(false);
  const [accountsDrawerOpen, setAccountsDrawerOpen] = useState(false);
  const [reelOpen, setReelOpen] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [wasmReady, setWasmReady] = useState<'wasm' | 'js-fallback' | null>(null);
  const [telemetry, setTelemetry] = useState<ScannerStageCompositionProps | null>(null);

  const saveTimer = useRef<number | null>(null);
  const gateRef = useRef(false);

  const isDesktop = Boolean(window.orbitDesktop?.isDesktop);

  const notify = useCallback((message: string) => {
    const id = ++toastId;
    setToasts((t) => [...t, { id, message }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3200);
  }, []);

  // Init WASM + load persisted state
  useEffect(() => {
    void (async () => {
      const wasmMode = await initWasmEngine();
      setWasmReady(wasmMode);
      const { state, source } = await getState();
      if (state) {
        if (Array.isArray(state.accounts) && state.accounts.length > 0) {
          const missing = DEFAULT_ACCOUNTS.filter((d) => !state.accounts.some((a) => a.id === d.id));
          setAccounts([...state.accounts, ...missing]);
        }
        if (Array.isArray(state.profiles) && state.profiles.length > 0) {
          setProfiles(state.profiles.map((np, i) => ({
            ...np,
            color: np.color || PROFILE_TAB_COLORS[i % PROFILE_TAB_COLORS.length],
            profile: { ...EMPTY_PROFILE, ...np.profile },
          })));
          if (state.activeProfileId && state.profiles.some((np) => np.id === state.activeProfileId)) {
            setActiveProfileId(state.activeProfileId);
          } else {
            setActiveProfileId(state.profiles[0].id);
          }
        } else if (state.profile) {
          setProfiles([{ id: 'np-starter', tabName: 'My Profile', color: PROFILE_TAB_COLORS[0], profile: { ...EMPTY_PROFILE, ...state.profile } }]);
        }
        if (Array.isArray(state.applications)) setApplications(state.applications);
        if (state.autoApplyConfig) setAutoApplyConfig({ ...DEFAULT_AUTO_APPLY_CONFIG, ...state.autoApplyConfig });
        if (source === 'local') notify('API unreachable — restored workspace from local backup');
      }
      setLoaded(true);
    })();
  }, [notify]);

  // Keep account selection valid after persisted state/account deletion.
  useEffect(() => {
    if (accounts.length === 0) return;
    if (!accounts.some((a) => a.id === activeAccountId)) setActiveAccountId(accounts[0].id);
  }, [accounts, activeAccountId]);

  // Debounced autosave
  useEffect(() => {
    if (!loaded) return;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      void putState({ accounts, profile: null, profiles, activeProfileId, applications, autoApplyConfig });
    }, 1200);
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
    };
  }, [accounts, profiles, activeProfileId, applications, autoApplyConfig, loaded]);

  useEffect(() => {
    if (!reelOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setReelOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [reelOpen]);

  // Global pillar shortcuts: 1 = Status, 2 = Resume, 3 = Market, 4 = Autopilot, 5 = AI Lab
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || el?.isContentEditable) return;
      if (e.key === '1') setMode('status');
      else if (e.key === '2') setMode('studio');
      else if (e.key === '3' && !gateRef.current) setMode('market');
      else if (e.key === '4' && !gateRef.current) setMode('autopilot');
      else if (e.key === '5') setMode('analytics');
      else if (e.key === '6') setAccountsDrawerOpen(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const activeNamedProfile = profiles.find((np) => np.id === activeProfileId) ?? profiles[0];
  const profile = activeNamedProfile.profile;
  const profileGateActive = !profile.fullName.trim() || !profile.email.trim();
  gateRef.current = profileGateActive;
  const guardMode = useCallback(
    (m: WorkspaceMode): boolean => {
      if (profileGateActive && (m === 'market' || m === 'autopilot')) {
        notify('Build your profile first — Market and Autopilot unlock once it is ready');
        setMode('status');
        return false;
      }
      return true;
    },
    [profileGateActive, notify]
  );
  const activeAnalysis = useMemo(() => analyzeResume(profile), [profile]);

  const setActiveProfileData = useCallback(
    (p: ResumeProfile) => {
      setProfiles((ps) => ps.map((np) => (np.id === activeProfileId ? { ...np, profile: p } : np)));
    },
    [activeProfileId]
  );

  const newTabId = () => `np-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  const profileTabOps: ProfileTabOps = useMemo(
    () => ({
      onSwitchTab: (id) => setActiveProfileId(id),
      onRenameTab: (id, name) => {
        setProfiles((ps) => ps.map((np) => (np.id === id ? { ...np, tabName: name } : np)));
      },
      onDuplicateTab: (id) => {
        setProfiles((ps) => {
          const src = ps.find((np) => np.id === id);
          if (!src) return ps;
          const idNew = newTabId();
          const clone: NamedProfile = {
            id: idNew,
            tabName: `${src.tabName} copy`,
            color: PROFILE_TAB_COLORS[ps.length % PROFILE_TAB_COLORS.length],
            profile: { ...src.profile, experience: src.profile.experience.map((e) => ({ ...e })), skills: [...src.profile.skills] },
          };
          setActiveProfileId(idNew);
          return [...ps, clone];
        });
      },
      onDeleteTab: (id) => {
        setProfiles((ps) => {
          if (ps.length <= 1) return ps;
          const remaining = ps.filter((np) => np.id !== id);
          if (activeProfileId === id) setActiveProfileId(remaining[0].id);
          return remaining;
        });
        notify('Profile tab deleted');
      },
      onAddCustomTab: (tabName, p) => {
        const idNew = newTabId();
        const np: NamedProfile = {
          id: idNew,
          tabName,
          color: PROFILE_TAB_COLORS[profiles.length % PROFILE_TAB_COLORS.length],
          profile: { ...p },
        };
        setProfiles((ps) => [...ps, np]);
        setActiveProfileId(idNew);
        notify('Added profile tab "' + tabName + '"');
      },
      onAddTab: (choice) => {
        if (choice === 'clone') {
          profileTabOps.onDuplicateTab(activeProfileId);
          return;
        }
        const idNew = newTabId();
        let np: NamedProfile;
        if (choice.startsWith('preset:')) {
          const presetId = choice.slice('preset:'.length);
          const preset = buildPresetProfiles().find((p) => p.id === presetId);
          if (!preset) return;
          np = { ...preset, id: idNew, color: PROFILE_TAB_COLORS[profiles.length % PROFILE_TAB_COLORS.length] };
        } else {
          np = {
            id: idNew,
            tabName: `Profile ${profiles.length + 1}`,
            color: PROFILE_TAB_COLORS[profiles.length % PROFILE_TAB_COLORS.length],
            profile: { ...EMPTY_PROFILE },
          };
        }
        setProfiles((ps) => [...ps, np]);
        setActiveProfileId(idNew);
        notify(`Added profile tab "${np.tabName}"`);
      },
    }),
    [activeProfileId, profiles.length, notify]
  );

  const updateAccount = useCallback((updated: AccountItem) => {
    setAccounts((accs) => accs.map((a) => (a.id === updated.id ? updated : a)));
  }, []);

  const deleteAccount = useCallback(
    (id: string) => {
      setAccounts((accs) => accs.filter((a) => a.id !== id));
      notify('Account removed');
    },
    [notify]
  );

  const syncToProfile = useCallback(
    (patch: Partial<ResumeProfile>) => {
      setProfiles((ps) =>
        ps.map((np) => (np.id === activeProfileId ? { ...np, profile: { ...np.profile, ...patch, approved: false } } : np))
      );
    },
    [activeProfileId]
  );

  const openAccountInDrawer = useCallback((id: string) => {
    setActiveAccountId(id);
    setAccountsDrawerOpen(true);
  }, []);

  const openInLinkedIn = useCallback(
    (url: string) => {
      const linkedin = accounts.find((a) => a.provider === 'linkedin');
      if (!linkedin) {
        window.open(url, '_blank', 'noopener');
        return;
      }
      updateAccount({ ...linkedin, url });
      openAccountInDrawer(linkedin.id);
      notify('Opening job in LinkedIn account');
    },
    [accounts, updateAccount, openAccountInDrawer, notify]
  );

  const openEmailAccount = useCallback(() => {
    const emailAcct =
      accounts.find((x) => x.provider === 'google') ??
      accounts.find((x) => x.provider === 'hotmail') ??
      accounts.find((x) => x.provider === 'email') ??
      accounts[0];
    if (emailAcct) {
      openAccountInDrawer(emailAcct.id);
      notify(`Opened ${emailAcct.label} — check for the verification code`);
    }
  }, [accounts, openAccountInDrawer, notify]);

  const addAccount = useCallback(
    (account: AccountItem) => {
      setAccounts((accs) => [...accs, account]);
      openAccountInDrawer(account.id);
      notify(`Added ${account.label}`);
    },
    [openAccountInDrawer, notify]
  );

  const engineState = wasmReady ? getWasmEngineState() : null;
  const connectedCount = accounts.filter((a) => a.status === 'connected').length;
  void activeAnalysis;

  return (
    <div className="h-screen w-screen overflow-hidden relative bg-[#F8F9FA] text-[#1F2937] font-sans">

      <div className="relative z-10 flex flex-col h-full">
        {/* Slim 48px top bar — logo left, status/actions right */}
        <header className="shrink-0 h-12 bg-[#E5E8EC] flex items-center gap-3 px-4 relative z-40">
          <div className="flex items-center gap-2 pl-4 shrink-0">
            <span className="w-7 h-7 rounded-lg bg-[#0066CC] text-white flex items-center justify-center shrink-0">
              <Orbit size={15} />
            </span>
            <span className="font-display text-sm font-bold tracking-tight text-[#1F2937] shrink-0">OrbitApply</span>
          </div>

          <div className="flex-1" />

          <div className="flex items-center justify-end gap-1.5 shrink-0">
            <button
              onClick={() => setAccountsDrawerOpen(true)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-[#F1F3F5] font-mono text-[11px] tracking-wide text-[#1F2937] hover:bg-[#E2E6EA] transition-colors whitespace-nowrap"
              title="Open Accounts & AI Lab"
            >
              <span className={`w-1.5 h-1.5 rounded-full ${connectedCount > 0 ? 'bg-emerald-500' : 'bg-[#D97706]'}`} />
              {connectedCount}/{accounts.length} accounts · engines
              <span className={`w-1.5 h-1.5 rounded-full ${engineState?.mode === 'wasm' ? 'bg-emerald-500' : 'bg-[#D97706]'}`} />
            </button>
            <button
              onClick={() => setReelOpen((v) => !v)}
              className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${
                reelOpen ? 'bg-[#0066CC] text-white' : 'text-[#5B6470] hover:bg-[#F1F3F5] hover:text-[#1F2937]'
              }`}
              title="Toggle telemetry reel"
            >
              <Clapperboard size={15} />
            </button>
            <button
              onClick={() => setShowAddAccount(true)}
              className="w-8 h-8 rounded-lg text-[#5B6470] hover:bg-[#F1F3F5] hover:text-[#1F2937] flex items-center justify-center transition-colors"
              title="Settings — add account"
            >
              <Settings size={15} />
            </button>
            <button
              onClick={() => setShowApplications(true)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#1F2937] hover:bg-[#F1F3F5] transition-colors whitespace-nowrap"
            >
              <FileCheck size={13} /> Applications ({applications.length})
            </button>
          </div>
        </header>

        <div className="flex-1 min-h-0 flex">
          {/* Fixed left vertical icon rail — 88px, flush */}
          <nav className="w-[88px] shrink-0 bg-[#E5E8EC] flex flex-col items-stretch pt-1" aria-label="Workspace pillars">
            {RAIL_ITEMS.map((item, idx) => {
              const isLab = item.id === 'ailab';
              const locked = profileGateActive && (item.id === 'market' || item.id === 'autopilot');
              const active = isLab ? accountsDrawerOpen : mode === item.id;
              return (
                <button
                  key={item.id}
                  data-testid={`rail-${item.id}`}
                  data-locked={locked || undefined}
                  onClick={() => {
                    if (isLab) {
                      setAccountsDrawerOpen(true);
                      return;
                    }
                    if (locked) {
                      guardMode(item.id);
                      return;
                    }
                    setMode(item.id);
                  }}
                  className={`flex flex-col items-center justify-center gap-1.5 py-4 min-h-[78px] transition-colors duration-150 ${
                    locked
                      ? 'text-[#1F2937]/30 cursor-not-allowed'
                      : active
                        ? 'bg-white text-[#1F2937]'
                        : 'text-[#1F2937]/70 hover:text-[#1F2937]'
                  }`}
                  title={locked ? `${item.label} — locked until your profile is ready` : `${item.label} (${idx + 1})`}
                >
                  <span className="relative">
                    <RailIcon icon={item.icon} />
                    {item.id === 'autopilot' && otpAwaitingCount > 0 && (
                      <span
                        data-testid="rail-otp-badge"
                        className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-0.5 rounded-full bg-[#F59E0B] text-white text-[9px] font-bold font-mono flex items-center justify-center animate-pulse"
                        title={`${otpAwaitingCount} workflow${otpAwaitingCount === 1 ? '' : 's'} waiting for OTP input`}
                      >
                        {otpAwaitingCount}
                      </span>
                    )}
                  </span>
                  <span className="text-[10px] leading-tight text-center text-inherit px-1 w-full max-w-[84px] break-words">{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Mode workspace */}
          <main className="flex-1 min-w-0 min-h-0 relative">
            <ScannerWorkspace
              mode={mode}
              onModeChange={setMode}
              profile={profile}
              accounts={accounts}
              applications={applications}
              autoApplyConfig={autoApplyConfig}
              scannerStage={scannerStage}
              onStageChange={setScannerStage}
              onProfileChange={setActiveProfileData}
              onConfigChange={setAutoApplyConfig}
              onApplicationSubmitted={(app) => setApplications((apps) => [...apps, app])}
              onOpenInLinkedIn={openInLinkedIn}
              onOpenEmailAccount={openEmailAccount}
              notify={notify}
              profiles={profiles}
              activeProfileId={activeProfileId}
              tabOps={profileTabOps}
              onTelemetryChange={setTelemetry}
            />
          </main>
        </div>
      </div>

      {/* Opt-in Remotion telemetry reel popover (not part of the persistent layout) */}
      <AnimatePresence>
        {reelOpen && (
          <>
            <button aria-label="Close telemetry reel" className="fixed inset-0 z-[45] cursor-default" onClick={() => setReelOpen(false)} />
            <motion.div
              initial={{ opacity: 0, y: -8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.98 }}
              transition={{ type: 'spring', stiffness: 380, damping: 32 }}
              className="fixed top-[72px] right-6 z-[50] w-[min(780px,calc(100vw-48px))]"
            >
              <Suspense fallback={<div className="surface-card p-4 text-xs text-[#5B6470]">Loading telemetry reel…</div>}>
                {telemetry ? (
                  <MotionBanner {...telemetry} />
                ) : (
                  <div className="surface-card p-4 text-xs text-[#5B6470]">Telemetry reel initializing…</div>
                )}
              </Suspense>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Toasts — white Level-1 cards, top-right */}
      <div className="fixed top-[72px] right-6 z-[90] space-y-2 w-80 pointer-events-none">
        <AnimatePresence>
          {toasts.slice(-2).map((t) => (
            <motion.div
              key={t.id}
              layout
              initial={{ opacity: 0, x: 40, scale: 0.96 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 40, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 400, damping: 30 }}
              className="pointer-events-auto relative overflow-hidden rounded-lg bg-white px-3 py-2.5 flex items-start gap-2.5"
              style={{ boxShadow: '0 1px 2px rgba(16,24,40,0.04), 0 8px 24px -4px rgba(16,24,40,0.05)' }}
            >
              <Zap size={13} className="text-[#0066CC] mt-0.5 shrink-0" />
              <span className="flex-1 text-xs text-[#1F2937] leading-snug">{t.message}</span>
              <button
                onClick={() => setToasts((ts) => ts.filter((x) => x.id !== t.id))}
                className="text-[#5B6470] hover:text-[#1F2937] shrink-0 -mt-0.5"
              >
                <X size={12} />
              </button>
              <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#F1F3F5]">
                <div className="h-full bg-gradient-to-r from-[#0066CC] to-[#0066CC] toast-timer-bar" />
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      {showAddAccount && <AddAccountModal onAdd={addAccount} onClose={() => setShowAddAccount(false)} />}
      <ApplicationsDrawer applications={applications} open={showApplications} onClose={() => setShowApplications(false)} />
      <AccountsLabDrawer
        open={accountsDrawerOpen}
        onClose={() => setAccountsDrawerOpen(false)}
        accounts={accounts}
        activeAccountId={activeAccountId}
        onSelectAccount={setActiveAccountId}
        onUpdateAccount={updateAccount}
        onDeleteAccount={deleteAccount}
        onSyncToProfile={syncToProfile}
        profile={profile}
        onUseTempEmailInProfile={(email) => setActiveProfileData({ ...profile, email, approved: false })}
        notify={notify}
      />
      <span className="hidden">{isDesktop ? 'desktop' : 'cloud'}</span>
    </div>
  );
}
