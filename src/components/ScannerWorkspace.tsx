import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Shield, Car, Building2, Cpu, Banknote, Landmark, ShoppingCart, Factory, Pill, Rocket, Radio, Briefcase, Sparkles } from 'lucide-react';
import { deepLink } from '../lib/deepLink';
import { loadThreads, persistThreads } from '../lib/recruiterThreads';
import type {
  AccountItem,
  ApplicationRecord,
  AutoApplyConfig,
  DurableWorkflowRecord,
  GuidedWorkflowId,
  JobListing,
  MarketInsights,
  NamedProfile,
  ResumeProfile,
  ScannerStage,
  SystemResources,
  WorkerLaneState,
  WorkspaceMode,
  ResumeTemplateId,
} from '../types';
import { analyzeResume, generateTailoredCoverNote, getWasmEngineState, scoreJobsWithWasm } from '../wasm/engine';
import { scanJobs, putScanJobs, getState, fetchSystemResources, startDurableWorkflow, sendOtpAction, fetchDurableWorkflows } from '../lib/api';
import { locationsOverlap } from '../lib/geoMatch';
import { importResumeFile } from '../lib/resumeImport';
import { useHostedMode } from './HostedAccountMenu';
import { ProfileStage, type ProfileTabOps } from './ProfileStage';
import { OrbitAiChatTab } from './OrbitAiChatTab';
import { WorkflowCommandHub } from './WorkflowCommandHub';
import { ResultsStage } from './ResultsStage';
import { AutoApplyPanel, type AutoApplyRunState } from './AutoApplyPanel';
import { HumanInputBanner } from './HumanInputBanner';
import { RadarScan } from './RadarScan';
import { AppliedTracker } from './market/AppliedTracker';
import type { MarketSubTab } from './market/marketTypes';
import { detectReposts, isReposted, isNewestVersion } from '../lib/repost';
import { loadStageOverrides, loadScoreSnapshots } from './market/marketTypes';
import { gateEvidence } from '../lib/responseRate';
import { recordScanResults } from '../lib/delisting';
import { RESUME_TEMPLATES, DEFAULT_RESUME_DESIGN, clampDesignConfig, estimateA4PageFillPct } from '../lib/resumeDesign';
import { isProfileEmpty } from '../lib/onboarding';
import { AnalyticsDashboard } from './AnalyticsDashboard';
import { VolumeSearchPanel } from './VolumeSearchPanel';
import { TemplateGallery } from './TemplateGallery';
import { CustomizeStudio } from './CustomizeStudio';
import { LiveA4ResumePreview } from './LiveA4ResumePreview';
import { PreFlightGate } from './PreFlightGate';
import { HbsMarketEngine } from './HbsMarketEngine';
import { LocationSearchPicker } from './LocationSearchPicker';
import { CompanyDirectoryTable } from './CompanyDirectoryTable';
import { clusterJobsByRole, preflightChecks, preflightReady } from '../lib/journey';
import { OnboardingWizard } from './OnboardingWizard';
import { OverviewCommandCenter } from './OverviewCommandCenter';
import { ContactAnswersCard } from './ContactAnswersCard';
import { ProfileActivityTab } from './ProfileActivityTab';
import type { ScannerStageCompositionProps } from '../motion/ScannerStageComposition';

function timeStamp(): string {
  return new Date().toLocaleTimeString('en-US', { hour12: false });
}

const SEGMENT_ICONS: Record<string, typeof Shield> = {
  defence: Shield,
  automobile: Car,
  gcc: Building2,
  product: Cpu,
  fintech: Banknote,
  banking: Landmark,
  consumer: ShoppingCart,
  industrial: Factory,
  pharma: Pill,
  unicorn: Rocket,
  telecom: Radio,
  services: Briefcase,
  startup: Sparkles,
};

export function ScannerWorkspace({
  mode,
  onModeChange,
  profile,
  accounts,
  applications,
  autoApplyConfig,
  scannerStage,
  onStageChange,
  onProfileChange,
  onConfigChange,
  onApplicationSubmitted,
  onOpenInLinkedIn,
  onOpenEmailAccount,
  notify,
  profiles,
  activeProfileId,
  tabOps,
  onTelemetryChange,
  workflowFocus,
  extensionConnected,
  onConnectEmail,
  onGetPlugin,
  onConfigureAi,
}: {
  mode: WorkspaceMode;
  onModeChange: (mode: WorkspaceMode) => void;
  profile: ResumeProfile;
  accounts: AccountItem[];
  applications: ApplicationRecord[];
  autoApplyConfig: AutoApplyConfig;
  scannerStage: ScannerStage;
  onStageChange: (s: ScannerStage) => void;
  onProfileChange: (p: ResumeProfile) => void;
  onConfigChange: (c: AutoApplyConfig) => void;
  onApplicationSubmitted: (a: ApplicationRecord) => void;
  onOpenInLinkedIn: (url: string) => void;
  onOpenEmailAccount: () => void;
  notify: (msg: string) => void;
  profiles: NamedProfile[];
  activeProfileId: string;
  tabOps: ProfileTabOps;
  onTelemetryChange?: (props: ScannerStageCompositionProps) => void;
  workflowFocus?: { id: GuidedWorkflowId; nonce: number } | null;
  extensionConnected?: boolean;
  onConnectEmail?: () => void;
  onGetPlugin?: () => void;
  onConfigureAi?: () => void;
}) {
  const hosted = useHostedMode();
  const [jobs, setJobs] = useState<JobListing[]>(() => {
    // Jobs survive backend/browser restarts — scans and .hbs imports are real user work.
    try {
      const raw = localStorage.getItem('orbit-market-jobs');
      const parsed = raw ? JSON.parse(raw) : null;
      return Array.isArray(parsed) && parsed.length > 0 ? parsed : [];
    } catch {
      return [];
    }
  });
  const [insights, setInsights] = useState<MarketInsights | null>(null);
  // The mirror stays silent until the initial restore resolves: without the
  // gate, startup would upload a stale/empty local cache over another device's
  // newer scan before the restore answer even arrives.
  const mirrorReady = useRef<boolean>(jobs.length > 0);
  useEffect(() => {
    try {
      if (jobs.length > 0) localStorage.setItem('orbit-market-jobs', JSON.stringify(jobs.slice(0, 120)));
      else localStorage.removeItem('orbit-market-jobs');
    } catch { /* quota exceeded is non-fatal */ }
    if (!mirrorReady.current) return;
    // mirror server-side so scan results survive a device switch — debounced,
    // best-effort (localStorage remains the same-device fallback)
    const t = window.setTimeout(() => { void putScanJobs(jobs); }, 2000);
    return () => window.clearTimeout(t);
  }, [jobs]);

  // extension log-thread deep link (#226): the browser extension's linkedin
  // messaging chip lands here with a base64url payload. the write requires an
  // in-app confirm — deep links are followable by anyone (a crafted link in a
  // webpage or message could otherwise forge recruiter records in the user's
  // own tracker silently). same honesty rules as manual logging: arrival time
  // is the recruiter's, clamped to now; a repeat message refreshes the
  // existing thread's clock instead of duplicating.
  const [pendingThreadLog, setPendingThreadLog] = useState<{ recruiterName: string; company: string; channel: string; lastInboundAt: string; note: string; stampUnknown: boolean; isRefresh: boolean } | null>(null);
  useEffect(() => {
    if (!deepLink.logThread) return;
    try {
      const json = JSON.parse(decodeURIComponent(escape(window.atob(deepLink.logThread.replace(/-/g, '+').replace(/_/g, '/')))));
      const recruiterName = String(json.recruiterName ?? '').trim();
      if (!recruiterName) {
        notify?.('Extension thread log arrived without a recruiter name — nothing logged');
        return;
      }
      const parsed = Date.parse(String(json.lastInboundAt ?? ''));
      const stampOk = Number.isFinite(parsed) && parsed <= Date.now();
      const arrived = stampOk ? new Date(parsed).toISOString() : new Date().toISOString();
      const company = String(json.company ?? '').trim();
      // refresh vs new is decided here so the banner can be honest about what
      // the write will do: a refresh restarts the clock but keeps the existing
      // note — previewing the new excerpt as 'the note saved with it' would
      // promise a write that never happens.
      const isRefresh = loadThreads().some((t) =>
        t.recruiterName.toLowerCase() === recruiterName.toLowerCase()
        && String(t.company ?? '').toLowerCase() === company.toLowerCase());
      setPendingThreadLog({
        recruiterName,
        company,
        channel: String(json.channel ?? 'linkedin'),
        lastInboundAt: arrived,
        note: String(json.note ?? '').slice(0, 500),
        stampUnknown: !stampOk,
        isRefresh,
      });
    } catch {
      notify?.('Extension thread log arrived malformed — nothing logged');
    }
  }, []);

  const confirmThreadLog = (accept: boolean) => {
    const payload = pendingThreadLog;
    setPendingThreadLog(null);
    if (!accept || !payload) return;
    const now = new Date().toISOString();
    const existing = loadThreads();
    const dupe = existing.find((t) =>
      t.recruiterName.toLowerCase() === payload.recruiterName.toLowerCase()
      && String(t.company ?? '').toLowerCase() === payload.company.toLowerCase());
    if (dupe) {
      const next = existing.map((t) => t.id === dupe.id
        ? { ...t, lastInboundAt: payload.lastInboundAt > t.lastInboundAt ? payload.lastInboundAt : t.lastInboundAt, updatedAt: now }
        : t);
      persistThreads(next);
      notify?.(`Thread refreshed — ${payload.recruiterName}${payload.company ? ' / ' + payload.company : ''} messaged again; the decay clock restarted`);
    } else {
      persistThreads([
        ...existing,
        {
          id: `t-${Date.now().toString(36)}`,
          recruiterName: payload.recruiterName,
          company: payload.company,
          channel: payload.channel,
          lastInboundAt: payload.lastInboundAt,
          lastReplyAt: null,
          note: payload.note,
          createdAt: now,
          updatedAt: now,
        },
      ]);
      notify?.(`Thread logged — ${payload.recruiterName}${payload.company ? ' / ' + payload.company : ''}; reply within 24h while the interest is warm`);
    }
  };

  // anti-ghosting surfacing (#214): decaying recruiter threads are invisible
  // inside a closed drawer — surface them when the decaying set CHANGES, not
  // on a mount-count heuristic: the workspace stays mounted across persona
  // switches (a ref-once misses threads logged after the first check) and a
  // refresh must not re-nag for the same unchanged set (sessionStorage holds
  // the surfaced signature). cold threads count too — they are the most
  // decayed, not a different category — and the oldest surface first.
  const applicationsRef = useRef(applications);
  applicationsRef.current = applications;
  useEffect(() => {
    const check = () => {
      try {
        const raw = localStorage.getItem('resume-scan-recruiter-threads');
        const threads = raw ? JSON.parse(raw) : [];
        if (!Array.isArray(threads)) return;
        const now = Date.now();
        const decaying = threads
          .filter((t) => {
            if (!t || t.deleted || typeof t.lastInboundAt !== 'string') return false;
            const inbound = Date.parse(t.lastInboundAt);
            if (Number.isNaN(inbound)) return false;
            if (t.lastReplyAt && Date.parse(t.lastReplyAt) >= inbound) return false;
            return (now - inbound) / 3_600_000 >= 24;
          })
          .sort((a, b) => Date.parse(a.lastInboundAt) - Date.parse(b.lastInboundAt));
        const silent = threads.filter((t) => {
          if (!t || t.deleted || typeof t.lastInboundAt !== 'string' || !t.lastReplyAt) return false;
          const reply = Date.parse(t.lastReplyAt);
          const inbound = Date.parse(t.lastInboundAt);
          if (Number.isNaN(reply) || Number.isNaN(inbound) || reply < inbound) return false;
          return (now - reply) / 3_600_000 >= 72;
        });
        // (no early return — application aging is evaluated below)
        let outcomeKeys;
        try {
          outcomeKeys = new Set(Object.entries(loadStageOverrides()).filter(([, v]) => v === 'rejected' || v === 'ghosted').map(([k]) => k));
        } catch {
          outcomeKeys = new Set();
        }
        const agingNow = (applicationsRef.current ?? []).filter((a) => {
          if (!a || a.status !== 'submitted' || typeof a.appliedAt !== 'string') return false;
          if (outcomeKeys.has(a.id)) return false;
          const at = Date.parse(a.appliedAt);
          if (Number.isNaN(at)) return false;
          const days = (now - at) / 86_400_000;
          return days >= 7 && days < 30;
        });
        // per-part signatures: thread state is readable synchronously on
        // first render, but applications restore asynchronously — an empty
        // first-render list must neither suppress nor overwrite the aging
        // signature, or every refresh re-nags for the same applications.
        // each part writes only when its inputs are actually known.
        const threadSig = decaying.concat(silent).map((t) => `${t.id}:${t.lastInboundAt}:${t.lastReplyAt ?? ''}`).join('|');
        const appsLoaded = (applicationsRef.current ?? []).length > 0;
        const agingSig = agingNow.map((a) => a.id).join(',');
        const threadKey = 'resume-scan-decay-surfaced';
        const agingKey = 'resume-scan-aging-surfaced';
        const threadsSeen = sessionStorage.getItem(threadKey) === threadSig;
        const agingSeen = appsLoaded && sessionStorage.getItem(agingKey) === agingSig;
        if (threadsSeen && agingSeen) return;
        sessionStorage.setItem(threadKey, threadSig);
        if (appsLoaded) sessionStorage.setItem(agingKey, agingSig);
        const parts: string[] = [];
        if (!threadsSeen && decaying.length > 0) {
          const names = decaying.slice(0, 2).map((t) => {
            const h = Math.floor((now - Date.parse(t.lastInboundAt)) / 3_600_000);
            return `${t.recruiterName}${t.company ? ` (${t.company})` : ''} ${h >= 24 ? `${Math.floor(h / 24)}d` : `${h}h`} unanswered`;
          }).join(', ');
          parts.push(`${decaying.length} recruiter thread${decaying.length === 1 ? '' : 's'} unanswered 24h+ — ${names}. Reply rates collapse as threads age; in the AI editor, paste the recruiter's message and ask to answer the recruiter's screening questions.`);
        }
        if (!threadsSeen && silent.length > 0) {
          const names = silent.slice(0, 2).map((t) => {
            const d = Math.floor((now - Date.parse(t.lastReplyAt)) / 86_400_000);
            return `${t.recruiterName}${t.company ? ` (${t.company})` : ''} silent ${d}d`;
          }).join(', ');
          parts.push(`${silent.length} thread${silent.length === 1 ? '' : 's'} quiet since your reply — ${names}. One short polite follow-up is the honest play; beyond that, let it go.`);
        }
        // application aging — the commonest ghosting shape of all: applied,
        // no thread, no outcome, silence. 7 days is the honest follow-up
        // window: earlier reads as pushy, later the posting often closes.
        // outcomes recorded as rejected/ghosted close the loop and silence
        // the nudge — surfacing them again would be noise.
        const aging = agingNow;
        if (appsLoaded && !agingSeen && aging.length > 0) {
          const names = aging.slice(0, 2).map((a) => {
            const d = Math.floor((now - Date.parse(a.appliedAt)) / 86_400_000);
            return `${a.company} ${d}d`;
          }).join(', ');
          parts.push(`${aging.length} application${aging.length === 1 ? '' : 's'} silent 7d+ — ${names}. One short follow-up now is the single highest-leverage anti-ghosting move; in the AI editor, ask to draft a follow-up for your application.`);
        }
        if (parts.length === 0) return;
        notify(parts.join(' '));
      } catch { /* malformed storage — nothing to surface */ }
    };
    check();
    // re-check when the drawer closes or threads change — the listener is
    // cheap and catches threads logged after the entry check ran.
    const interval = window.setInterval(check, 5 * 60 * 1000);
    return () => window.clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Device-switch restore: localStorage is empty on a new device, so hydrate
  // from the server mirror when it has scan results and the local cache does not
  useEffect(() => {
    if (jobs.length > 0) return;
    let cancelled = false;
    void getState().then(({ state }) => {
      if (cancelled) return;
      const mirrored = Array.isArray(state?.scanJobs) ? state.scanJobs : [];
      // functional update: a scan or import that finished while the restore
      // was in flight is newer than the mirror and must win
      if (mirrored.length > 0) setJobs((prev) => (prev.length > 0 ? prev : mirrored as JobListing[]));
    }).catch(() => { /* best-effort */ }).finally(() => {
      mirrorReady.current = true;
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Rehydrated jobs without a live scan: derive honest insights so the
  // workspace unlocks exactly as an import would. Watches jobs, not just
  // mount — a device-switch restore lands jobs AFTER the first render.
  useEffect(() => {
    if (!insights && jobs.length > 0) {
      setInsights(deriveInsights(jobs, [{ name: 'Restored workspace', count: jobs.length, status: 'live' }]));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobs, insights]);
  const [scanMeta, setScanMeta] = useState<{ liveApiCount: number; total: number; locationsKey?: string }>(() => {
    try {
      return JSON.parse(localStorage.getItem('orbit-scan-meta') ?? '{"liveApiCount":0,"total":0}') as { liveApiCount: number; total: number; locationsKey?: string };
    } catch {
      return { liveApiCount: 0, total: 0 };
    }
  });
  const [scanning, setScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState(0);
  const [lastScoreTimeUs, setLastScoreTimeUs] = useState(0);
  const [systemResources, setSystemResources] = useState<SystemResources | null>(null);
  const [lanes, setLanes] = useState<WorkerLaneState[]>([]);
  const [awaitingWorkflows, setAwaitingWorkflows] = useState<DurableWorkflowRecord[]>([]);
  const [allWorkflows, setAllWorkflows] = useState<DurableWorkflowRecord[]>([]);
  const [runState, setRunState] = useState<AutoApplyRunState>({
    running: false,
    paused: false,
    activeJobId: null,
    activeStep: 0,
    log: [],
  });
  const [sessionSubmitted, setSessionSubmitted] = useState<ApplicationRecord[]>([]);
  const [marketTab, setMarketTab] = useState<MarketSubTab>('discover');
  const [discoveryMode, setDiscoveryMode] = useState<'company' | 'job'>('job');
  // market-segment targeting: a scan can be aimed at employer domains
  // (defence, gcc, unicorns...) instead of the whole watchlist. empty means
  // scan everything — the pre-segmentation behavior. persisted per browser.
  const [scanDomains, setScanDomains] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem('orbit-scan-domains') ?? '[]'); } catch { return []; }
  });
  // resume-driven segment inference: the profile's own text votes for the
  // segments it belongs to — a defence/aerospace background preselects the
  // defence chip, automotive experience preselects automobile. inference only
  // ever PRESELECTS: the user can override freely, and their explicit toggle
  // wins because inference runs once on mount, not continuously.
  const inferDomains = (text: string): string[] => {
    const t = text.toLowerCase();
    const out: string[] = [];
    const votes: Array<[string, RegExp]> = [
      ['defence', /defen[cs]e|aerospace|avionics|missile|radar|drdo|hal\b|bel\b|military/],
      ['automobile', /automotive|automobile|vehicle|powertrain|adas|oem|mercedes|bosch|continental/],
      ['banking', /banking|fintech|payments?|trading|capital markets|treasury/],
      ['telecom', /telecom|5g|4g|lte\b|ran\b|core network|ericsson|nokia|mavenir/],
      ['product', /saas|product.?led|platform engineering/],
      ['services', /consulting|system integration|outsourc/],
    ];
    for (const [d, re] of votes) if (re.test(t)) out.push(d);
    // gccs are cross-industry by definition — a mercedes architect is exactly
    // who the india gcc market hires, yet nothing in a domain vocabulary
    // votes for it. production-verified cost: the owner's mercedes profile
    // inferred automobile-only and his scan excluded every gcc row — including
    // five live adobe enterprise architect bangalore postings in his own city.
    // whenever anything infers, gcc rides along; the user can still deselect.
    if (out.length > 0 && !out.includes('gcc')) out.push('gcc');
    return out;
  };
  const profileBlob = [profile.headline, profile.summary, ...(profile.experience ?? []).map((e) => `${e.role} ${e.company} ${(e.highlights ?? []).join(' ')}`)].filter(Boolean).join('\n');
  useEffect(() => {
    // seed once per browser: only when the user has never made an explicit
    // choice (no stored array at all — an empty stored array IS a choice).
    // keyed on the blob because profiles hydrate asynchronously — at mount the
    // text is empty and inference would never fire (verified in browser qa).
    if (localStorage.getItem('orbit-scan-domains') != null) return;
    if (!profileBlob.trim()) return;
    const inferred = inferDomains(profileBlob);
    if (inferred.length) {
      setScanDomains(inferred);
      try { localStorage.setItem('orbit-scan-domains', JSON.stringify(inferred)); } catch { /* quota */ }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileBlob]);

  const [scanTiers, setScanTiers] = useState<number[]>(() => {
    try { return JSON.parse(localStorage.getItem('orbit-scan-tiers') ?? '[]'); } catch { return []; }
  });
  const toggleScanTier = (t: number) => {
    setScanTiers((prev) => {
      const next = prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t].sort();
      try { localStorage.setItem('orbit-scan-tiers', JSON.stringify(next)); } catch { /* quota */ }
      return next;
    });
  };
  const toggleScanDomain = (d: string) => {
    setScanDomains((prev) => {
      const next = prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d];
      try { localStorage.setItem('orbit-scan-domains', JSON.stringify(next)); } catch { /* quota */ }
      return next;
    });
  };
  const [wizardOpen, setWizardOpen] = useState(false);
  const [profilesHubTab, setProfilesHubTab] = useState<'career' | 'templates' | 'contact' | 'activity'>('career');
  const [gallerySelection, setGallerySelection] = useState<ResumeTemplateId | null>(null);
  const galleryImportRef = useRef<HTMLInputElement>(null);
  const importResumeIntoGallery = useCallback(async (file: File) => {
    try {
      const { parsed, engine, warnings } = await importResumeFile(file, profile);
      onProfileChange(parsed);
      const warningNote = warnings?.[0] ? ` — ${warnings[0]}` : '';
      notify(`Imported resume from ${file.name}${engine === 'llm' ? ' — AI-assisted extraction' : ''}${warningNote}`);
    } catch (err) {
      notify(err instanceof Error && err.message.length > 8 ? err.message : 'Could not import that resume — try a plain-text export');
    }
  }, [profile, onProfileChange, notify]);
  const [hbsOpen, setHbsOpen] = useState(false);
  const profileEmpty = isProfileEmpty(profile);

  const controlRef = useRef({ paused: false, stopped: false });
  const runningRef = useRef(false);
  const otpResolversRef = useRef(new Map<string, () => void>());

  const analysis = useMemo(() => analyzeResume(profile), [profile]);
  const wasmMode = getWasmEngineState().mode;

  const refreshResources = useCallback(async () => {
    const res = await fetchSystemResources();
    setSystemResources(res);
  }, []);

  useEffect(() => {
    void refreshResources();
  }, [refreshResources]);

  // broadcast OTP-awaiting count so the left rail can show a floating amber badge
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('orbit:otp-awaiting', { detail: { count: awaitingWorkflows.length } }));
  }, [awaitingWorkflows.length]);

  // rehydrate durably paused OTP workflows on load + poll while any are waiting,
  // so the interactive cards survive reloads and stay in sync with the server
  useEffect(() => {
    let cancelled = false;
    // completion notifications: apply runs are the longest fire-and-wait loop
    // in the product — users switch away and previously never learned the
    // outcome. first hydration seeds the map silently (a run that finished
    // yesterday is not news); transitions observed while polling notify.
    const knownStatuses = new Map<string, string>();
    let seeded = false;
    const rehydrate = async () => {
      const res = await fetchDurableWorkflows();
      if (cancelled || !res?.workflows) return;
      // server journal is the source of truth — workflows checkpoint server-side
      // before their first step, so anything the server dropped is genuinely gone
      const awaiting = res.workflows.filter((w) => w.status === 'awaiting_email_otp');
      setAwaitingWorkflows(awaiting);
      setAllWorkflows(res.workflows);
      if (seeded) {
        for (const wf of res.workflows) {
          const prev = knownStatuses.get(wf.workflowId);
          const now = wf.status;
          if (prev && prev !== now && (now === 'completed' || now === 'failed')) {
            const label = wf.jobTitle || 'application run';
            void import('../lib/notify').then(({ notifyWhenHidden }) =>
              notifyWhenHidden(
                now === 'completed' ? 'Application run finished' : 'Application run failed',
                `${label} — ${now === 'completed' ? 'submitted and recorded' : 'see the run log for what happened'}`,
              ));
          }
        }
      }
      for (const wf of res.workflows) knownStatuses.set(wf.workflowId, wf.status);
      seeded = true;
    };
    void rehydrate();
    const t = window.setInterval(() => void rehydrate(), 5000);
    return () => {
      cancelled = true;
      window.clearInterval(t);
    };
  }, []);

  const log = useCallback((message: string, tone: 'info' | 'success' | 'error' = 'info') => {
    setRunState((rs) => ({ ...rs, log: [...rs.log.slice(-200), { time: timeStamp(), message, tone }] }));
  }, []);

  const runScan = useCallback(async () => {
    if (scanning) return;
    setScanning(true);
    setScanProgress(0);
    onStageChange('scanning');
    // the inventory cache made repeat scans near-instant — which means the
    // radar the user asked for flashed by in under a second, indistinguishable
    // from the zero-feedback rescan it replaced (production-verified: testers
    // watched 30s and never saw it). floor the visible scan at 3.5s: the
    // progress itself stays honest (real completion drives the finish), only
    // the card's exit is paced so the feedback is actually perceivable.
    const scanStartedAt = Date.now();
    const MIN_VISIBLE_MS = 3500;

    const ticker = window.setInterval(() => {
      setScanProgress((p) => Math.min(92, p + Math.random() * 9));
    }, 260);

    void import('../lib/notify').then(({ ensureNotificationPermission }) => ensureNotificationPermission());
    try {
      const response = await scanJobs({
        targetRoles: profile.targetRoles,
        skills: profile.skills,
        workMode: profile.workMode,
        preferredLocations: (profile.preferredLocations ?? []).length > 0
          ? profile.preferredLocations
          // location-blind scans return generic-market noise (#367) — seed
          // from the user's own location as a default, never a lock
          : (typeof profile.location === 'string' && profile.location.trim()
              ? [profile.location.split(',')[0].trim()]
              : profile.preferredLocations),
        minSalary: profile.minSalary,
        country: profile.country && profile.country !== 'OTHER' ? profile.country : undefined,
        currency: profile.currency || undefined,
        watchedIds: [...new Set((applicationsRef.current ?? []).map((a) => a.jobId).filter(Boolean))],
        ...(scanDomains.length ? { domains: scanDomains } : {}),
        ...(scanTiers.length ? { tiers: scanTiers } : {}),
      });

      const { jobs: scored, computeTimeUs } = scoreJobsWithWasm(profile, response.jobs);
      setLastScoreTimeUs(computeTimeUs);
      setJobs(scored);
      try {
        detectReposts(scored);
      } catch { /* repost detection is advisory */ }
      try {
        // tracked ids are posting ids — the applications carry them; stage
        // override keys are card/application ids and would track nothing.
        const trackedIds = [...new Set((applicationsRef.current ?? []).map((a) => a.jobId).filter(Boolean))];
        recordScanResults(scored, trackedIds, response.watchedPresent, response.scannedSources);
      } catch { /* absence tracking is advisory — never breaks a scan */ }
      const liveCount = scored.filter((j) => j.dataOrigin === 'live-api').length;
      // revalidate tracked postings against their ATSs' own APIs — enterprise
      // reqs close and repost under new ids constantly (verified in production
      // when a primary target died mid-application-loop), and a scan that
      // never checks leaves dead rows looking fresh for weeks. tracked rows
      // are few, the probe is cheap, and death is only ever asserted on
      // positive 404 evidence — never on network noise. advisory: never
      // blocks or breaks the scan.
      try {
        const trackedUrls = [...new Set((applicationsRef.current ?? []).map((a) => a.applyUrl).filter((u): u is string => typeof u === 'string' && /^https?:\/\//i.test(u)))].slice(0, 10);
        if (trackedUrls.length > 0) {
          void fetch('/api/jobs/revalidate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ urls: trackedUrls }),
          }).then((r) => r.json()).then((data) => {
            if (!data?.ok || !Array.isArray(data.results)) return;
            const dead = data.results.filter((x: { liveness: string }) => x.liveness === 'dead');
            // persist durably (#436): the toast is transient but a closed
            // posting is a fact about the tracker's world — the pipeline
            // cards read this map and flag themselves until the row leaves.
            try {
              const KEY = 'orbit-dead-postings';
              const cur = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, number>;
              for (const d of dead) cur[(d as { url: string }).url] = Date.now();
              localStorage.setItem(KEY, JSON.stringify(cur));
              window.dispatchEvent(new CustomEvent('orbit-dead-postings-updated'));
            } catch { /* quota — the toast still fires */ }
            if (dead.length > 0) {
              const companies = (applicationsRef.current ?? [])
                .filter((a) => dead.some((d: { url: string }) => d.url === a.applyUrl))
                .map((a) => a.company)
                .filter((v, i, arr) => arr.indexOf(v) === i)
                .slice(0, 3)
                .join(', ');
              notify(`${dead.length} tracked posting${dead.length === 1 ? '' : 's'} closed at the source (${companies}) — check your tracker; employers often repost the same role under a new requisition`);
            }
          }).catch(() => { /* advisory only */ });
        }
      } catch { /* revalidation is advisory — never breaks a scan */ }
      const locationsKey = JSON.stringify([...(profile.preferredLocations ?? [])].sort());
      setScanMeta({ liveApiCount: liveCount, total: scored.length, locationsKey });
      try { localStorage.setItem('orbit-scan-meta', JSON.stringify({ liveApiCount: liveCount, total: scored.length, locationsKey })); } catch { /* quota */ }

      const total = scored.length;
      const avgMatch = total > 0 ? Math.round(scored.reduce((n, j) => n + j.matchScore, 0) / total) : 0;
      const remoteShare = total > 0 ? Math.round((scored.filter((j) => j.remote).length / total) * 100) : 0;
      const withEstimated = scored.map((j) => (j.salaryMin ?? 0) > 0 ? { v: j.salaryMin ?? 0, est: false } : { v: j.estimatedSalaryMin ?? 0, est: true }).filter((x) => x.v > 0);
      const salaries = withEstimated.map((x) => x.v).sort((a, b) => a - b);
      const median = salaries.length > 0 ? salaries[Math.floor(salaries.length / 2)] : 0;
      const medianEstimated = withEstimated.some((x) => x.est);
      const skillCounts = new Map<string, number>();
      for (const j of scored) {
        for (const s of j.requiredSkills) skillCounts.set(s, (skillCounts.get(s) ?? 0) + 1);
      }
      const userSkills = new Set(profile.skills.map((s) => s.toLowerCase()));
      const topRequestedSkills = [...skillCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(([skill, count]) => ({ skill, count, hasSkill: userSkills.has(skill) }));

      setInsights({
        totalScanned: total,
        liveApiCount: liveCount,
        avgMatchScore: avgMatch,
        remoteSharePct: remoteShare,
        medianSalary: median,
        medianEstimated,
        topRequestedSkills,
        sourcesScanned: response.sourcesScanned,
      });

      setScanProgress(100);
      const visibleFor = Date.now() - scanStartedAt;
      const finishDelay = Math.max(450, MIN_VISIBLE_MS - visibleFor);
      window.setTimeout(() => {
        onStageChange('results');
        setScanning(false);
        notify(`Scan complete — ${total} jobs matched against your profile`);
        void import('../lib/notify').then(({ notifyWhenHidden }) =>
          notifyWhenHidden('Scan complete', `${total} jobs matched against your profile — results are ready`));
      }, finishDelay);
    } catch (err) {
      window.clearInterval(ticker);
      setScanning(false);
      onStageChange('profile');
      notify(`Scan failed: ${err instanceof Error ? err.message : 'network error'} — is the API server running?`);
      return;
    }
    window.clearInterval(ticker);
  }, [scanning, profile, onStageChange, notify]);

  const approveAndScan = useCallback(() => {
    // seed target cities from the user's own location when they never picked
    // any (#367): onboarding collects where they live but not where they want
    // jobs — the first scan fired location-blind and returned irrelevant
    // inventory against a generic market. the seed is a default, not a lock:
    // the location editor stays authoritative and edits warn of staleness.
    const seeded = { ...profile };
    if ((seeded.preferredLocations ?? []).length === 0 && typeof seeded.location === 'string' && seeded.location.trim()) {
      const city = seeded.location.split(',')[0].trim();
      if (city) seeded.preferredLocations = [city];
    }
    onProfileChange({ ...seeded, approved: true, approvedAt: new Date().toISOString() });
    onModeChange('market');
    void runScan();
  }, [profile, onProfileChange, onModeChange, runScan]);

  // Derive honest market insights from any scored job set — used both after live scans
  // and after .hbs BYO-AI imports so imported roles unlock the workspace with real stats.
  const deriveInsights = useCallback((scored: JobListing[], sourcesScanned: MarketInsights['sourcesScanned']): MarketInsights => {
    const total = scored.length;
    const liveCount = scored.filter((j) => j.dataOrigin === 'live-api').length;
    const avgMatch = total > 0 ? Math.round(scored.reduce((n, j) => n + j.matchScore, 0) / total) : 0;
    const remoteShare = total > 0 ? Math.round((scored.filter((j) => j.remote).length / total) * 100) : 0;
    // median over disclosed salaries first, but inventory-heavy scans are
    // estimate-rich and disclosure-poor — excluding estimates rendered '—'
    // while the rows visibly carried figures. estimates participate; the
    // label owns the honesty (rendered as EST. when any input was one).
    const withEstimated = scored.map((j) => (j.salaryMin ?? 0) > 0 ? { v: j.salaryMin ?? 0, est: false } : { v: j.estimatedSalaryMin ?? 0, est: true }).filter((x) => x.v > 0);
    const salaries = withEstimated.map((x) => x.v).sort((a, b) => a - b);
    const median = salaries.length > 0 ? salaries[Math.floor(salaries.length / 2)] : 0;
    const medianEstimated = withEstimated.some((x) => x.est);
    const skillCounts = new Map<string, number>();
    for (const j of scored) {
      for (const s of j.requiredSkills) skillCounts.set(s, (skillCounts.get(s) ?? 0) + 1);
    }
    const userSkills = new Set(profile.skills.map((s) => s.toLowerCase()));
    const topRequestedSkills = [...skillCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([skill, count]) => ({ skill, count, hasSkill: userSkills.has(skill) }));
    return { totalScanned: total, liveApiCount: liveCount, avgMatchScore: avgMatch, remoteSharePct: remoteShare, medianSalary: median, medianEstimated, topRequestedSkills, sourcesScanned };
  }, [profile]);

  const updateJob = useCallback((updated: JobListing) => {
    setJobs((js) => js.map((j) => (j.id === updated.id ? updated : j)));
  }, []);

  const tailorResumeForJob = useCallback(
    (job: JobListing) => {
      // Honestly inject missing keywords: only skills already evidenced in the raw resume
      // text or overlapping with existing skill tokens — never fabricate.
      const resumeText = `${profile.rawResumeText ?? ''} ${profile.summary} ${profile.skills.join(' ')}`.toLowerCase();
      // word-boundary matching, never substring: substring false-positives on
      // tokens embedded in words ('go' inside 'governance') — which INJECTS
      // unevidenced keywords, the exact fabrication this gate exists to
      // prevent. and short tokens must not be dropped: the >2 length filter
      // made 'ai' and 'ml' unmatchable, so users evidencing 'AI-driven
      // transformations' verbatim were told they had no evidence (#433).
      const tokenEvidenced = (t: string): boolean => {
        if (t.length < 2) return false;
        try {
          return new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(resumeText);
        } catch {
          return false;
        }
      };
      const honest = job.missingSkills.filter((skill) => {
        const tokens = skill.toLowerCase().split(/[\s/.-]+/).filter((t) => t.length > 1);
        return tokens.some((t) => tokenEvidenced(t));
      });
      if (honest.length === 0) {
        // #388: the blanket 'no honest keyword overlap' copy was wrong in both
        // directions — it fired on rows where the profile ALREADY covers
        // everything (nothing to add, a good outcome misread as failure) and
        // it never said the important truth when evidence is genuinely absent:
        // that injecting would fabricate. say which case happened, honestly.
        if ((job.missingSkills ?? []).length === 0) {
          notify(`Your profile already evidences everything ${job.company} lists — nothing to tailor`);
        } else {
          const missing = (job.missingSkills ?? []).slice(0, 4).join(', ');
          notify(`${job.company} asks for ${missing} — but your resume shows no evidence of them, and injecting them would fabricate. Resume left unchanged; the honest move is a deep-check first`);
        }
        return;
      }
      const tailored: ResumeProfile = {
        ...profile,
        skills: [...profile.skills, ...honest.filter((s) => !profile.skills.includes(s))],
        approved: false,
        tailoredFor: { company: job.company, title: job.title, at: new Date().toISOString() },
      };
      const tabName = `${job.company.split(' ')[0]} · ${job.title.split(' ').slice(0, 2).join(' ')}`;
      if (tabOps.onAddCustomTab) {
        tabOps.onAddCustomTab(tabName, tailored);
        notify(`Tailored profile "${tabName}" created — injected ${honest.length} evidenced keyword${honest.length === 1 ? '' : 's'}: ${honest.join(', ')}`);
      } else {
        onProfileChange(tailored);
        notify(`Resume tailored — injected ${honest.length} evidenced keyword${honest.length === 1 ? '' : 's'}: ${honest.join(', ')}`);
      }
    },
    [profile, tabOps, onProfileChange, notify]
  );

  // the fit gate, shared by both apply paths: a low score warns wherever the
  // click comes from — the automation path is not a bypass (finding 3).
  // the score is scan-time truth: tailoring since then does not update it,
  // and the warning must say so rather than imply gaps still stand (finding 2).
  // anti-rejection geo-fit (#214): an onsite/hybrid job outside the user's
  // selected locations is a near-guaranteed rejection or ghosting no matter
  // how high the skill match is. judged against the locations the user
  // selected in market setup — never guessed from the profile, and remote
  // jobs always fit.
  const geoMismatchReason = (job: JobListing): string => {
    // the shared implementation carries the aliases/state-abbrevs/multi-office
    // rigor (#230) — the gate is a thin wrapper over it
    const overlap = locationsOverlap(profile.preferredLocations ?? [], job.location ?? '', Boolean(job.remote));
    return overlap === false ? (job.location ?? '') : '';
  };

  // posting age — the quietest ghosting signal: a posting open for weeks is
  // often already filled (nobody delisted it) or flooded with hundreds of
  // applications. the warning only fires on adapter-supplied dates — a null
  // postedAt means unknown, and unknown must never read as fresh OR stale.
  const postingAgeDays = (job: JobListing): number | null => {
    // only adapter-supplied publication dates may warn. legacy inventory and
    // older scans carry scan-time defaults or import timestamps in the same
    // field — indistinguishable from real dates without the provenance
    // marker, so anything unmarked is unknown and unknown never warns.
    const provenance = (job as { postedAtSource?: string }).postedAtSource;
    if (provenance !== 'adapter') return null;
    const raw = (job as { postedAt?: string | null }).postedAt;
    if (!raw) return null;
    const at = Date.parse(raw);
    if (Number.isNaN(at)) return null;
    const days = (Date.now() - at) / 86_400_000;
    return days >= 0 ? days : null;
  };

  // #372: the gate must not be a window.confirm — browser automation
  // auto-dismisses those (the click then looks like a silent no-op while
  // telemetry claimed the user 'chose' something they never saw), and the
  // native dialog consumes the user-gesture token the apply flow needs for
  // window.open. the gate is now inline UI: reasons compute pure here, the
  // modal below presents them, and telemetry only records a choice the user
  // actually made.
  const gateReasonsFor = (job: JobListing): string[] | null => {
    const score = job.matchScore ?? 0;
    const lowFit = score > 0 && score < 40;
    const geo = geoMismatchReason(job);
    const age = postingAgeDays(job);
    const stale = age !== null && age >= 21;
    if (!lowFit && !geo && !stale) return null;
    const parts: string[] = [];
    if (lowFit) {
      const missing = (job.missingSkills ?? []).slice(0, 4).join(', ');
      // the strongest possible evidence is the user's own funnel: once 3+
      // outcomes in this fit bucket have resolved, the history speaks — small
      // samples stay silent rather than pretend (#214 pattern learning)
      const overrides = loadStageOverrides();
      // two outcome-carriers: application records, AND job-cards the user
      // tracks manually in the pipeline (queued → applied without an
      // application record — outcomes live under job-<id> keys). both feed
      // the evidence; job-card fit comes from the scan inventory that
      // carries the posting.
      // the score at recording time is the durable truth — inventory lookups
      // mutate history (a rescan reprices or drops the posting). snapshots
      // first; current inventory only backfills pre-snapshot-era outcomes.
      const scoreSnapshots = loadScoreSnapshots();
      const jobCardEvidence = Object.entries(overrides)
        .filter(([k]) => k.startsWith('job-'))
        .map(([k, stage]) => {
          const snap = scoreSnapshots[k];
          if (snap !== undefined) return { stage: String(stage), matchScore: snap };
          const jobId = k.slice(4);
          const j = (jobs ?? []).find((x) => x.id === jobId);
          return j ? { stage: String(stage), matchScore: j.matchScore ?? 0 } : null;
        })
        .filter((x): x is { stage: string; matchScore: number } => x !== null);
      const evidence = gateEvidence(
        [
          ...applications.map((a) => ({
            stage: overrides[a.id] ?? (a.status === 'failed' ? 'queued' : 'applied'),
            matchScore: a.matchScore ?? 0,
          })),
          ...jobCardEvidence,
        ],
        score
      );
      parts.push(
        `Low fit (${score}%) — applying here is very likely a rejection.${missing ? ` Missing at scan time: ${missing}.` : ''}${evidence ? ` ${evidence}` : ''}`
      );
    }
    if (stale && age !== null) {
      const d = Math.floor(age);
      parts.push(
        d >= 35
          ? `Posted ${d} days ago — postings this old are frequently already filled or flooded with applications; silence is the modal outcome. Fresh postings convert far better.`
          : `Posted ${d} days ago — older postings answer less often; the first days of a posting are the high-conversion window.`
      );
    }
    if (geo) {
      parts.push(
        `Location mismatch — this role appears onsite/hybrid in ${geo}, outside your selected locations. Onsite-location mismatches rarely convert; they mostly produce silence.`
      );
    }
    return parts.length ? parts : null;
  };

  // pending gate modal state — the user sees the reasons inline and makes an
  // explicit choice; telemetry records exactly that choice, never a fabricated one
  const [pendingGate, setPendingGate] = useState<{ job: JobListing; reasons: string[]; action: 'manual' | 'auto' } | null>(null);

  // Apply Now is the manual-assist path: open the posting in a new tab and
  // track it immediately, so the user keeps a record even before they finish
  // applying — they flip it to submitted themselves. no account needed, no
  // automation workflow: most users apply by hand, and the old behavior
  // (silently starting a heavyweight automation that needed configured
  // accounts) read as broken to them.
  const applyNow = useCallback(
    (job: JobListing, bypass = false) => {
      if (!job.url) {
        notify('This listing has no apply URL — it may be an index entry without a live posting');
        return;
      }
      // duplicate-application guard: re-applying to the same posting reads as
      // carelessness to exactly the recruiter you already impressed — and ATS
      // dedupes can bin both copies. warn, never block: a reposted role or a
      // closed-out rejection are legitimate re-applies, and only the user
      // knows which this is.
      // match by job id AND by posting URL: copilot-confirmed submissions can
      // carry a different job id for the same underlying posting, and an
      // id-only check would wave the duplicate straight through.
      const normUrl = (u: string) => String(u ?? '').trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[/?#\s]+$/, '');
      const samePosting = (a: ApplicationRecord) => a.jobId === job.id || (a.applyUrl && job.url && normUrl(a.applyUrl) === normUrl(job.url));
      const prior = applications.find((a) => samePosting(a) && a.status !== 'failed');
      // exact matches — same posting id or url — are the SAME VERSION:
      // re-applying always warns, repost or not. the repost welcome applies
      // only when the earlier application belongs to an older version, which
      // by definition matches neither id nor url.
      // the duplicate warning rides the inline gate modal, NEVER
      // window.confirm: confirm auto-dismisses under automation as a silent
      // dead click with zero console output (production-verified) and eats
      // the user-gesture token window.open needs. warn, never block.
      let duplicateWarning: string | null = null;
      if (prior) {
        const when = prior.appliedAt ? new Date(prior.appliedAt).toLocaleDateString() : 'earlier';
        duplicateWarning = `You already have an application recorded for this exact posting (${when}). Applying twice rarely helps — dedupe logic can bin both copies.`;
      } else if (isReposted(job.title, job.company) && isNewestVersion(job.id, job.title, job.company)) {
        // no exact prior — but the role was reposted, so an earlier-version
        // application exists in the user's history. this is the one
        // legitimate re-apply: fresh posting, fresh queue. welcome, don't warn.
        const key = `${job.company}::${job.title}`.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
        const versionPrior = applications.find((a) => `${a.company}::${a.jobTitle}`.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ') === key && a.status !== 'failed');
        if (versionPrior) {
          notify('This role was reposted — your earlier application is most likely closed. A fresh application lands at the top of a new queue.');
        }
      }
      // anti-rejection gate (#214): applying blind to a low-fit job is how
      // rejection statistics accumulate. the user can still proceed — it is
      // their call — but never unknowingly.
      const manualReasons = gateReasonsFor(job);
      const allReasons = [...(duplicateWarning ? [duplicateWarning] : []), ...(manualReasons ?? [])];
      if (allReasons.length > 0 && !bypass) {
        setPendingGate({ job, reasons: allReasons, action: 'manual' });
        return;
      }
      // the confirm dialog can consume the user-gesture token — browsers may
      // then block the popup. a blocked window is NOT an opened application:
      // verify before tracking, or the tracker lies about reality.
      // NO 'noopener' in the feature string: per spec window.open returns null
      // when noopener is passed — the null check below would read every
      // successful open as a blocked popup and the application would never
      // track. instead the opener is cut imperatively on the line below:
      // same-event-loop, so the posting page never gets a window in which
      // it could redirect this tab (reverse tabnabbing).
      const opened = window.open(job.url, '_blank');
      if (opened) opened.opener = null;
      if (!opened) {
        notify('The browser blocked the posting tab — allow popups for this site, or open the link from the job details');
        return;
      }
      updateJob({ ...job, status: 'applying' });

      onApplicationSubmitted({
        id: `manual_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        jobId: job.id,
        jobTitle: job.title,
        company: job.company,
        source: job.source,
        applyUrl: job.url,
        matchScore: job.matchScore ?? 0,
        accountId: 'manual',
        accountLabel: 'manual browser apply',
        mode: 'manual',
        status: 'opened',
        appliedAt: new Date().toISOString(),
        confirmationCode: '',
        tailoredCoverNote: job.tailoredCoverNote ?? '',
      } as ApplicationRecord);
      log(`  → APPLY OPENED — ${job.company} · ${job.title} (tracked — mark submitted when done)`, 'info');
      notify(`Opened ${job.company} in a new tab — tracked as in-progress; flip it to submitted in the tracker when you finish`);
    },
    [updateJob, onApplicationSubmitted, notify, log]
  );

  // the heavyweight automation path stays one click away for users who DID
  // configure accounts — it is a power feature, not the default apply meaning
  const autoApplyNow = useCallback(
    async (job: JobListing, bypass = false) => {
      const account = accounts.find((a) => a.id === autoApplyConfig.accountId) ?? accounts[0];
      if (!account) {
        notify('No account configured — add an account first');
        return;
      }
      const autoReasons = gateReasonsFor(job);
      if (autoReasons && !bypass) {
        setPendingGate({ job, reasons: autoReasons, action: 'auto' });
        return;
      }
      const note = job.tailoredCoverNote?.trim() || generateTailoredCoverNote(profile, job);
      try {
        const res = await startDurableWorkflow({
          job,
          profile,
          account: null,
          mode: 'manual',
          tailoredCoverNote: note,
          emailOtpGuard: true,
        });
        const wf = res.workflow;
        if (wf?.workflowId) {
          if (wf.status === 'awaiting_email_otp') {
            setAwaitingWorkflows((aws) => (aws.some((w) => w.workflowId === wf.workflowId) ? aws : [...aws, wf]));
          }
          log(`  ⟳ REAL APPLICATION STARTED — ${job.company} · ${job.title} (workflow ${wf.workflowId.slice(0, 12)})`, 'info');
          notify(`Real application started for ${job.company} — track it in Apply; if the portal asks for email verification it will pause there for you`);
        } else {
          notify(`Could not start workflow for ${job.company} — see Apply view`);
        }
      } catch {
        notify('Application failed — network error');
      }
    },
    [accounts, autoApplyConfig.accountId, profile, onApplicationSubmitted, updateJob, notify]
  );

  // ---------- parallel auto-apply engine ----------
  const waitSlice = useCallback(async (ms: number) => {
    const sliceMs = 100;
    let elapsed = 0;
    while (elapsed < ms) {
      if (controlRef.current.stopped) return false;
      while (controlRef.current.paused && !controlRef.current.stopped) {
        await new Promise((r) => setTimeout(r, 150));
      }
      if (controlRef.current.stopped) return false;
      await new Promise((r) => setTimeout(r, sliceMs));
      elapsed += sliceMs;
    }
    return true;
  }, []);

  const patchLane = useCallback((laneId: number, patch: Partial<WorkerLaneState>) => {
    setLanes((ls) => ls.map((l) => (l.laneId === laneId ? { ...l, ...patch } : l)));
  }, []);

  // Interactive OTP state machine — SUBMIT_CODE / RESEND_OTP / RESTART_STEP
  const handleOtpAction = useCallback(
    async (
      workflowId: string,
      action: { type: 'SUBMIT_CODE'; code: string } | { type: 'RESEND_OTP' } | { type: 'RESTART_STEP' }
    ): Promise<{ ok: boolean; rejected?: boolean; reason?: string; error?: string }> => {
      const res = await sendOtpAction(workflowId, action);
      if (res.workflow) {
        // keep the awaiting list in sync with the server's durable state machine
        setAwaitingWorkflows((aws) => {
          const stillWaiting = res.workflow.status === 'awaiting_email_otp';
          if (!stillWaiting) return aws.filter((w) => w.workflowId !== workflowId);
          const exists = aws.some((w) => w.workflowId === workflowId);
          return exists ? aws.map((w) => (w.workflowId === workflowId ? res.workflow : w)) : [...aws, res.workflow];
        });
      }
      if (action.type === 'SUBMIT_CODE') {
        if (res.ok && res.application) {
          onApplicationSubmitted(res.application);
          setSessionSubmitted((ss) => [...ss, res.application!]);
          setJobs((js) => js.map((j) => (j.id === res.workflow.jobId ? { ...j, status: 'applied' as const } : j)));
          log(`  ✓ OTP VERIFIED — ${res.application.confirmationCode} · ${res.workflow.company} (interactive submit)`, 'success');
          notify(`Email verified — application to ${res.workflow.company} submitted`);
          const resolver = otpResolversRef.current.get(workflowId);
          if (resolver) {
            otpResolversRef.current.delete(workflowId);
            resolver();
          }
        } else if (res.rejected) {
          log(`  ✗ OTP REJECTED — ${res.reason} · awaiting retry/resend`, 'error');
        }
      } else if (action.type === 'RESEND_OTP' && res.ok) {
        log(`  ↻ OTP resent (${res.resendCount}/3) — fresh 3-minute window`, 'info');
        notify(`Fresh verification code sent — attempt ${res.resendCount}/3`);
      } else if (action.type === 'RESTART_STEP' && res.ok) {
        log(`  ⟲ workflow rolled back to fill checkpoint — fresh OTP session started`, 'info');
        notify('Application restarted — filling the form again from the durable checkpoint');
      }
      return { ok: res.ok, rejected: res.rejected, reason: res.reason, error: res.error };
    },
    [onApplicationSubmitted, log, notify]
  );

  const runWorkerLane = useCallback(
    async (
      laneId: number,
      queue: JobListing[],
      cursor: { next: number },
      account: AccountItem,
      laneStepMs: number
    ) => {
      while (true) {
        if (controlRef.current.stopped) return;
        while (controlRef.current.paused && !controlRef.current.stopped) {
          await new Promise((r) => setTimeout(r, 150));
        }
        if (controlRef.current.stopped) return;

        const idx = cursor.next++;
        if (idx >= queue.length) {
          patchLane(laneId, { status: 'idle', jobId: null, step: 'lane complete' });
          return;
        }
        const job = queue[idx];
        patchLane(laneId, {
          status: 'running',
          jobId: job.id,
          jobTitle: job.title,
          company: job.company,
          matchScore: job.matchScore,
          step: 'wasm_tailor_note',
        });
        log(`[lane ${laneId + 1}] ▸ ${job.title} @ ${job.company} — match ${Math.round(job.matchScore)}%`);

        const note = generateTailoredCoverNote(profile, job);

        // Visual step animation through the durable pipeline stages.
        const visualSteps = ['wasm_tailor_note', 'stagehand_fill_form', 'extract_otp_gate'];
        let aborted = false;
        for (const step of visualSteps) {
          patchLane(laneId, { step });
          if (!(await waitSlice(laneStepMs / 3))) {
            aborted = true;
            break;
          }
        }
        if (aborted) {
          patchLane(laneId, { status: 'idle', jobId: null, step: 'stopped' });
          return;
        }

        if (autoApplyConfig.executionMode === 'dry-run') {
          patchLane(laneId, { status: 'submitted', step: 'dry-run simulated' });
          updateJob({ ...job, status: 'applied', tailoredCoverNote: note });
          log(`[lane ${laneId + 1}] ◌ DRY RUN — ${job.company} simulated`, 'info');
          continue;
        }

        patchLane(laneId, { step: 'POST /api/workflows/apply' });
        try {
          const res = await startDurableWorkflow({
            job,
            profile,
            account,
            mode: autoApplyConfig.executionMode,
            tailoredCoverNote: note,
            emailOtpGuard: autoApplyConfig.emailOtpGuard,
          });

          if (res.workflow.status === 'awaiting_email_otp') {
            patchLane(laneId, {
              status: 'awaiting_email_otp',
              workflowId: res.workflow.workflowId,
              step: `awaiting email otp — ${res.workflow.otpChallenge?.targetEmail ?? 'inbox'}`,
            });
            log(
              `[lane ${laneId + 1}] ⏸ ${job.company} — email verification pause — workflow ${res.workflow.workflowId}`,
              'info'
            );
            setAwaitingWorkflows((aws) => {
              if (aws.some((w) => w.workflowId === res.workflow.workflowId)) return aws;
              return [...aws, res.workflow];
            });
            // Durably wait for the user to verify — lane holds until OTP resolution.
            await new Promise<void>((resolve) => {
              otpResolversRef.current.set(res.workflow.workflowId, resolve);
              // Safety timeout: release lane after 10 minutes regardless.
              window.setTimeout(() => {
                if (otpResolversRef.current.delete(res.workflow.workflowId)) resolve();
              }, 600000);
            });
            if (controlRef.current.stopped) return;
            patchLane(laneId, { status: 'submitted', step: 'otp verified — submitted' });
            continue;
          }

          if (res.application) {
            onApplicationSubmitted(res.application);
            setSessionSubmitted((ss) => [...ss, res.application!]);
            updateJob({ ...job, status: 'applied', tailoredCoverNote: note });
            patchLane(laneId, { status: 'submitted', step: `submitted ${res.application.confirmationCode}` });
            log(`[lane ${laneId + 1}] ✓ SUBMITTED — ${res.application.confirmationCode} · ${job.company}`, 'success');
          } else {
            patchLane(laneId, { status: 'submitted', step: 'workflow completed' });
            updateJob({ ...job, status: 'applied', tailoredCoverNote: note });
          }
        } catch (err) {
          patchLane(laneId, { status: 'failed', step: 'api error' });
          log(`[lane ${laneId + 1}] ✗ failed for ${job.company}: ${err instanceof Error ? err.message : 'network error'}`, 'error');
        }
      }
    },
    [autoApplyConfig, profile, waitSlice, patchLane, updateJob, onApplicationSubmitted, log]
  );

  const startAutoApply = useCallback(async () => {
    if (runningRef.current) return;
    const account = accounts.find((a) => a.id === autoApplyConfig.accountId) ?? accounts[0];
    if (!account) {
      notify('No account configured — add an account first');
      return;
    }
    const trackedIds = new Set(applications.filter((a) => a.status !== 'failed').map((a) => a.jobId));
    const queue = jobs
      .filter((j) => j.status !== 'applied' && j.status !== 'skipped')
      // the tracker is the source of truth: a reopened or re-flipped job can
      // carry a non-terminal status while already having an application
      .filter((j) => !trackedIds.has(j.id))
      .filter((j) => j.matchScore >= autoApplyConfig.minMatchScore)
      .filter((j) => !autoApplyConfig.remoteOnly || j.remote)
      .slice(0, autoApplyConfig.maxApplications);

    if (queue.length === 0) {
      notify('No eligible jobs meet the threshold — lower min match or rescan');
      return;
    }

    // clamp to the hardware-safe lane count — the recommender probe is the
    // honest bound; a stale/persisted config must not oversubscribe the device
    const laneCount = Math.max(1, Math.min(
      autoApplyConfig.parallelJobs,
      queue.length,
      systemResources?.recommendation?.maxSafe ?? 16,
      16
    ));
    runningRef.current = true;
    controlRef.current = { paused: false, stopped: false };
    onStageChange('auto-applying');
    setLanes(
      Array.from({ length: laneCount }).map((_, i) => ({
        laneId: i,
        jobId: null,
        jobTitle: '',
        company: '',
        matchScore: 0,
        step: 'starting',
        status: 'idle' as const,
      }))
    );
    setRunState((rs) => ({ ...rs, running: true, paused: false }));
    log(
      `PARALLEL ENGINE STARTED · ${queue.length} jobs across ${laneCount} concurrent lanes · mode ${autoApplyConfig.executionMode} · otp guard ${autoApplyConfig.emailOtpGuard ? 'on' : 'off'}`,
      'info'
    );

    const cursor = { next: 0 };
    const laneStepMs = Math.max(200, autoApplyConfig.delayMs);
    await Promise.all(queue.length > 0 ? Array.from({ length: laneCount }).map((_, i) => runWorkerLane(i, queue, cursor, account, laneStepMs)) : []);

    const wasStopped = controlRef.current.stopped;
    runningRef.current = false;
    setRunState((rs) => ({ ...rs, running: false, paused: false, activeJobId: null, activeStep: 0 }));
    onStageChange('results');
    log(wasStopped ? 'ENGINE STOPPED BY USER' : 'ENGINE COMPLETE — all lanes drained', wasStopped ? 'info' : 'success');
    notify(wasStopped ? 'Auto-apply stopped' : 'Auto-apply run complete');
  }, [accounts, applications, autoApplyConfig, jobs, systemResources, runWorkerLane, onStageChange, log, notify]);

  const pauseRun = useCallback(() => {
    controlRef.current.paused = true;
    setRunState((rs) => ({ ...rs, paused: true }));
    log('engine paused', 'info');
  }, [log]);

  const resumeRun = useCallback(() => {
    controlRef.current.paused = false;
    setRunState((rs) => ({ ...rs, paused: false }));
    log('engine resumed', 'info');
  }, [log]);

  const stopRun = useCallback(() => {
    controlRef.current.stopped = true;
    controlRef.current.paused = false;
    // Release any lanes parked on OTP so the pool can drain.
    for (const [, resolve] of otpResolversRef.current) resolve();
    otpResolversRef.current.clear();
  }, []);

  const templateName = useMemo(() => {
    const design = profile.design;
    const t = RESUME_TEMPLATES.find((x) => x.id === (design?.templateId ?? DEFAULT_RESUME_DESIGN.templateId));
    return t?.name ?? 'Atlantic Split';
  }, [profile.design]);
  const pageFillPct = useMemo(
    () => estimateA4PageFillPct(profile, clampDesignConfig(profile.design ?? DEFAULT_RESUME_DESIGN)).fillPct,
    [profile]
  );

  const eligibleCount = jobs.filter(
    (j) => j.status !== 'applied' && j.status !== 'skipped' && j.matchScore >= autoApplyConfig.minMatchScore
  ).length;

  const activeLaneJob = lanes.find((l) => l.status === 'running' || l.status === 'awaiting_email_otp');
  const maxActiveStep = runState.activeStep;

  useEffect(() => {
    onTelemetryChange?.({
      stage: scannerStage,
      resumeScore: analysis.overallScore,
      atsScore: analysis.atsScore,
      impactScore: analysis.impactScore,
      keywordScore: analysis.keywordScore,
      structureScore: analysis.structureScore,
      wasmMode,
      wasmTimeUs: analysis.computeTimeUs || lastScoreTimeUs,
      jobsFound: scanning ? Math.round(scanProgress * 0.6) : jobs.length,
      liveApiCount: scanMeta.liveApiCount,
      avgMatch: insights?.avgMatchScore ?? 0,
      appliedCount: applications.length,
      activeJobTitle: activeLaneJob ? `${activeLaneJob.jobTitle} — ${activeLaneJob.company}` : undefined,
      activeApplyStep: maxActiveStep,
      readyToScan: analysis.readyToScan,
      approved: profile.approved,
      activeTemplateName: templateName,
      pageFillPct,
    });
  }, [
    onTelemetryChange,
    scannerStage,
    analysis,
    wasmMode,
    lastScoreTimeUs,
    scanning,
    scanProgress,
    jobs.length,
    scanMeta.liveApiCount,
    insights,
    applications.length,
    activeLaneJob,
    maxActiveStep,
    profile.approved,
    templateName,
    pageFillPct,
  ]);

  const autoApplyPanel = (
    <AutoApplyPanel
      config={autoApplyConfig}
      accounts={accounts}
      eligibleJobs={jobs.filter((j) => j.status !== 'applied' && j.status !== 'skipped' && !applications.some((a) => a.jobId === j.id && a.status !== 'failed'))}
      runState={runState}
      submitted={sessionSubmitted}
      lanes={lanes}
      awaitingWorkflows={awaitingWorkflows}
          allWorkflows={allWorkflows}
      systemResources={systemResources}
      onConfigChange={onConfigChange}
      onStart={() => void startAutoApply()}
      onPause={pauseRun}
      onResume={resumeRun}
      onStop={stopRun}
      onRefreshResources={() => void refreshResources()}
      onOtpAction={handleOtpAction}
    />
  );

  const subChrome = (crumb: string, onBack: () => void) => ({
    breadcrumb: (
      <div className="text-xs text-[#475569] mb-3 select-none">{crumb}</div>
    ),
    backButton: (
      <div className="flex justify-center py-8">
        <button
          onClick={onBack}
          className="min-w-[170px] px-6 py-2.5 rounded-md border border-[#0052CC] text-[#0052CC] bg-white text-sm font-medium hover:bg-[#EBF4FF] transition-colors duration-150"
        >
          Back
        </button>
      </div>
    ),
  });

  const connectedAccounts = accounts.filter((a) => a.status === 'connected').length;
  const queuedCount = jobs.filter((j) => j.status !== 'applied' && j.status !== 'skipped' && j.matchScore >= autoApplyConfig.minMatchScore && !applications.some((a) => a.jobId === j.id && a.status !== 'failed')).length;
  void connectedAccounts;
  void queuedCount;

  return (
    <div className="h-full overflow-y-auto px-6 py-5">
      {pendingGate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4" data-testid="fit-gate-modal" role="dialog" aria-modal="true">
          <div className="w-full max-w-lg rounded-xl bg-white p-6 shadow-2xl dark:bg-[#1E293B]">
            <h3 className="text-base font-bold text-[#0F172A] dark:text-white">Before you apply — read this honestly</h3>
            <p className="mt-1 text-xs text-[#64748B]">{pendingGate.job.company} · {pendingGate.job.title}</p>
            <ul className="mt-4 space-y-2.5">
              {pendingGate.reasons.map((r, i) => (
                <li key={i} className="flex gap-2 text-sm leading-relaxed text-[#334155] dark:text-slate-200">
                  <span className="mt-0.5 text-amber-500">⚠</span><span>{r}</span>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-xs text-[#64748B]">This score is from scan time — if you have tailored since, deep-check the current fit first.</p>
            <div className="mt-5 flex justify-end gap-3">
              <button
                type="button"
                className="rounded-md px-4 py-2 text-sm text-[#475569] hover:bg-[#F1F5F9] dark:hover:bg-slate-700"
                data-testid="fit-gate-skip"
                onClick={() => {
                  // honest telemetry: the user saw the reasons and chose skip —
                  // the log line records exactly that, nothing fabricated (#372)
                  log(`  ⏸ APPLY SKIPPED AT GATE — ${pendingGate.job.company} · ${pendingGate.job.title} (user saw the fit/location/freshness reasons and chose not to apply)`, 'info');
                  setPendingGate(null);
                }}
              >
                Skip — you're right
              </button>
              <button
                type="button"
                className="rounded-md bg-amber-500 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-600"
                data-testid="fit-gate-proceed"
                onClick={() => {
                  const { job, action } = pendingGate;
                  log(`  ⚠ APPLY PAST GATE — ${job.company} · ${job.title} (user read the reasons and accepted the risk)`, 'info');
                  setPendingGate(null);
                  if (action === 'manual') applyNow(job, true);
                  else void autoApplyNow(job, true);
                }}
              >
                Apply anyway — my call
              </button>
            </div>
          </div>
        </div>
      )}
      {pendingThreadLog && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm dark:border-blue-800 dark:bg-blue-950">
          <span>
            {pendingThreadLog.isRefresh ? 'Refresh' : 'Log'} recruiter thread — <strong>{pendingThreadLog.recruiterName}</strong>
            {pendingThreadLog.company ? ` / ${pendingThreadLog.company}` : ''} via {pendingThreadLog.channel},{' '}
            {pendingThreadLog.stampUnknown
              ? 'arrival time unknown — logged as now; correct it in the threads panel if the message is older'
              : `arrived ${new Date(pendingThreadLog.lastInboundAt).toLocaleString()}`}?
            {!pendingThreadLog.isRefresh && pendingThreadLog.note ? <> The note saved with it: <em>"{pendingThreadLog.note.slice(0, 140)}{pendingThreadLog.note.length > 140 ? '…' : ''}"</em></> : null}
            {pendingThreadLog.isRefresh ? ' The decay clock restarts; the existing note stays.' : ' The reply-decay clock starts from that arrival time.'}
          </span>
          <button type="button" className="rounded-md bg-blue-600 px-3 py-1 text-white" onClick={() => confirmThreadLog(true)}>Log thread</button>
          <button type="button" className="rounded-md px-3 py-1" onClick={() => confirmThreadLog(false)}>Dismiss</button>
        </div>
      )}
      {mode === 'status' && wizardOpen && (
        <OnboardingWizard
          initialProfile={profile}
          notify={notify}
          onSaveProfile={(p) => {
            onProfileChange({ ...p, approved: false });
          }}
          onComplete={() => {
            setWizardOpen(false);
            onModeChange('market');
            void runScan();
          }}
        />
      )}

      {mode === 'status' && !wizardOpen && profileEmpty && (
        <div className="h-full flex flex-col items-center justify-center max-w-[1100px] mx-auto" data-testid="empty-profile-gate">
          <div className="surface-card w-full max-w-[560px] px-8 py-10 flex flex-col items-center text-center">
            <span className="w-14 h-14 rounded-full bg-[#EBF4FF] text-[#0052CC] flex items-center justify-center mb-4">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M19 8v6" /><path d="M22 11h-6" /></svg>
            </span>
            <h2 className="text-xl font-bold text-[#0F172A]">Get interview-ready in four steps</h2>
            <p className="text-sm text-[#475569] mt-2 leading-relaxed max-w-[420px]">
              Upload an existing resume to extract your career graph automatically, or start fresh.
            </p>
            <ol className="mt-5 w-full max-w-[400px] space-y-2.5 text-left">
              {[
                ['1', 'Upload your resume', hosted ? 'PDF, DOCX, or TXT — extraction runs inside your private cloud workspace, never shared with other tenants' : 'PDF, DOCX, or TXT — extraction runs locally, nothing leaves your machine'],
                ['2', 'Review your ATS readiness', 'See exactly what automated screening will miss and how to fix it'],
                ['3', 'Tailor to each job', 'Evidence-bound rewrites — the AI can never invent experience you don\'t have'],
                ['4', 'Track every application', 'Stages, follow-ups and interview prep in one place'],
              ].map(([step, title, detail]) => (
                <li key={step} className="flex items-start gap-3">
                  <span className="w-6 h-6 rounded-full bg-[#EBF4FF] text-[#0052CC] text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">{step}</span>
                  <span>
                    <span className="block text-sm font-semibold text-[#0F172A]">{title}</span>
                    <span className="block text-[11px] text-[#475569] leading-snug">{detail}</span>
                  </span>
                </li>
              ))}
            </ol>
            <button
              data-testid="lets-build-profile"
              onClick={() => setWizardOpen(true)}
              className="mt-6 px-8 py-3 rounded-md bg-[#0052CC] text-white text-sm font-semibold hover:bg-[#0747A6] transition-colors duration-150"
            >
              Let's Build Your Profile
            </button>
            <p className="mt-4 text-[11px] text-[#475569]">Market scanning and Autopilot unlock once your profile is ready</p>
          </div>
        </div>
      )}

      {mode === 'status' && !wizardOpen && !profileEmpty && (
        <OverviewCommandCenter
          profile={profile}
          profileName={profile.fullName || 'there'}
          applications={applications}
          matchedJobCount={jobs.length}
          highFitCount={jobs.filter((j) => j.matchScore >= 75 && j.status !== 'applied' && j.status !== 'skipped').length}
          readinessPct={analysis.atsScore}
          onFindRoles={() => {
            onModeChange('market');
            if (jobs.length === 0 && analysis.readyToScan) void runScan();
          }}
          onOpenApply={() => onModeChange('autopilot')}
          onOpenProfiles={() => onModeChange('studio')}
          onOpenActivity={() => onModeChange('analytics')}
          emailConnected={accounts.some((a) => a.status === 'connected' && ['google', 'hotmail', 'outlook', 'email'].includes(a.provider))}
          extensionConnected={extensionConnected}
          onConnectEmail={onConnectEmail}
          onGetPlugin={onGetPlugin}
          notify={notify}
        />
      )}

      {mode === 'autopilot' && (() => {
        const chrome = subChrome('Autopilot › Queue & OTP', () => onModeChange('status'));
        return (
          <div className="max-w-[1200px] mx-auto pb-4">
            {chrome.breadcrumb}

            <div className="grid grid-cols-1 gap-4">
              <div>
                <WorkflowCommandHub
                  profile={profile}
                  accounts={accounts}
                  onChangeProfile={onProfileChange}
                  onSaveAsNewTab={(tabName, p) => tabOps.onAddCustomTab?.(tabName, p)}
                  onRunScan={() => {
                    onModeChange('market');
                    void runScan();
                  }}
                  notify={notify}
                />
              </div>

              <div>
                <HumanInputBanner notify={notify} />
                {(() => {
                  const checks = preflightChecks(accounts, profile);
                  const ready = preflightReady(checks);
                  return (
                    <div className="space-y-3">
                      <PreFlightGate
                        accounts={accounts}
                        profile={profile}
                        onConnectEmail={onOpenEmailAccount}
                        onUpdateProfile={(patch) => onProfileChange({ ...profile, ...patch })}
                      >
                        {(unlocked) => (
                          <div className={`text-[11px] font-medium ${unlocked ? 'text-[#047857]' : 'text-[#B45309]'}`} data-testid="preflight-status-line">
                            {unlocked
                              ? 'All checks green — Launch Parallel Auto-Apply is unlocked below'
                              : 'Complete the checks above to unlock Launch Parallel Auto-Apply'}
                          </div>
                        )}
                      </PreFlightGate>
                      <div className={ready ? '' : 'pointer-events-none opacity-50 select-none'} data-testid="autoapply-panel-wrap" data-locked={!ready || undefined}>
                        {autoApplyPanel}
                      </div>
                    </div>
                  );
                })()}
                <div className="font-mono text-[11px] text-[#475569] px-1 mt-3">
                  {eligibleCount} jobs eligible at ≥{autoApplyConfig.minMatchScore}% match
                </div>
              </div>
            </div>

            {chrome.backButton}
          </div>
        );
      })()}

      {mode === 'studio' && (() => {
        const currentTemplateId = RESUME_TEMPLATES.find((t) => JSON.stringify(clampDesignConfig(t.config)) === JSON.stringify(clampDesignConfig(profile.design ?? DEFAULT_RESUME_DESIGN)))?.id ?? null;
        const hubTabs: Array<{ id: typeof profilesHubTab; label: string }> = [
          { id: 'career', label: 'Career & Experience' },
          { id: 'templates', label: 'Resume Templates' },
          { id: 'contact', label: 'Email & Answers' },
          { id: 'activity', label: 'Activity' },
        ];
        return (
          <div className="h-full flex flex-col max-w-[1400px] mx-auto pb-4" data-testid="profiles-hub">
            <div className="shrink-0 flex items-center gap-1 mb-4 border-b border-[#E2E8F0] overflow-x-auto" data-testid="profiles-hub-tabs">
              {hubTabs.map((tab) => (
                <button
                  key={tab.id}
                  data-testid={`profiles-tab-${tab.id}`}
                  onClick={() => setProfilesHubTab(tab.id)}
                  className={`shrink-0 px-4 py-2.5 text-[13px] font-medium border-b-2 -mb-px transition-colors whitespace-nowrap ${profilesHubTab === tab.id ? 'border-[#0052CC] text-[#0052CC]' : 'border-transparent text-[#64748B] hover:text-[#0F172A]'}`}
                >
                  {tab.label}
                </button>
              ))}
              <div className="flex-1 min-w-2" />
              <button
                onClick={() => onModeChange('status')}
                className="shrink-0 px-3 py-2.5 md:py-1.5 rounded-md border border-[#E2E8F0] text-xs font-medium text-[#334155] hover:bg-[#F1F5F9] mb-1 whitespace-nowrap"
              >
                Back to Overview
              </button>
            </div>

            {profilesHubTab === 'career' && (
              <ProfileStage
                profile={profile}
                analysis={analysis}
                accounts={accounts}
                onChangeProfile={onProfileChange}
                onApprove={approveAndScan}
                scanning={scanning}
                hasMarketResults={jobs.length > 0}
                onViewMarket={() => onModeChange('market')}
                onOpenOrbitAi={() => onModeChange('ai-editor')}
                notify={notify}
              activeProfileId={activeProfileId}
              />
            )}

            {profilesHubTab === 'templates' && (
              <div className="flex-1 min-h-0 overflow-y-auto space-y-4">
              <input
                ref={galleryImportRef}
                type="file"
                accept=".pdf,.docx,.txt,.md,.json,.png,.jpg,.jpeg,.webp"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void importResumeIntoGallery(f);
                  e.target.value = '';
                }}
              />
              <TemplateGallery
                profile={profile}
                selectedId={gallerySelection ?? currentTemplateId}
                onSelect={(id) => setGallerySelection(id)}
                onConfirm={() => {
                  const tpl = RESUME_TEMPLATES.find((t) => t.id === gallerySelection);
                  if (tpl) {
                    onProfileChange({ ...profile, design: clampDesignConfig(tpl.config) });
                    notify(`Applied ${tpl.name} — see the live preview in Career & Experience`);
                  }
                  setProfilesHubTab('career');
                }}
                confirmLabel="Use This Template →"
                onImportResume={() => galleryImportRef.current?.click()}
                onApplyDesign={(cfg) => {
                  onProfileChange({ ...profile, design: clampDesignConfig(cfg) });
                  notify('Applied single-column layout — strict top-to-bottom reading order');
                }}
              />
              <div className="surface-card p-5">
                <h3 className="text-sm font-bold text-[#0F172A] mb-1">Fine-tune design</h3>
                <p className="text-xs text-[#64748B] mb-3">Fonts, colors and spacing of the selected template — every change renders in the live preview instantly.</p>
                <div className="flex flex-col md:flex-row gap-6 items-start">
                  <div className="flex-1 min-w-0 w-full">
                    <CustomizeStudio
                      design={clampDesignConfig(profile.design ?? DEFAULT_RESUME_DESIGN)}
                      onChange={(d) => onProfileChange({ ...profile, design: d })}
                    />
                  </div>
                  {/* mobile-first: the live preview is hidden on desktop widths below lg,
                      but phone users editing design need it most — native details/summary
                      keeps it one tap away without state plumbing */}
                  <details className="lg:hidden w-full mt-4" data-testid="template-preview-mobile">
                    <summary className="cursor-pointer select-none rounded-lg border border-[#E2E8F0] bg-white px-4 py-3 text-sm font-semibold text-[#0F172A] flex items-center justify-between min-h-[44px]">
                      Show live preview
                    </summary>
                    <div className="mt-3 flex justify-center">
                      <LiveA4ResumePreview
                        profile={profile}
                        design={clampDesignConfig(profile.design ?? DEFAULT_RESUME_DESIGN)}
                        onDesignChange={(d) => onProfileChange({ ...profile, design: d })}
                        notify={notify}
                      />
                    </div>
                  </details>
                  <div className="w-[400px] shrink-0 sticky top-2 hidden lg:block" data-testid="templates-live-preview">
                    <LiveA4ResumePreview
                      profile={profile}
                      design={clampDesignConfig(profile.design ?? DEFAULT_RESUME_DESIGN)}
                      onDesignChange={(d) => onProfileChange({ ...profile, design: d })}
                      notify={notify}
                    />
                  </div>
                </div>
              </div>
              </div>
            )}

            {profilesHubTab === 'contact' && (
              <ContactAnswersCard profile={profile} onChangeProfile={onProfileChange} notify={notify} />
            )}

            {profilesHubTab === 'activity' && (
              <ProfileActivityTab />
            )}
          </div>
        );
      })()}

      {mode === 'ai-editor' && (
        <div className="h-full min-h-0">
          <OrbitAiChatTab
            profile={profile}
            profileId={activeProfileId}
            onProfileChange={onProfileChange}
            onSaveAsCopy={(tabName, p) => tabOps.onAddCustomTab?.(tabName, p)}
            notify={notify}
            onConfigureAi={onConfigureAi}
          />
        </div>
      )}

      {mode === 'workflows' && (
        <div className="max-w-[780px] mx-auto py-5">
          {/* key remounts the hub only when the ⌘K palette issues a new deep-link pick */}
          <WorkflowCommandHub
            key={workflowFocus ? `${workflowFocus.id}-${workflowFocus.nonce}` : 'hub'}
            initialSelection={workflowFocus?.id}
            profile={profile}
            accounts={accounts}
            onChangeProfile={onProfileChange}
            onSaveAsNewTab={(tabName, p) => tabOps.onAddCustomTab?.(tabName, p)}
            onRunScan={() => {
              onModeChange('market');
              void runScan();
            }}
            notify={notify}
          />
        </div>
      )}

      {mode === 'analytics' && (() => {
        const chrome = subChrome('Analytics › Pipeline & Workers', () => onModeChange('status'));
        return (
          <div className="pb-4">
            <div className="max-w-[1200px] mx-auto">{chrome.breadcrumb}</div>
            <AnalyticsDashboard
              applications={applications}
              jobs={jobs}
              lanes={lanes}
              scannedCount={scanMeta.total}
              notify={notify}
              profile={profile}
            />
            <VolumeSearchPanel applications={applications} notify={notify} />
            {chrome.backButton}
          </div>
        );
      })()}

      {mode === 'market' && (
        <div className="max-w-[1680px] mx-auto space-y-4 pb-8">
          {profile.tailoredFor && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200" data-testid="tailored-scan-warning">
              <strong>You are scanning as the tailored variant for {profile.tailoredFor.company} · {profile.tailoredFor.title}.</strong>{' '}
              Match scores measure overlap with the keywords that variant injected — not your base evidence. Switch back to your base profile for true fit numbers.
            </div>
          )}
          <div className="text-xs text-[#475569] select-none">
            Market › {marketTab === 'discover' ? 'Discover Jobs' : marketTab === 'queue' ? 'Auto-Apply Queue' : 'Applied Tracker'}
          </div>
          {scanning && (
            <div className="surface-card p-4 sticky top-0 z-30 bg-white dark:bg-[#0F172A] shadow-md">
              <div className="flex items-center gap-5">
                <RadarScan progress={scanProgress} className="w-28 h-28 shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-4 mb-2">
                    <div>
                      <div className="font-display text-sm font-semibold text-[#0F172A]">Scanning live market</div>
                      <div className="font-mono text-[11px] text-[#475569] mt-0.5">REMOTIVE · ARBEITNOW · JOBICY · ADZUNA · 230+ DIRECT ATS — contacts light up as sources answer</div>
                    </div>
                    <span className="font-mono text-xs text-[#0052CC] tabular-nums">{Math.round(scanProgress)}%</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[#F1F3F5] overflow-hidden">
                    <div className="h-full bg-[#0052CC] transition-all duration-300" style={{ width: `${scanProgress}%` }} />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Custom Import Jobs from ChatGPT / Gemini — always accessible in Market, scan or no scan */}
          {!scanning && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  data-testid="hbs-import-toggle"
                  onClick={() => setHbsOpen((v) => !v)}
                  className="whitespace-nowrap px-3.5 py-2.5 md:py-1.5 rounded-md border border-[#0052CC] text-[#0052CC] bg-white text-xs font-medium hover:bg-[#EBF4FF]"
                >
                  Import Jobs from ChatGPT / Gemini
                </button>
                <span className="text-[10px] font-mono text-[#475569] min-w-[200px] flex-1">paste a Google AI / Gemini / ChatGPT-generated job list — strict-validated before import</span>
              </div>

              {hbsOpen && (
                <HbsMarketEngine
                  profile={profile}
                  notify={notify}
                  onClose={() => setHbsOpen(false)}
                  onImport={(validated) => {
                    const rawJobs = validated.map((j, i) => ({
                      id: `hbs-${Date.now().toString(36)}-${i}`,
                      title: j.title,
                      company: j.company,
                      location: j.location,
                      remote: /remote/i.test(j.location),
                      salaryLabel: '',
                      source: 'Direct ATS' as const,
                      dataOrigin: 'market-index' as const,
                      url: j.applyUrl,
                      postedAt: new Date().toISOString(),
                      description: j.description,
                      requiredSkills: j.requiredSkills,
                    }));
                    const { jobs: scored } = scoreJobsWithWasm(profile, rawJobs);
                    const existing = new Set(jobs.map((x) => x.url));
                    const fresh = scored.filter((s) => !existing.has(s.url));
                    const merged = [...fresh, ...jobs];
                    setJobs(merged);
                    setInsights(deriveInsights(merged, [{ name: '.hbs BYO-AI Import', count: fresh.length, status: 'live' }]));
                    onStageChange('results');
                    setHbsOpen(false);
                  }}
                />
              )}
            </div>
          )}

          {/* Target & Market Setup — search-first location workflow + dual-mode discovery */}
                  <LocationSearchPicker
                    selectedLocations={profile.preferredLocations ?? []}
                    workModes={profile.workModes ?? (profile.workMode ? [profile.workMode] : [])}
                    targetRole={profile.targetRoles?.[0] ?? profile.headline}
                    onChange={(patch) => onProfileChange({ ...profile, ...patch })}
                  />
                  {scanMeta.total > 0 && scanMeta.locationsKey !== undefined && scanMeta.locationsKey !== JSON.stringify([...(profile.preferredLocations ?? [])].sort()) && (
                    <div data-testid="location-staleness-hint" className="mt-2 rounded-md border border-[#F59E0B]/40 bg-[#FFFBEB] px-3 py-2 text-[11px] text-[#92400E] leading-relaxed">
                      Locations changed since your last scan — market, currency and salary figures reflect the old selection. Rescan for accurate results.
                    </div>
                  )}

                  {/* dual-mode discovery switcher */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" data-testid="discovery-mode-switcher">
                    <button
                      data-testid="mode-company-targeted"
                      onClick={() => setDiscoveryMode('company')}
                      className={`text-left rounded-lg border p-4 transition-all ${discoveryMode === 'company' ? 'border-[#0052CC] bg-[#EBF4FF]/40 shadow-[0_0_0_1px_#0052CC]' : 'border-[#E2E8F0] bg-white hover:border-[#0052CC]/40'}`}
                    >
                      <div className="text-xs font-semibold text-[#0F172A]">Company-Targeted</div>
                      <div className="text-[11px] text-[#475569] mt-0.5 leading-relaxed">Pick employers from the Top-companies directory — career pages get crawled for matching roles</div>
                    </button>
                    <button
                      data-testid="mode-job-targeted"
                      onClick={() => setDiscoveryMode('job')}
                      className={`text-left rounded-lg border p-4 transition-all ${discoveryMode === 'job' ? 'border-[#0052CC] bg-[#EBF4FF]/40 shadow-[0_0_0_1px_#0052CC]' : 'border-[#E2E8F0] bg-white hover:border-[#0052CC]/40'}`}
                    >
                      <div className="text-xs font-semibold text-[#0F172A]">Job-Targeted Intelligent</div>
                      <div className="text-[11px] text-[#475569] mt-0.5 leading-relaxed">resume-scan ranks all matching roles across any company inside your selected locations + work modes</div>
                    </button>
                  </div>

                  {discoveryMode === 'company' && (
                    <CompanyDirectoryTable
                      focusLocations={profile.preferredLocations ?? []}
                      notify={notify}
                      onQueued={() => notify?.('Company queue staged — scanners will crawl their career pages for matching roles')}
                    />
                  )}




          {!insights && !scanning && jobs.length === 0 && (
            <div className="surface-card max-w-xl mx-auto mt-16 p-8 text-center">
              <div className="font-display text-xl font-bold text-[#0F172A] mb-2">No market scan yet</div>
              <p className="text-sm text-[#475569] leading-relaxed mb-5">
                Scan live job sources with your current resume profile. Results stream into this workspace and stay available while you refine the studio.
              </p>
              <div className="mb-4">
                <div className="text-[11px] font-medium text-[#475569] mb-2">Target employer segments <span className="text-[#94A3B8]">(empty scans everything — preselected from your resume, adjust freely)</span></div>
                <div className="flex flex-wrap justify-center gap-1.5">
                  {['gcc', 'services', 'defence', 'automobile', 'product', 'unicorn', 'startup', 'fintech', 'telecom', 'banking', 'consumer', 'industrial', 'pharma'].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => toggleScanDomain(d)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                        scanDomains.includes(d)
                          ? 'bg-[#0052CC] border-[#0052CC] text-white'
                          : 'bg-white border-[#CBD5E1] text-[#475569] hover:border-[#0052CC] hover:text-[#0052CC]'
                      }`}
                    >
                      {(() => { const Icon = SEGMENT_ICONS[d]; return Icon ? <Icon className="inline w-3 h-3 mr-1 -mt-px" /> : null; })()}
                      {d === 'gcc' ? 'GCCs' : d.charAt(0).toUpperCase() + d.slice(1)}
                    </button>
                  ))}
                </div>
              </div>
              <div className="mb-4">
                <div className="text-[11px] font-medium text-[#475569] mb-2">Company tiers <span className="text-[#94A3B8]">(empty scans all tiers — T1 global majors to T5 emerging startups)</span></div>
                <div className="flex flex-wrap justify-center gap-1.5">
                  {[1, 2, 3, 4, 5].map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => toggleScanTier(t)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                        scanTiers.includes(t)
                          ? 'bg-[#0052CC] border-[#0052CC] text-white'
                          : 'bg-white border-[#CBD5E1] text-[#475569] hover:border-[#0052CC] hover:text-[#0052CC]'
                      }`}
                    >
                      T{t}
                    </button>
                  ))}
                </div>
              </div>
              <button
                onClick={() => void runScan()}
                disabled={!analysis.readyToScan}
                className="px-5 py-2.5 rounded-lg bg-[#0052CC] text-white text-sm font-semibold hover:bg-[#0747A6] disabled:opacity-40 disabled:cursor-not-allowed transition-colors duration-150"
              >
                Scan Market
              </button>
              {!analysis.readyToScan && (
                <div className="text-[11px] text-[#D97706] mt-3">Complete the required resume details in Resume Studio first.</div>
              )}
            </div>
          )}

          {insights && (
            <>
              {/* Market sub-navigation */}
              <div className="flex items-center gap-3 flex-wrap">
                <div className="flex rounded-full bg-[#F1F3F5] p-1">
                  {(
                    [
                      { key: 'discover', label: 'Discover Jobs' },
                      { key: 'queue', label: 'Auto-Apply Queue' },
                      { key: 'tracker', label: 'Applied Tracker' },
                    ] as Array<{ key: MarketSubTab; label: string }>
                  ).map((t) => (
                    <button
                      key={t.key}
                      onClick={() => setMarketTab(t.key)}
                      className={`px-4 py-2.5 md:py-1.5 rounded-full text-xs font-medium transition-all ${
                        marketTab === t.key
                          ? 'bg-white text-[#0F172A] font-semibold shadow-[0_1px_3px_rgba(16,24,40,0.10)]'
                          : 'text-[#475569] hover:text-[#0F172A]'
                      }`}
                    >
                      {t.label}
                      {t.key === 'queue' && eligibleCount > 0 && (
                        <span className="ml-1.5 font-mono text-[11px] tabular-nums text-[#0052CC]">{eligibleCount}</span>
                      )}
                      {t.key === 'tracker' && applications.length > 0 && (
                        <span className="ml-1.5 font-mono text-[11px] tabular-nums text-[#10B981]">{applications.length}</span>
                      )}
                    </button>
                  ))}
                </div>
                {awaitingWorkflows.length > 0 && marketTab !== 'queue' && (
                  <button
                    onClick={() => setMarketTab('queue')}
                    className="flex items-center gap-1.5 px-3 py-2.5 md:py-1.5 rounded-full bg-[#FFFBEB] text-[#D97706] text-xs font-semibold"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-[#D97706] animate-pulse" />
                    {awaitingWorkflows.length} workflow{awaitingWorkflows.length === 1 ? '' : 's'} awaiting OTP
                  </button>
                )}
              </div>

              {marketTab === 'discover' && (
                <div className="min-w-0 space-y-4">
                  {/* Step 4: predicted target role clusters */}
                  {jobs.length > 0 && (
                    <div className="space-y-3" data-testid="role-clusters">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-semibold text-[#0F172A]">Predicted Target Roles</span>
                        <span className="text-[10px] font-mono text-[#475569]">clustered from {jobs.length} scanned roles · verified overlap vs honest gaps</span>
                        <span className="flex-1" />
                        <button
                          data-testid="apply-in-auto-mode"
                          onClick={() => onModeChange('autopilot')}
                          className="px-5 py-2 rounded-md bg-[#0052CC] text-white text-xs font-semibold hover:bg-[#0747A6] transition-colors"
                        >
                          Apply in Auto-Mode →
                        </button>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                        {clusterJobsByRole(jobs, profile.skills).slice(0, 6).map((cluster) => (
                          <div key={cluster.title} className="rounded-md border border-[#E2E8F0] bg-white px-4 py-3.5" data-testid={`role-cluster-${cluster.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}>
                            <div className="flex items-baseline gap-2">
                              <span className="text-sm font-bold text-[#0F172A] flex-1 min-w-0 truncate">{cluster.title}</span>
                              <span className="text-[11px] font-mono text-[#0052CC] font-semibold shrink-0">{cluster.jobs.length} match{cluster.jobs.length === 1 ? '' : 'es'}</span>
                            </div>
                            <div className="text-[10px] font-mono text-[#475569] mt-0.5">avg match {cluster.avgMatchScore}%</div>
                            <div className="mt-2 flex flex-wrap gap-1">
                              {cluster.verifiedOverlap.slice(0, 5).map((s) => (
                                <span key={s} className="text-[9px] font-medium px-1.5 py-0.5 rounded-full bg-[#ECFDF5] text-[#047857]">{s} ✓</span>
                              ))}
                              {cluster.honestGaps.slice(0, 4).map((s) => (
                                <span key={s} className="text-[9px] font-medium px-1.5 py-0.5 rounded-full bg-[#FEF2F2] text-[#BE123C]">{s} gap</span>
                              ))}
                              {cluster.verifiedOverlap.length === 0 && cluster.honestGaps.length === 0 && (
                                <span className="text-[10px] text-[#475569]">skill tags enrich as jobs are scored</span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="mb-3 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] font-medium text-[#475569] mr-1">Segments</span>
                      {['gcc', 'services', 'defence', 'automobile', 'product', 'unicorn', 'startup', 'fintech', 'telecom', 'banking', 'consumer', 'industrial', 'pharma'].map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => toggleScanDomain(d)}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-medium border transition-colors ${
                            scanDomains.includes(d)
                              ? 'bg-[#0052CC] border-[#0052CC] text-white'
                              : 'bg-white border-[#CBD5E1] text-[#475569] hover:border-[#0052CC] hover:text-[#0052CC]'
                          }`}
                        >
                          {(() => { const Icon = SEGMENT_ICONS[d]; return Icon ? <Icon className="inline w-2.5 h-2.5 mr-0.5 -mt-px" /> : null; })()}
                          {d === 'gcc' ? 'GCCs' : d.charAt(0).toUpperCase() + d.slice(1)}
                        </button>
                      ))}
                      <span className="text-[10px] font-medium text-[#475569] ml-2 mr-1">Tiers</span>
                      {[1, 2, 3, 4, 5].map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => toggleScanTier(t)}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-medium border transition-colors ${
                            scanTiers.includes(t)
                              ? 'bg-[#0052CC] border-[#0052CC] text-white'
                              : 'bg-white border-[#CBD5E1] text-[#475569] hover:border-[#0052CC] hover:text-[#0052CC]'
                          }`}
                        >
                          T{t}
                        </button>
                      ))}
                      {(scanDomains.length > 0 || scanTiers.length > 0) && (
                        <span className="text-[9px] text-[#94A3B8] ml-auto">rescan applies changes</span>
                      )}
                    </div>
                  </div>
                  <ResultsStage
                    jobs={jobs}
                    insights={insights}
                    profile={profile}
                    onUpdateJob={updateJob}
                    onApplyNow={(job) => applyNow(job)}
                    onAutoApplyNow={(job) => void autoApplyNow(job)}
                    onRescan={() => void runScan()}
                    scanning={scanning}
                    autoApplyThreshold={autoApplyConfig.minMatchScore}
                    onEditResume={() => onModeChange('studio')}
                    onOpenAutoApply={() => setMarketTab('queue')}
                    onOpenInLinkedIn={onOpenInLinkedIn}
                    onTailorResume={tailorResumeForJob}
                    applications={applications}
                    notify={notify}
                  />
                </div>
              )}

              {marketTab === 'queue' && (
                <div className="min-w-0">
                  {autoApplyPanel}
                  <div className="font-mono text-[11px] text-[#475569] px-1 mt-3">
                    {eligibleCount} jobs eligible at ≥{autoApplyConfig.minMatchScore}% match
                  </div>
                </div>
              )}

              {marketTab === 'tracker' && (
                <AppliedTracker
                  applications={applications}
                  jobs={jobs}
                  activeProfileName={profiles.find((p) => p.id === activeProfileId)?.tabName ?? 'Active Profile'}
                  notify={notify}
                  profile={profile}
                />
              )}

              <div className="flex justify-center py-8">
                <button
                  onClick={() => onModeChange('status')}
                  className="min-w-[170px] px-6 py-2.5 rounded-md border border-[#0052CC] text-[#0052CC] bg-white text-sm font-medium hover:bg-[#EBF4FF] transition-colors duration-150"
                >
                  Back
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
