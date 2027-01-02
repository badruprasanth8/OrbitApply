import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FileCheck, Zap, X, Home, FileText, Target, Settings, BarChart3, Check, ChevronDown, UserRound, Plus, Sparkles, Lock, AlertTriangle, Trash2, Copy } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import type { AccountItem, ApplicationRecord, AutoApplyConfig, GuidedWorkflowId, NamedProfile, ResumeProfile, ScannerStage, WorkspaceMode } from './types';
import { DEFAULT_ACCOUNTS, DEFAULT_AUTO_APPLY_CONFIG, EMPTY_PROFILE, PROFILE_TAB_COLORS, buildPresetProfiles } from './data/defaults';
import type { ProfileTabOps } from './components/ProfileStage';
import { getState, saveStateFireAndForget, savesSuppressed } from './lib/api';
import NotificationBell from './components/NotificationBell';
import { deepLink } from './lib/deepLink';
import type { Persona } from './lib/persona';
import { WorkspaceSwitch } from './hiring/WorkspaceSwitch';
import { HostedAccountMenu } from './components/HostedAccountMenu';
import { HiringIcon } from './hiring/icons';
import { initWasmEngine, getWasmEngineState, analyzeResume } from './wasm/engine';
import { ScannerWorkspace } from './components/ScannerWorkspace';
import { AddAccountModal } from './components/AddAccountModal';
import { ApplicationsDrawer, isPracticeApplication } from './components/ApplicationsDrawer';
import { SettingsPage } from './components/SettingsPage';
import { PluginSetupModal } from './components/PluginSetupModal';
import { NotificationBellCenter } from './components/NotificationBellCenter';
import { UpdateReadyBanner } from './components/UpdateReadyBanner';
import { ManagedQueueBanner } from './components/ManagedQueueBanner';
import { ByokOnboarding } from './components/ByokOnboarding';
import { CapHitBanner } from './components/CapHitBanner';
import { CommandPalette, type PaletteCommand } from './components/CommandPalette';
import { WORKFLOW_SUMMARIES } from './components/WorkflowCommandHub';
import type { ScannerStageCompositionProps } from './motion/ScannerStageComposition';
import resumeScanIcon from './assets/resume-scan-icon.png';

const MotionBanner = lazy(() =>
  import('./motion/MotionBanner').then((m) => ({ default: m.MotionBanner }))
);

interface Toast {
  id: number;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

type ServiceProbeState = 'unknown' | 'online' | 'offline';

let toastId = 0;

const RAIL_ITEMS: Array<{ id: WorkspaceMode; label: string; icon: 'home' | 'file' | 'sparkles' | 'target' | 'zap' | 'chart' | 'flask' }> = [
  { id: 'status', label: 'Overview', icon: 'home' },
  { id: 'studio', label: 'Profiles', icon: 'file' },
  { id: 'ai-editor', label: 'AI Editor', icon: 'sparkles' },
  { id: 'market', label: 'Jobs', icon: 'target' },
  { id: 'autopilot', label: 'Apply', icon: 'zap' },
  { id: 'analytics', label: 'Activity', icon: 'chart' },
  { id: 'ailab', label: 'Settings', icon: 'flask' },
];

function RailIcon({ icon, size = 27 }: { icon: string; size?: number }) {
  switch (icon) {
    case 'home': return <Home size={size} strokeWidth={1.9} />;
    case 'file': return <FileText size={size} strokeWidth={1.9} />;
    case 'sparkles': return <Sparkles size={size} strokeWidth={1.9} />;
    case 'target': return <Target size={size} strokeWidth={1.9} />;
    case 'zap': return <Zap size={size} strokeWidth={1.9} />;
    case 'chart': return <BarChart3 size={size} strokeWidth={1.9} />;
    default: return <Settings size={size} strokeWidth={1.9} />;
  }
}

export default function App({ active, onSwitchWorkspace }: { active: boolean; onSwitchWorkspace: (p: Persona) => void }) {
  const [accounts, setAccounts] = useState<AccountItem[]>(DEFAULT_ACCOUNTS);
  const [manageProfilesOpen, setManageProfilesOpen] = useState(false);
  const [profiles, setProfiles] = useState<NamedProfile[]>(() => [
    { id: 'np-starter', tabName: 'My Profile', color: PROFILE_TAB_COLORS[0], profile: { ...EMPTY_PROFILE } },
  ]);
  const [activeProfileId, setActiveProfileId] = useState('np-starter');
  const [applications, setApplications] = useState<ApplicationRecord[]>([]);
  const [autoApplyConfig, setAutoApplyConfig] = useState<AutoApplyConfig>(DEFAULT_AUTO_APPLY_CONFIG);
  const [scannerStage, setScannerStage] = useState<ScannerStage>('profile');
  const [otpAwaitingCount, setOtpAwaitingCount] = useState(0);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [workflowFocus, setWorkflowFocus] = useState<{ id: GuidedWorkflowId; nonce: number } | null>(null);

  useEffect(() => {
    const handler = (e: Event) => setOtpAwaitingCount((e as CustomEvent<{ count: number }>).detail?.count ?? 0);
    window.addEventListener('orbit:otp-awaiting', handler);
    return () => window.removeEventListener('orbit:otp-awaiting', handler);
  }, []);

  // deep-link initial mode — the docs portal's "Try in AI Editor →" buttons
  // open /?mode=ai-editor&cat=X&prompt=Y; captured once at module load
  const [mode, setMode] = useState<WorkspaceMode>(() =>
    deepLink.mode && ['status', 'studio', 'ai-editor', 'workflows', 'market', 'autopilot', 'analytics', 'ailab'].includes(deepLink.mode)
      ? (deepLink.mode as WorkspaceMode)
      : 'status',

  );
  const [activeAccountId, setActiveAccountId] = useState(DEFAULT_ACCOUNTS[0]?.id ?? '');
  const [showAddAccount, setShowAddAccount] = useState(false);
  const [showApplications, setShowApplications] = useState(false);
  const [reelOpen, setReelOpen] = useState(false);
  const [pluginSetupOpen, setPluginSetupOpen] = useState(false);
  const [settingsDeepLink, setSettingsDeepLink] = useState<'email' | 'ai' | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [wasmReady, setWasmReady] = useState<'wasm' | 'js-fallback' | null>(null);
  const [telemetry, setTelemetry] = useState<ScannerStageCompositionProps | null>(null);
  const [serviceHealth, setServiceHealth] = useState<{
    backend: ServiceProbeState;
    ai: ServiceProbeState;
    detail: string | null;
  }>({ backend: 'unknown', ai: 'unknown', detail: null });

  const saveTimer = useRef<number | null>(null);
  const gateRef = useRef(false);

  const isDesktop = Boolean(window.orbitDesktop?.isDesktop);

  // Reflect the workspace mode into the URL so a reload lands back on the same
  // screen. The module-load capture in lib/deepLink reads it back before
  // scrubbing; one-shot params (prompt/cat) are never rewritten, so their
  // fire-once semantics are untouched. The param only exists while the
  // candidate workspace is ACTIVE: resolvePersona treats any mode link as
  // candidate, so a stale param written before switching to Hiring would
  // override the remembered employer choice on the next reload.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (!active) {
      if (!params.has('mode')) return;
      params.delete('mode');
    } else {
      if (params.get('mode') === mode) return;
      params.set('mode', mode);
    }
    const rest = params.toString();
    window.history.replaceState({}, '', rest ? `${window.location.pathname}?${rest}` : window.location.pathname);
  }, [mode, active]);

  const notify = useCallback((message: string, action?: { label: string; run: () => void }) => {
    const id = ++toastId;
    setToasts((t) => {
      // identical ACTIONLESS messages never stack — double-fired nudges
      // (remounts, listener overlap) must not render the same toast twice.
      // toasts carrying actions always land: two deletes produce identical
      // text but each Undo restores a different profile.
      if (!action && t.some((x) => x.message === message && !x.actionLabel)) return t;
      return [...t, { id, message, actionLabel: action?.label, onAction: action?.run }];
    });
    // 3.2s was too fast to actually read a longer error — the sweep missed
    // rejection toasts entirely. scale with message length inside sane bounds.
    const readingMs = Math.min(8000, Math.max(4500, 2500 + message.length * 45));
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), action ? readingMs + 2500 : readingMs);
  }, []);

  // multi-tab convergence: another tab or device committed workspace state
  // while this one was editing. the server rejected our stale write (409) and
  // the storage layer already refreshed localStorage — pull the truth into
  // react state and tell the user exactly what happened to their edit.
  useEffect(() => {
    const onConflict = () => {
      void getState().then(({ state }) => {
        if (!state) return;
        if (Array.isArray(state.accounts)) setAccounts(state.accounts as typeof accounts);
        if (Array.isArray(state.profiles)) setProfiles(state.profiles as typeof profiles);
        if (Array.isArray(state.applications)) setApplications(state.applications);
        if (state.autoApplyConfig) setAutoApplyConfig(state.autoApplyConfig as typeof autoApplyConfig);
        if (typeof state.activeProfileId === 'string') setActiveProfileId(state.activeProfileId);
        notify('Workspace updated in another tab or device — refreshed to the latest version; your last unsynced edit was not kept.');
      });
    };
    window.addEventListener('resume-scan:state-conflict', onConflict);
    return () => window.removeEventListener('resume-scan:state-conflict', onConflict);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notify]);

  // ---- real-time extension sync: SSE stream + pairing-device freshness ----
  const [extensionConnected, setExtensionConnected] = useState(false);
  useEffect(() => {
    let es: EventSource | null = null;
    let closed = false;
    const connect = () => {
      if (closed) return;
      es = new EventSource('/api/events');
      es.onmessage = (ev) => {
        try {
          const evt = JSON.parse(ev.data) as { type: string; payload?: { applicationId?: string; jobTitle?: string; company?: string } };
          if (evt.type === 'EXTENSION_PAIRED' || evt.type === 'FILL_STARTED' || evt.type === 'FIELDS_POPULATED') {
            setExtensionConnected(true);
          }
          if (evt.type === 'USER_CONFIRMED_SUBMITTED') {
            setExtensionConnected(true);
            // Pull the fresh state so the new application row lands in memory —
            // critical because autosave would otherwise overwrite it on next keystroke.
            void getState().then(({ state }) => {
              if (state && Array.isArray(state.applications)) setApplications(state.applications);
            });
            notify(`Application recorded${evt.payload?.company ? ` — ${evt.payload.company}` : ''} (confirmed by you in the browser)`);
          }
        } catch { /* malformed frame — ignore */ }
      };
      es.onerror = () => {
        es?.close();
        es = null;
        if (!closed) window.setTimeout(connect, 5000); // calm reconnect
      };
    };
    connect();
    // pairing freshness — the extension heartbeats every ~30s; a device seen in
    // the last 2 minutes is live.
    const pollDevices = async () => {
      try {
        const res = await fetch('/api/extension/devices');
        const json = await res.json();
        const devices = Array.isArray(json?.devices) ? json.devices : [];
        const fresh = devices.some((d: { lastSeenAt?: string }) => d.lastSeenAt && Date.now() - +new Date(d.lastSeenAt) < 2 * 60 * 1000);
        setExtensionConnected(fresh);
      } catch { /* backend down — pill stays off */ }
    };
    pollDevices();
    const interval = window.setInterval(pollDevices, 30000);
    return () => {
      closed = true;
      es?.close();
      window.clearInterval(interval);
    };
  }, [notify]);

  // Continuous service health: workspace data is local-first, but users must
  // know when live backend/AI features are degraded instead of silently stale.
  useEffect(() => {
    let cancelled = false;
    const poll = async () => {
      try {
        const health = await fetch('/api/health', { cache: 'no-store' });
        if (!health.ok) throw new Error(`backend ${health.status}`);
        let ai: ServiceProbeState = 'offline';
        let detail: string | null = null;
        try {
          const res = await fetch('/api/ai/provider-status', { cache: 'no-store' });
          if (res.status === 401 || res.status === 403) {
            // session expiry is not an inference outage — the main api client
            // redirects to login on 401s, but this raw probe bypassed it and
            // mislabeled dead sessions as 'local model offline' on hosted
            // tenants that have no local model at all. same remedy.
            if (window.location.hostname.endsWith('resume-scan.com') && !window.location.pathname.startsWith('/login')) {
              window.location.href = `/login?reason=expired&return=${encodeURIComponent(window.location.pathname)}`;
            }
            return;
          }
          const provider = await res.json();
          ai = provider?.connected ? 'online' : 'offline';
          detail = provider?.detail ?? null;
        } catch {
          detail = 'AI provider status unavailable';
        }
        if (!cancelled) setServiceHealth({ backend: 'online', ai, detail });
      } catch {
        if (!cancelled) setServiceHealth({ backend: 'offline', ai: 'unknown', detail: null });
      }
    };
    void poll();
    const interval = window.setInterval(poll, 5000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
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
      if (savesSuppressed()) return;
      void saveStateFireAndForget({ accounts, profile: null, profiles, activeProfileId, applications, autoApplyConfig });
    }, 1200);
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
    };
  }, [accounts, profiles, activeProfileId, applications, autoApplyConfig, loaded]);

  // Flush the pending debounced save when the tab hides or the window closes,
  // so the 1.2 s debounce window can never silently drop the last edit.
  const pendingSave = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!loaded) { pendingSave.current = null; return; }
    pendingSave.current = () => {
      void saveStateFireAndForget({ accounts, profile: null, profiles, activeProfileId, applications, autoApplyConfig });
    };
  }, [accounts, profiles, activeProfileId, applications, autoApplyConfig, loaded]);
  useEffect(() => {
    const flush = () => {
      if (savesSuppressed()) return;
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
      pendingSave.current?.();
    };
    const onVisibility = () => { if (document.visibilityState === 'hidden') flush(); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flush);
    };
  }, []);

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
    if (!active) return;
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
      else if (e.key === '6') setMode('ailab');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active]);

  // ⌘K / Ctrl+K command palette — fires even from inside inputs (standard palette behavior).
  useEffect(() => {
    if (!active) {
      setPaletteOpen(false);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active]);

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

  // ⌘K palette commands: pillar navigation (gated items stay visible with a lock glyph)
  // + every guided workflow from WorkflowCommandHub (deep-linked via workflowFocus).
  const paletteCommands = useMemo<PaletteCommand[]>(() => {
    const nav: PaletteCommand[] = RAIL_ITEMS.map((item) => {
      const locked = profileGateActive && (item.id === 'market' || item.id === 'autopilot');
      return {
        id: `go-${item.id}`,
        group: 'Navigate',
        title: `Go to ${item.label}`,
        hint: locked ? 'Locked — add your name + email in Profiles first' : undefined,
        icon: <RailIcon icon={item.icon} size={15} />,
        locked,
        run: () => {
          if (guardMode(item.id)) setMode(item.id);
        },
      };
    });
    const workflows: PaletteCommand[] = WORKFLOW_SUMMARIES.map((w) => {
      const needsProfile = w.id === 'market-scan' || w.id === 'full-autopilot';
      const locked = profileGateActive && needsProfile;
      return {
        id: `wf-${w.id}`,
        group: 'Guided Workflows',
        title: w.title,
        hint: locked ? 'Locked until your profile is ready' : w.blurb,
        icon: w.icon,
        locked,
        run: () => {
          if (locked) {
            notify('Build your profile first — this workflow unlocks once it is ready');
            return;
          }
          setWorkflowFocus({ id: w.id, nonce: Date.now() });
          setMode('workflows');
        },
      };
    });
    const workspace: PaletteCommand = {
      id: 'workspace-employer', group: 'Workspace', title: 'Switch to Hiring',
      icon: <HiringIcon name="switchWorkspace" size={15} />, run: () => onSwitchWorkspace('employer'),
    };
    return [...nav, workspace, ...workflows];
  }, [profileGateActive, guardMode, notify, onSwitchWorkspace]);

  const activeAnalysis = useMemo(() => analyzeResume(profile), [profile]);

  const setActiveProfileData = useCallback(
    (p: ResumeProfile, opts?: { flush?: boolean }) => {
      const next = profiles.map((np) => (np.id === activeProfileId ? { ...np, profile: p } : np));
      setProfiles(next);
      if (opts?.flush) {
        // explicit user saves bypass the 1.2s debounced autosave — a reload or
        // tab close inside the debounce window must never lose a confirmed save
        void saveStateFireAndForget({ accounts, profile: null, profiles: next, activeProfileId, applications, autoApplyConfig });
      }
    },
    [activeProfileId, profiles, accounts, applications, autoApplyConfig]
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
        const deleted = profiles.find((np) => np.id === id);
        setProfiles((ps) => {
          if (ps.length <= 1) return ps;
          const remaining = ps.filter((np) => np.id !== id);
          if (activeProfileId === id) setActiveProfileId(remaining[0].id);
          return remaining;
        });
        notify('Profile tab deleted', deleted ? {
          label: 'Undo',
          run: () => {
            setProfiles((ps) => (ps.some((np) => np.id === id) || !deleted ? ps : [...ps, deleted]));
          },
        } : undefined);
      },
      onAddCustomTab: (tabName, p) => {
        const idNew = newTabId();
        const np: NamedProfile = {
          id: idNew,
          tabName,
          color: PROFILE_TAB_COLORS[profiles.length % PROFILE_TAB_COLORS.length],
          profile: { ...p },
        };
        const next = [...profiles, np];
        setProfiles(next);
        setActiveProfileId(idNew);
        // Save-as-Tailored-Copy is an explicit user commit — flush past the debounce
        void saveStateFireAndForget({ accounts, profile: null, profiles: next, activeProfileId: idNew, applications, autoApplyConfig });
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
    setMode('ailab');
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
  void engineState;
  void activeAnalysis;

  // Plain-English email status: the first connected mail-capable account.
  const emailAccount = accounts.find((a) => a.status === 'connected' && ['google', 'hotmail', 'outlook', 'email'].includes(a.provider));
  const emailConnected = Boolean(emailAccount);

  // Real-applications count: practice runs (sandbox ATS, example.com, aggregators) never count.
  const realApplicationCount = applications.filter((app) => !isPracticeApplication(app)).length;

  return (
    <div className="h-screen w-screen overflow-hidden relative bg-[#F8FAFC] text-[#0F172A] font-sans rs-mobile-scroll">
      <UpdateReadyBanner />

      {manageProfilesOpen && (
        <ManageProfilesModal
          profiles={profiles}
          activeProfileId={activeProfileId}
          onClose={() => setManageProfilesOpen(false)}
          onSwitch={(id) => { setActiveProfileId(id); setManageProfilesOpen(false); }}
          onRename={(id, name) => profileTabOps.onRenameTab(id, name)}
          onRecolor={(id, color) => setProfiles((ps) => ps.map((np) => (np.id === id ? { ...np, color } : np)))}
          onDuplicate={(id) => profileTabOps.onDuplicateTab(id)}
          onDelete={(id) => profileTabOps.onDeleteTab(id)}
        />
      )}

      <div className="relative z-10 flex flex-col h-full">
        {/* Slim 48px top bar — logo + profile switcher left, plain-English status right */}
        <header className="shrink-0 h-12 bg-white border-b border-[#E2E8F0] flex items-center gap-3 px-4 relative z-40 overflow-x-auto md:overflow-visible">
          <div className="flex items-center gap-2 pl-4 shrink-0">
            <img src={resumeScanIcon} alt="resume-scan logo" className="w-8 h-8 rounded-lg object-contain shrink-0" />
            <span className="hidden sm:inline font-display text-sm font-bold tracking-tight text-[#0F172A] shrink-0">resume-scan</span>
          </div>

          <ProfileSwitcher
            profiles={profiles}
            activeProfileId={activeProfileId}
            onSwitch={(id) => { setActiveProfileId(id); }}
            onNew={() => { profileTabOps.onAddTab('blank'); setMode('studio'); }}
            onManage={() => setManageProfilesOpen(true)}
            onDeleteProfile={(id) => profileTabOps.onDeleteTab(id)}
            onDuplicateProfile={(id) => profileTabOps.onDuplicateTab(id)}
          />

          <div className="flex-1" />

          <div className="flex items-center justify-end gap-1.5 shrink-0">
            <span className="hidden md:inline-flex"><WorkspaceSwitch persona="candidate" onSwitch={onSwitchWorkspace} /></span>
            <span className="hidden md:inline-flex"><NotificationBellCenter
              pluginConnected={extensionConnected}
              emailConnected={emailConnected}
              onConnectEmail={() => {
                setSettingsDeepLink('email');
                setMode('ailab');
              }}
              onConfigureAi={() => {
                setSettingsDeepLink('ai');
                setMode('ailab');
              }}
              onGetPlugin={() => setPluginSetupOpen(true)}
            /></span>
            <button
              onClick={() => setShowApplications(true)}
              data-testid="applications-count"
              className="flex items-center gap-1.5 px-2.5 py-2.5 md:py-1.5 rounded-lg text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC] transition-colors whitespace-nowrap tabular-nums"
              title="Real applications you have sent — practice runs are kept out of this count"
            >
              <FileCheck size={13} /> <span className="hidden sm:inline">Applications</span> ({realApplicationCount})
            </button>
            <HostedAccountMenu />
            <NotificationBell />
            <button
              onClick={() => setMode('ailab')}
              data-testid="settings-gear"
              className="hidden md:flex w-8 h-8 rounded-lg text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A] items-center justify-center transition-colors"
              title="Settings — system diagnostics, platform config, sandbox test logs"
            >
              <Settings size={15} />
            </button>
          </div>
        </header>

        {(serviceHealth.backend === 'offline' || serviceHealth.ai === 'offline') && (
          <div
            data-testid="service-degraded-banner"
            className={`shrink-0 flex items-start gap-2.5 px-4 py-2 border-b text-xs leading-5 ${
              serviceHealth.backend === 'offline'
                ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
                : 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
            }`}
            role="status"
          >
            <AlertTriangle size={14} className="mt-1 shrink-0" />
            <div>
              {serviceHealth.backend === 'offline' ? (
                <>
                  <strong>Backend offline.</strong> You are viewing the last saved local workspace copy; live scans, applications, AI extraction, and sync are unavailable until the backend reconnects.
                </>
              ) : (
                <>
                  <strong>{window.location.hostname.endsWith('resume-scan.com') ? 'AI inference degraded.' : 'Local AI model offline.'}</strong> AI Editor, resume extraction, and tailoring are degraded; editing and locally saved workspace data remain available.{serviceHealth.detail ? ` ${serviceHealth.detail}` : ''}
                </>
              )}
            </div>
          </div>
        )}

        <ManagedQueueBanner onOpenAiSettings={() => { setSettingsDeepLink('ai'); setMode('ailab'); }} />
        <ByokOnboarding onOpenAiSettings={() => { setSettingsDeepLink('ai'); setMode('ailab'); }} />
        <CapHitBanner onOpenAiSettings={() => { setSettingsDeepLink('ai'); setMode('ailab'); }} />

        <div className="flex-1 min-h-0 flex">
          {/* Fixed left vertical icon rail — 88px, flush */}
          <nav className="w-[104px] shrink-0 bg-[#F1F5F9] hidden md:flex flex-col items-stretch pt-1" aria-label="Workspace pillars">
            {RAIL_ITEMS.map((item, idx) => {
                            const locked = profileGateActive && (item.id === 'market' || item.id === 'autopilot');
              const active = mode === item.id;
              return (
                <button
                  key={item.id}
                  data-testid={`rail-${item.id}`}
                  data-locked={locked || undefined}
                  onClick={() => {
                    if (locked) {
                      guardMode(item.id);
                      return;
                    }
                    setMode(item.id);
                  }}
                  className={`flex flex-col items-center justify-center gap-1.5 py-4 min-h-[78px] transition-colors duration-150 ${
                    locked
                      ? 'text-[#0F172A]/30 cursor-not-allowed'
                      : active
                        ? 'bg-white text-[#0F172A]'
                        : 'text-[#0F172A]/70 hover:text-[#0F172A]'
                  }`}
                  title={locked ? `${item.label} — locked · add your name + email in Profiles to unlock` : `${item.label} (${idx + 1})`}
                >
                  <span className="relative">
                    <RailIcon icon={item.icon} />
                    {locked && (
                      <span
                        className="absolute -top-1.5 -right-2.5 w-4 h-4 rounded-full bg-[#E2E8F0] border border-[#CBD5E1] flex items-center justify-center"
                        aria-hidden="true"
                      >
                        <Lock size={9} className="text-[#64748B]" strokeWidth={2.4} />
                      </span>
                    )}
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
                  <span className="text-[10px] leading-tight text-center text-inherit px-1 w-full max-w-[96px] break-words">{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Mobile bottom navigation — below md the side rail would eat a
              third of a phone screen, so navigation moves to a thumb-reach
              bottom bar with the same items, badges and lock states. */}
          <nav
            className="md:hidden fixed bottom-0 left-0 right-0 z-[60] bg-white border-t border-[#E2E8F0] flex items-stretch overflow-x-auto"
            aria-label="Workspace pillars"
            style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
          >
            {RAIL_ITEMS.map((item) => {
              const locked = profileGateActive && (item.id === 'market' || item.id === 'autopilot');
              const active = mode === item.id;
              return (
                <button
                  key={item.id}
                  data-testid={`rail-mobile-${item.id}`}
                  onClick={() => {
                    if (locked) {
                      guardMode(item.id);
                      return;
                    }
                    setMode(item.id);
                  }}
                  className={`flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 py-2 min-h-[52px] ${
                    locked
                      ? 'text-[#0F172A]/30'
                      : active
                        ? 'text-[#0052CC]'
                        : 'text-[#0F172A]/60'
                  }`}
                  title={locked ? `${item.label} — locked · add your name + email in Profiles to unlock` : item.label}
                >
                  <span className="relative">
                    <RailIcon icon={item.icon} size={20} />
                    {locked && (
                      <span className="absolute -top-1 -right-2 w-3.5 h-3.5 rounded-full bg-[#E2E8F0] border border-[#CBD5E1] flex items-center justify-center" aria-hidden="true">
                        <Lock size={8} className="text-[#64748B]" strokeWidth={2.4} />
                      </span>
                    )}
                    {item.id === 'autopilot' && otpAwaitingCount > 0 && (
                      <span
                        data-testid="rail-mobile-otp-badge"
                        className="absolute -top-1 -right-2 min-w-[14px] h-3.5 px-0.5 rounded-full bg-[#F59E0B] text-white text-[8px] font-bold font-mono flex items-center justify-center animate-pulse"
                      >
                        {otpAwaitingCount}
                      </span>
                    )}
                  </span>
                  <span className="text-[9px] leading-tight">{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Mode workspace */}
          <main className="flex-1 min-w-0 min-h-0 relative pb-[60px] md:pb-0">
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
              onApplicationSubmitted={(app) => setApplications((apps) => {
                if (apps.some((x) => x.id === app.id)) return apps.map((x) => (x.id === app.id ? app : x));
                // idempotency (#407): a re-open of a posting already tracked as
                // opened is the SAME application event — double-clicks and
                // gate-override retries each generated fresh ids and the
                // tracker counted one application several times. replace the
                // prior opened record for the same posting instead of appending.
                if (app.status === 'opened') {
                  const priorIdx = apps.findIndex((x) => x.jobId === app.jobId && x.status === 'opened');
                  if (priorIdx >= 0) return apps.map((x, i) => (i === priorIdx ? app : x));
                }
                return [...apps, app];
              })}
              onOpenInLinkedIn={openInLinkedIn}
              onOpenEmailAccount={openEmailAccount}
              notify={notify}
              profiles={profiles}
              activeProfileId={activeProfileId}
              tabOps={profileTabOps}
              onTelemetryChange={setTelemetry}
              workflowFocus={workflowFocus}
              extensionConnected={extensionConnected}
              onConnectEmail={() => {
                setSettingsDeepLink('email');
                setMode('ailab');
              }}
              onGetPlugin={() => setPluginSetupOpen(true)}
              onConfigureAi={() => {
                setSettingsDeepLink('ai');
                setMode('ailab');
              }}
            />
            <SettingsPage
              visible={mode === 'ailab'}
              accounts={accounts}
              activeAccountId={activeAccountId}
              onSelectAccount={setActiveAccountId}
              onUpdateAccount={updateAccount}
              onDeleteAccount={deleteAccount}
              onSyncToProfile={syncToProfile}
              profile={profile}
              onUseTempEmailInProfile={(email) => setActiveProfileData({ ...profile, email, approved: false })}
              requestedSection={settingsDeepLink}
              onConsumeRequestedSection={() => setSettingsDeepLink(null)}
              notify={notify}
            />
          </main>
        </div>
      </div>

      {/* ⌘K command palette — navigates pillars + launches guided workflows */}
      <CommandPalette open={paletteOpen} commands={paletteCommands} onClose={() => setPaletteOpen(false)} />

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
              <Suspense fallback={<div className="surface-card p-4 text-xs text-[#475569]">Loading telemetry reel…</div>}>
                {telemetry ? (
                  <MotionBanner {...telemetry} />
                ) : (
                  <div className="surface-card p-4 text-xs text-[#475569]">Telemetry reel initializing…</div>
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
              <Zap size={13} className="text-[#0052CC] mt-0.5 shrink-0" />
              <span className="flex-1 text-xs text-[#0F172A] leading-snug">{t.message}</span>
              {t.actionLabel && <button
                type="button"
                className="shrink-0 rounded px-1.5 py-0.5 text-xs font-semibold text-[#0052CC] hover:bg-blue-50"
                onClick={() => { t.onAction?.(); setToasts((all) => all.filter((x) => x.id !== t.id)); }}
              >{t.actionLabel}</button>}
              <button
                onClick={() => setToasts((ts) => ts.filter((x) => x.id !== t.id))}
                className="text-[#475569] hover:text-[#0F172A] shrink-0 -mt-0.5"
              >
                <X size={12} />
              </button>
              <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#F1F3F5]">
                <div className="h-full bg-gradient-to-r from-[#0052CC] to-[#0052CC] toast-timer-bar" />
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      {showAddAccount && <AddAccountModal onAdd={addAccount} onClose={() => setShowAddAccount(false)} />}
      <ApplicationsDrawer applications={applications} profile={profile} notify={notify} open={showApplications} onClose={() => setShowApplications(false)} onUpdateApplication={(updated) => setApplications((apps) => apps.map((a) => (a.id === updated.id ? updated : a)))} />
      <PluginSetupModal
        open={pluginSetupOpen}
        onClose={() => setPluginSetupOpen(false)}
        notify={notify}
      />
      <span className="hidden">{isDesktop ? 'desktop' : 'cloud'}</span>
    </div>
  );
}

/** Top-bar profile switcher — plain-English identity context for everything on screen. */
function ProfileSwitcher({
  profiles,
  activeProfileId,
  onSwitch,
  onNew,
  onManage,
  onDeleteProfile,
  onDuplicateProfile,
}: {
  profiles: NamedProfile[];
  activeProfileId: string;
  onSwitch: (id: string) => void;
  onNew: () => void;
  onManage: () => void;
  onDeleteProfile?: (id: string) => void;
  onDuplicateProfile?: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  const active = profiles.find((np) => np.id === activeProfileId) ?? profiles[0];
  const targetRole = active?.profile?.targetRoles?.[0] || active?.profile?.experience?.[0]?.role || 'No target role yet';

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  return (
    <div className="relative ml-2" ref={ref}>
      <button
        data-testid="profile-switcher"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2 px-2.5 py-2.5 md:py-1.5 rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] transition-colors max-w-[320px]"
      >
        <span className="w-5 h-5 rounded-full bg-[#0052CC]/10 text-[#0052CC] flex items-center justify-center shrink-0">
          <UserRound size={12} />
        </span>
        <span className="text-xs font-medium text-[#0F172A] truncate">{active?.tabName ?? 'Select profile'}</span>
        <span className="text-[11px] text-[#64748B] truncate hidden md:inline">— {targetRole}</span>
        <ChevronDown size={13} className="text-[#64748B] shrink-0" />
      </button>
      {open && (
        <div className="absolute left-0 top-full mt-1.5 w-72 rounded-lg border border-[#E2E8F0] bg-white shadow-lg z-50 py-1" data-testid="profile-switcher-menu">
          <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">Profiles</div>
          {profiles.map((np) => (
            <div key={np.id} className="w-full flex items-center gap-2 px-3 py-2 hover:bg-[#F8FAFC] transition-colors group">
              <button
                onClick={() => { onSwitch(np.id); setOpen(false); }}
                className="flex-1 flex items-center gap-2 text-left min-w-0"
              >
                <span className="w-2 h-2 rounded-full shrink-0" style={{ background: np.color || '#0052CC' }} />
                <span className="flex-1 text-xs font-medium text-[#0F172A] truncate">{np.tabName}</span>
                {np.id === activeProfileId && <Check size={13} className="text-[#0052CC] shrink-0" />}
              </button>
              {onDuplicateProfile && (
                <button
                  onClick={(e) => { e.stopPropagation(); onDuplicateProfile(np.id); }}
                  title="Duplicate this profile"
                  className="opacity-0 group-hover:opacity-100 text-[#94A3B8] hover:text-[#0052CC] transition-opacity shrink-0"
                >
                  <Copy size={12} />
                </button>
              )}
              {onDeleteProfile && profiles.length > 1 && (
                <button
                  onClick={(e) => { e.stopPropagation(); onDeleteProfile(np.id); }}
                  title="Delete this profile"
                  className="opacity-0 group-hover:opacity-100 text-[#94A3B8] hover:text-[#BE123C] transition-opacity shrink-0"
                >
                  <Trash2 size={12} />
                </button>
              )}
            </div>
          ))}
          <div className="border-t border-[#F1F5F9] mt-1 pt-1">
            <button onClick={() => { onNew(); setOpen(false); }} className="w-full flex items-center gap-2 px-3 py-2 text-left text-xs font-medium text-[#0052CC] hover:bg-[#F8FAFC]">
              <Plus size={13} /> New Profile
            </button>
            <button onClick={() => { onManage(); setOpen(false); }} className="w-full flex items-center gap-2 px-3 py-2 text-left text-xs font-medium text-[#475569] hover:bg-[#F8FAFC]">
              <Settings size={13} /> Manage Profiles
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Manage Profiles modal (#518): the surface the dropdown label always promised —
 *  rename, recolor, duplicate, delete, set-active in one place. Previously the
 *  menu item navigated to the studio pillar, which was a literal no-op when the
 *  user was already there — exactly where profile work happens. */
function ManageProfilesModal(props: {
  profiles: NamedProfile[];
  activeProfileId: string;
  onClose: () => void;
  onSwitch: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onRecolor: (id: string, color: string) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  const { profiles, activeProfileId, onClose } = props;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-[90] bg-[#0F172A]/40 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
      data-testid="manage-profiles-modal"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Manage profiles"
        className="w-full max-w-md bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-[#E2E8F0] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#F1F5F9]">
          <h2 className="font-display text-sm font-bold text-[#0F172A]">Manage profiles</h2>
          <button onClick={onClose} aria-label="Close" className="text-[#94A3B8] hover:text-[#0F172A] text-lg leading-none px-1">×</button>
        </div>
        <ul className="divide-y divide-[#F1F5F9] max-h-[60vh] overflow-y-auto">
          {profiles.map((np) => (
            <li key={np.id} className="px-5 py-3 flex items-center gap-3" data-testid={`manage-row-${np.id}`}>
              <span className="flex -space-x-0.5 shrink-0" title="Profile color">
                {PROFILE_TAB_COLORS.map((col) => (
                  <button
                    key={col}
                    aria-label={`Set color ${col}`}
                    onClick={() => props.onRecolor(np.id, col)}
                    className={`w-4 h-4 rounded-full border-2 transition-transform ${np.color === col ? 'border-[#0F172A] scale-110' : 'border-white hover:scale-110'}`}
                    style={{ background: col }}
                  />
                ))}
              </span>
              <input
                defaultValue={np.tabName}
                aria-label="Profile name"
                onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== np.tabName) props.onRename(np.id, v); }}
                onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                className="flex-1 min-w-0 text-xs font-medium text-[#0F172A] bg-transparent border border-transparent hover:border-[#E2E8F0] focus:border-[#0052CC] rounded px-1.5 py-1 outline-none"
              />
              {np.id === activeProfileId ? (
                <span className="text-[9px] font-mono uppercase tracking-wider text-[#0052CC] bg-[#EFF6FF] px-1.5 py-0.5 rounded shrink-0">active</span>
              ) : (
                <button
                  onClick={() => props.onSwitch(np.id)}
                  className="text-[10px] font-medium text-[#0052CC] hover:underline shrink-0"
                >
                  Open
                </button>
              )}
              <button onClick={() => props.onDuplicate(np.id)} title="Duplicate" aria-label="Duplicate profile" className="text-[#94A3B8] hover:text-[#0052CC] shrink-0">
                <Copy size={13} />
              </button>
              {profiles.length > 1 && (
                <button onClick={() => props.onDelete(np.id)} title="Delete" aria-label="Delete profile" className="text-[#94A3B8] hover:text-[#BE123C] shrink-0">
                  <Trash2 size={13} />
                </button>
              )}
            </li>
          ))}
        </ul>
        <div className="px-5 py-3 bg-[#F8FAFC] text-[10px] text-[#64748B]">
          Rename inline, pick a color, duplicate or delete. Colors must differ per profile for the tab strip to stay readable.
        </div>
      </div>
    </div>
  );
}
