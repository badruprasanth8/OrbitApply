import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ExternalLink, Zap, Save, SkipForward, RefreshCcw, Pencil, Search, Linkedin, X,
  LayoutGrid, Rows3, RotateCw,
} from 'lucide-react';
import type { ApplicationRecord, JobListing, MarketInsights, ResumeProfile } from '../types';
import { generateTailoredCoverNote } from '../wasm/engine';
import { DeepCheckPanel } from './DeepCheckPanel';
import { formatRelativeDate, formatSalaryRange, normalizeCurrency } from '../lib/format';
import { displayJobDescription } from '../lib/htmlEntities';
import { analyzeJobSignals, LOW_FIT_THRESHOLD } from '../lib/jobSignals';
import { RotatingChevron } from './ProcessIcon';
import { JobInspectorDrawer } from './market/JobInspectorDrawer';
import { useHostedMode } from './HostedAccountMenu';
import { ScanScene } from './EmptyStateScene';
import {
  PORTAL_PILLS,
  loadSavedSearches,
  persistSavedSearches,
  portalKeyForJob,
  type SavedSearch,
} from './market/marketTypes';

const PRESET_SEARCHES: SavedSearch[] = [
  { id: 'preset-staff', label: 'Staff Full-Stack · Remote', query: 'staff full-stack', minMatch: 0, workMode: 'remote', portal: null },
  { id: 'preset-principal', label: 'Principal Frontend · Bengaluru / Global', query: 'principal frontend', minMatch: 75, workMode: 'any', portal: null },
  { id: 'preset-ai', label: 'AI Systems Engineer', query: 'ai systems', minMatch: 0, workMode: 'any', portal: null },
];

/** Candidate-first quality signals — ghost-job protection + low-fit honesty. */
function JobSignalBadges({ job }: { job: JobListing }) {
  const signals = analyzeJobSignals({
    postedAt: (job as { postedAt?: string }).postedAt ?? null,
    firstSeenAt: (job as { firstSeenAt?: string }).firstSeenAt ?? null,
    repostCount: (job as { repostCount?: number }).repostCount ?? 0,
    alignmentPct: job.matchScore,
    postedAtSource: (job as { postedAtSource?: string }).postedAtSource,
  });
  if (signals.badges.length === 0) return null;
  return (
    <>
      {signals.badges.map((b) => (
        <span
          key={b.label}
          data-testid={b.kind === 'amber' ? 'ghost-badge' : b.kind === 'green' ? 'fresh-badge' : 'lowfit-badge'}
          title={b.kind === 'amber' ? signals.ghostReasons.join(' · ') : b.kind === 'green' ? 'Posted within the last 72 hours — applications in a posting\'s first days convert at several times the rate of week-old ones' : 'Alignment below 75% — you can still apply, but your time is probably better spent on stronger matches'}
          className={b.kind === 'amber' ? 'badge badge-amber' : b.kind === 'green' ? 'badge badge-green' : 'badge badge-rose'}
        >
          {b.label}
        </span>
      ))}
    </>
  );
}

/** employer favicon — duckduckgo's icon service rather than google's, in
 * line with the product's privacy posture. renders nothing when the row
 * carries no employer domain; broken icons degrade to nothing visually. */
function TierBadge({ tier }: { tier?: number }) {
  if (!tier) return null;
  return (
    <span
      title={`Tier ${tier} employer`}
      className="inline-flex items-center px-1 rounded text-[9px] font-bold leading-3 border border-[#CBD5E1] text-[#64748B] mr-1 align-middle"
    >
      T{tier}
    </span>
  );
}

function CompanyIcon({ site, company }: { site?: string; company: string }) {
  const [failed, setFailed] = useState(false);
  if (!site || failed) return null;
  return (
    <img
      src={`https://icons.duckduckgo.com/ip3/${site}.ico`}
      alt=""
      width={16}
      height={16}
      className="inline-block rounded-sm align-[-3px] mr-1"
      loading="lazy"
      onError={() => setFailed(true)}
      title={company}
    />
  );
}

function MatchRing({ score, size = 48 }: { score: number; size?: number }) {
  const color = score >= 75 ? '#34d399' : score >= 55 ? '#22d3ee' : score >= 40 ? '#fbbf24' : '#64748b';
  const r = 17;
  const circ = 2 * Math.PI * r;
  const scale = size / 48;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r * scale} stroke="rgba(148,163,184,0.12)" strokeWidth={4 * scale} fill="none" />
        <circle cx={size / 2} cy={size / 2} r={r * scale} stroke={color} strokeWidth={4 * scale} fill="none" strokeLinecap="round" strokeDasharray={circ * scale} strokeDashoffset={circ * scale * (1 - score / 100)} className="transition-all duration-500" />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">
        <span className="font-mono text-[11px] font-bold tabular-nums" style={{ color }}>{Math.round(score)}</span>
      </div>
    </div>
  );
}

/** hosted-mode depth honesty: server-side scanning shares per-IP rate limits
 * across every tenant and can never reach inventory behind the user's own
 * logins (linkedin, naukri). the desktop app scans from the user's machine —
 * its own ip, its own browser sessions — so the honest answer to "why so thin"
 * is the download, not an apology. dismissible per-device; reappears only
 * after a real upgrade in what the hosted scan can do. */
function HostedDepthBanner() {
  const hosted = useHostedMode();
  const isDesktop = Boolean(window.orbitDesktop?.isDesktop);
  const [dismissed, setDismissed] = useState(() => {
    try { return localStorage.getItem('orbit-hosted-depth-dismissed') === '1'; } catch { return false; }
  });
  if (!hosted || isDesktop || dismissed) return null;
  return (
    <div className="surface-card p-3 border-l-2 border-[#0052CC] flex items-start gap-3" data-testid="hosted-depth-banner">
      <div className="flex-1 text-xs text-[#475569] leading-relaxed">
        <span className="font-semibold text-[#0F172A]">This scan is the hosted depth.</span>{' '}
        Server-side scanning shares rate limits across all users and cannot reach inventory behind your own logins
        (LinkedIn, Naukri) — where most mass-market roles actually live. The desktop app scans from your machine,
        your IP, your browser sessions: deeper inventory at no cost to anyone.
      </div>
      <a
        href="https://github.com/badruprasanth8/resume-scan/releases/latest"
        target="_blank"
        rel="noreferrer"
        className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#0052CC] text-white text-[11px] font-medium hover:bg-[#0747A6] transition-colors"
      >
        <ExternalLink size={11} /> Download desktop
      </a>
      <button
        onClick={() => {
          try { localStorage.setItem('orbit-hosted-depth-dismissed', '1'); } catch { /* private mode */ }
          setDismissed(true);
        }}
        className="shrink-0 text-[#475569] hover:text-[#0F172A] mt-0.5"
        title="Dismiss"
      >
        <X size={13} />
      </button>
    </div>
  );
}


// median formatting honors the scan's normalized currency (rows carry it
// server-side): india scans read lakhs here exactly like the row labels,
// instead of the hardcoded dollar-k conversion that contradicted them.
function formatMedianSalary(v: number, jobs: ReadonlyArray<{ salaryCurrency?: string | null }>): string {
  const currency = jobs.find((j) => typeof j.salaryCurrency === 'string')?.salaryCurrency ?? 'USD';
  if (currency === 'INR' && v >= 100000) {
    const lakh = v / 100000;
    return `₹${lakh % 1 === 0 ? lakh : lakh.toFixed(1)}L`;
  }
  const sym = currency === 'INR' ? '₹' : currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : '$';
  return `${sym}${Math.round(v / 1000)}k`;
}

export function ResultsStage({
  jobs,
  insights,
  profile,
  onUpdateJob,
  onApplyNow,
  onAutoApplyNow,
  onRescan,
  scanning = false,
  autoApplyThreshold = 70,
  onEditResume,
  onOpenAutoApply,
  onOpenInLinkedIn,
  onTailorResume,
  applications = [],
  notify,
}: {
  jobs: JobListing[];
  insights: MarketInsights;
  profile: ResumeProfile;
  onUpdateJob: (job: JobListing) => void;
  onApplyNow: (job: JobListing) => void;
  onAutoApplyNow?: (job: JobListing) => void;
  onRescan: () => void;
  scanning?: boolean;
  autoApplyThreshold?: number;
  onEditResume: () => void;
  onOpenAutoApply: () => void;
  onOpenInLinkedIn: (url: string) => void;
  onTailorResume?: (job: JobListing) => void;
  applications?: ApplicationRecord[];
  notify: (msg: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [minMatch, setMinMatch] = useState(0);
  const [workModeFilter, setWorkModeFilter] = useState<'any' | 'remote' | 'hybrid' | 'onsite'>('any');
  const [portalFilter, setPortalFilter] = useState<string | null>(null);
  const [sourceFilter, setSourceFilter] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<'match' | 'salary' | 'recent'>('match');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [skillFilter, setSkillFilter] = useState<string | null>(null);
  const [view, setView] = useState<'cards' | 'table'>('cards');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [rescanning, setRescanning] = useState(false);
  useEffect(() => { if (!scanning) setRescanning(false); }, [scanning]);
  const [customSearches, setCustomSearches] = useState<SavedSearch[]>(() => loadSavedSearches());
  const [activeSearchId, setActiveSearchId] = useState<string | null>(null);
  const [inspectorJobId, setInspectorJobId] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const isDesktop = Boolean(window.orbitDesktop?.isDesktop);

  const profileSkills = profile.skills;

  // "/" focuses search from anywhere
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '/' && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLTextAreaElement)) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const filtered = useMemo(() => {
    let out = jobs.filter((j) => j.status !== 'skipped');
    if (query) {
      const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
      out = out.filter((j) => {
        const hay = `${j.title} ${j.company} ${j.location ?? ""} ${j.description}`.toLowerCase();
        return tokens.every((t) => hay.includes(t));
      });
    }
    if (minMatch > 0) out = out.filter((j) => j.matchScore >= minMatch);
    if (workModeFilter === 'remote') out = out.filter((j) => j.remote);
    else if (workModeFilter === 'onsite') out = out.filter((j) => !j.remote);
    else if (workModeFilter === 'hybrid') out = out.filter((j) => j.remote || /hybrid/i.test(`${j.location} ${j.description}`));
    if (portalFilter) out = out.filter((j) => portalKeyForJob(j) === portalFilter);
    if (sourceFilter) out = out.filter((j) => j.source === sourceFilter);
    if (skillFilter) out = out.filter((j) => j.requiredSkills.includes(skillFilter));
    const sorted = [...out];
    if (sortBy === 'match') sorted.sort((a, b) => b.matchScore - a.matchScore);
    else if (sortBy === 'salary') sorted.sort((a, b) => (b.salaryMax ?? 0) - (a.salaryMax ?? 0));
    else sorted.sort((a, b) => +new Date(b.postedAt) - +new Date(a.postedAt));
    return sorted;
  }, [jobs, query, minMatch, workModeFilter, portalFilter, sourceFilter, sortBy, skillFilter]);

  const eligibleCount = jobs.filter((j) => j.status !== 'applied' && j.status !== 'skipped').length;
  const skillSet = new Set(profileSkills.map((s) => s.toLowerCase()));
  const anyFilterActive = Boolean(query) || minMatch > 0 || workModeFilter !== 'any' || Boolean(portalFilter) || Boolean(sourceFilter) || Boolean(skillFilter);

  const clearFilters = () => {
    setQuery('');
    setMinMatch(0);
    setWorkModeFilter('any');
    setPortalFilter(null);
    setSourceFilter(null);
    setSkillFilter(null);
    setActiveSearchId(null);
  };

  const applySavedSearch = (s: SavedSearch) => {
    setQuery(s.query);
    setMinMatch(s.minMatch);
    setWorkModeFilter(s.workMode);
    setPortalFilter(s.portal);
    setSourceFilter(null);
    setSkillFilter(null);
    setActiveSearchId(s.id);
  };

  const saveCurrentSearch = () => {
    const labelBase = query.trim() || `${workModeFilter !== 'any' ? workModeFilter : 'all roles'} · ≥${minMatch}%`;
    const label = labelBase.length > 42 ? `${labelBase.slice(0, 40)}…` : labelBase;
    const search: SavedSearch = {
      id: `custom-${Date.now()}`,
      label,
      query,
      minMatch,
      workMode: workModeFilter,
      portal: portalFilter,
    };
    const next = [...customSearches, search];
    setCustomSearches(next);
    persistSavedSearches(next);
    setActiveSearchId(search.id);
    notify(`Saved search "${label}"`);
  };

  const inspectorJob = inspectorJobId ? jobs.find((j) => j.id === inspectorJobId) ?? null : null;

  const addToQueue = (job: JobListing) => {
    onUpdateJob({ ...job, status: 'queued' });
    // #374: the queue only auto-fires at the configured threshold — a job
    // added below it is real but invisible in the default view, and the old
    // toast claimed a plain 'added' either way. say which truth happened.
    notify(
      job.matchScore >= autoApplyThreshold
        ? `${job.title} @ ${job.company} added to Auto-Apply queue`
        : `${job.title} @ ${job.company} queued — but at ${job.matchScore}% it's below your ≥${autoApplyThreshold}% auto-fire threshold; it won't fire automatically (deep-check + tailor first, or lower the threshold)`
    );
  };

  const autoTailorSelected = () => {
    const targets = filtered.filter((j) => selectedIds.has(j.id));
    for (const j of targets) {
      if (!j.tailoredCoverNote?.trim()) {
        onUpdateJob({ ...j, tailoredCoverNote: generateTailoredCoverNote(profile, j) });
      }
    }
    notify(`Cover notes tailored for ${targets.length} job${targets.length === 1 ? '' : 's'}`);
  };

  const addSelectedToQueue = () => {
    const targets = filtered.filter((j) => selectedIds.has(j.id) && j.status !== 'applied' && j.status !== 'queued');
    for (const j of targets) {
      onUpdateJob({ ...j, status: 'queued', tailoredCoverNote: j.tailoredCoverNote?.trim() || generateTailoredCoverNote(profile, j) });
    }
    const belowCount = targets.filter((j) => j.matchScore < autoApplyThreshold).length;
    notify(
      belowCount === 0
        ? `${targets.length} job${targets.length === 1 ? '' : 's'} added to Auto-Apply queue`
        : `${targets.length} queued — ${belowCount} below your ≥${autoApplyThreshold}% auto-fire threshold won't fire automatically`
    );
    setSelectedIds(new Set());
    onOpenAutoApply();
  };

  const toggleExpand = (job: JobListing) => {
    if (expandedId === job.id) {
      setExpandedId(null);
      return;
    }
    // Pre-populate cover note if empty
    if (!job.tailoredCoverNote?.trim()) {
      onUpdateJob({ ...job, tailoredCoverNote: generateTailoredCoverNote(profile, job) });
    }
    setExpandedId(job.id);
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectHighMatch = () => {
    setSelectedIds(new Set(filtered.filter((j) => j.matchScore >= 80 && j.status !== 'applied').map((j) => j.id)));
  };

  const jobMetaRow = (job: JobListing) => {
    const rel = formatRelativeDate(job.postedAt);
    return (
      <div className="flex items-center gap-2 mt-1.5 flex-wrap">
        <span className="px-1.5 py-0.5 rounded bg-[#F1F3F5] text-[11px] font-mono text-[#475569]">{job.source}</span>
        <span className={`px-1.5 py-0.5 rounded text-[11px] font-mono ${job.dataOrigin === 'live-api' ? 'bg-[#EEEDFE] text-[#0052CC]' : 'bg-[#F1F3F5] text-[#475569]'}`}>
          {job.dataOrigin === 'live-api' ? 'LIVE API' : 'MARKET INDEX'}
        </span>
        <span className="text-[11px] font-mono text-[#475569] tabular-nums" title={rel.exact}>{rel.label}</span>
      </div>
    );
  };

  const expandedDetails = (job: JobListing) => (
    <div className="mt-3 pt-3 border-t border-[#E2E8F0] grid grid-cols-1 lg:grid-cols-2 gap-3">
      <div>
        <div className="font-mono text-[11px] tracking-widest text-[#475569] mb-1">DESCRIPTION</div>
        <p className="text-xs text-[#475569] leading-relaxed max-h-40 overflow-y-auto">{job.description ? displayJobDescription(job.description) : 'No description available.'}</p>
      </div>
      <div>
        <div className="flex items-center justify-between mb-1">
          <span className="font-mono text-[11px] tracking-widest text-[#475569]">TAILORED COVER NOTE (EDITABLE)</span>
          <span className="flex items-center gap-2">
            <span className="font-mono text-[11px] text-[#475569] tabular-nums">{(job.tailoredCoverNote ?? '').length} chars</span>
            <button
              onClick={() => { onUpdateJob({ ...job, tailoredCoverNote: generateTailoredCoverNote(profile, job) }); notify('Cover note regenerated'); }}
              className="flex items-center gap-1 text-[11px] text-[#0052CC] hover:text-[#0052CC]"
            >
              <RotateCw size={10} /> Regenerate
            </button>
          </span>
        </div>
        <textarea
          className="w-full bg-[#F1F3F5] rounded-lg px-3 py-2 text-xs text-[#0F172A] outline-none focus:shadow-[0_0_0_2px_#0052CC] h-32 resize-none"
          value={job.tailoredCoverNote ?? ''}
          placeholder="Cover note will be generated when applying…"
          onChange={(e) => onUpdateJob({ ...job, tailoredCoverNote: e.target.value })}
        />
      </div>
      <div className="lg:col-span-2">
        <DeepCheckPanel job={job} profile={profile} />
      </div>
    </div>
  );

  const actionButtons = (job: JobListing, compact = false) => {
    // the application record is the source of truth once it exists — the job
    // status mirrors it only loosely, and the sweep caught cards offering
    // Apply Now on jobs already sitting in the tracker
    // multiple entries per posting are legitimate now (a reapply is a new
    // attempt with its own id) — the LATEST attempt is the live one:
    // reading the first would show a stale submitted badge over the active
    // reapplication, or keep it in-progress after the new attempt completes
    const application = [...applications].reverse().find((a) => a.jobId === job.id);
    const applied = job.status === 'applied' || application?.status === 'submitted';
    const inProgress = !applied && (job.status === 'applying' || application?.status === 'opened');
    // low-fit jobs keep apply available (user autonomy) but demote the CTA —
    // a prominent blue Apply Now directly beside "Low Fit — Skip Recommended"
    // is the product contradicting itself
    const lowFit = typeof job.matchScore === 'number' && job.matchScore < LOW_FIT_THRESHOLD;
    return (
      <div className={`flex ${compact ? 'flex-row' : 'flex-col'} gap-1.5 shrink-0`}>
        {inProgress && (
          <span
            className="px-3 py-3 md:py-1.5 rounded-lg bg-amber-400/15 text-[#D97706] text-xs font-semibold text-center"
            title="You opened this posting — finish applying, then mark it submitted in the tracker"
          >
            In progress
          </span>
        )}
        {(inProgress || applied) && job.url && (
          <button
            onClick={(e) => { e.stopPropagation(); onApplyNow(job); }}
            title="Reopen the posting — routed through the tracker so duplicates stay warned and one posting keeps one record"
            className="px-3 py-3 md:py-1.5 rounded-lg bg-transparent hover:bg-[#F1F3F5] text-[#64748B] text-xs font-medium transition-colors border border-[#E2E8F0]"
          >
            Open posting
          </button>
        )}
        {applied && (
          <span
            className="px-3 py-3 md:py-1.5 rounded-lg bg-emerald-400/15 text-[#047857] text-xs font-semibold text-center"
            title="Application submitted — tracked in the applications drawer"
          >
            Applied ✓
          </span>
        )}
        {!applied && !inProgress && (
          <button
            onClick={(e) => { e.stopPropagation(); onApplyNow(job); }}
            title="Open the posting in a new tab — tracked as in-progress"
            className={lowFit
              ? "px-3 py-3 md:py-1.5 rounded-lg bg-[#F1F3F5] hover:bg-[#E2E8F0] text-[#475569] text-xs font-semibold transition-colors"
              : "px-3 py-3 md:py-1.5 rounded-lg bg-[#0052CC] hover:bg-[#0052CC]/90 text-white text-xs font-semibold transition-colors"}
          >
            Apply Now
          </button>
        )}
        {!applied && onTailorResume && (
          <button
            onClick={(e) => { e.stopPropagation(); onTailorResume(job); }}
            title="One click — tailor your resume to this job's keywords"
            className="px-3 py-3 md:py-1.5 rounded-lg bg-[#F1F3F5] hover:bg-[#E2E8F0] text-[#0F172A] text-xs font-semibold transition-colors border border-[#E2E8F0]"
          >
            Customize resume
          </button>
        )}
        {!applied && !inProgress && onAutoApplyNow && (
          <button
            onClick={(e) => { e.stopPropagation(); onAutoApplyNow(job); }}
            title="Power feature — start the automation workflow (needs a configured account)"
            className="px-2 py-1.5 rounded-lg text-[#94A3B8] hover:text-[#475569] text-[10px] font-mono transition-colors"
          >
            auto-apply
          </button>
        )}
        <div className="flex gap-1">
          <button
            onClick={(e) => { e.stopPropagation(); onUpdateJob({ ...job, status: job.status === 'saved' ? 'new' : 'saved' }); notify(job.status === 'saved' ? 'Removed from saved' : 'Job saved'); }}
            className="p-1.5 rounded-lg bg-[#F1F3F5] text-[#475569] hover:text-[#0052CC] hover:bg-[#F1F3F5]"
            title="Save"
          >
            <Save size={12} />
          </button>
          <button
            onClick={(e) => { e.stopPropagation(); onUpdateJob({ ...job, status: 'skipped' }); notify('Job skipped'); }}
            className="p-1.5 rounded-lg bg-[#F1F3F5] text-[#475569] hover:text-[#D97706] hover:bg-[#F1F3F5]"
            title="Skip"
          >
            <SkipForward size={12} />
          </button>
          <button
            onClick={(e) => { e.stopPropagation(); window.open(job.url, '_blank', 'noopener'); }}
            className="p-1.5 rounded-lg bg-[#F1F3F5] text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F3F5]"
            title="Open URL"
          >
            <ExternalLink size={12} />
          </button>
          {isDesktop && (
            <button
              onClick={(e) => { e.stopPropagation(); onOpenInLinkedIn(job.url); }}
              className="p-1.5 rounded-lg bg-[#F1F3F5] text-[#475569] hover:text-[#0284C7] hover:bg-[#F1F3F5]"
              title="Open in LinkedIn tab"
            >
              <Linkedin size={12} />
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className={inspectorJob ? 'flex flex-col md:flex-row gap-4 items-start' : 'space-y-4'} data-testid="jobs-master-detail">
      <div className={inspectorJob ? 'flex-1 min-w-0 space-y-4' : 'contents'}>
      <HostedDepthBanner />

      {/* Market intelligence strip */}
      <div className="surface-card p-4">
        <div className="grid grid-cols-5 gap-3 mb-3">
          {[
            { label: 'TOTAL SCANNED', value: insights.totalScanned, color: 'text-[#0F172A]' },
            { label: 'LIVE API JOBS', value: insights.liveApiCount, color: 'text-[#0052CC]' },
            { label: 'AVG MATCH', value: `${insights.avgMatchScore}%`, color: 'text-[#0052CC]' },
            { label: 'REMOTE', value: `${insights.remoteSharePct}%`, color: 'text-[#10B981]' },
            { label: (insights as { medianEstimated?: boolean }).medianEstimated ? 'MEDIAN EST. SALARY' : 'MEDIAN SALARY', value: insights.medianSalary > 0 ? formatMedianSalary(insights.medianSalary, jobs) : '—', color: 'text-[#D97706]' },
          ].map((s) => (
            <div key={s.label} className="text-center">
              <div className={`font-display text-xl font-bold tabular-nums ${s.color}`}>{s.value}</div>
              <div className="font-mono text-[11px] tracking-widest text-[#475569]">{s.label}</div>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-[11px] tracking-widest text-[#475569] mr-1">TOP MARKET SKILLS:</span>
          {insights.topRequestedSkills.slice(0, 8).map((t) => (
            <button
              key={t.skill}
              onClick={() => setSkillFilter(skillFilter === t.skill ? null : t.skill)}
              className={`px-2 py-0.5 rounded-full border text-[11px] font-mono transition-colors ${
                skillFilter === t.skill
                  ? 'border-violet-400/60 bg-[#EBF4FF] text-[#0052CC]'
                  : t.hasSkill || skillSet.has(t.skill)
                    ? 'border-emerald-400/30 bg-emerald-400/10 text-[#10B981]'
                    : 'border-amber-400/30 bg-[#D97706]/10 text-[#D97706]'
              }`}
              title={`${t.count} jobs request ${t.skill}${t.hasSkill ? ' — you have this skill' : ' — missing from your resume'}`}
            >
              {t.skill} · {t.count}
            </button>
          ))}
          {skillFilter && (
            <button onClick={() => setSkillFilter(null)} className="text-[11px] text-[#475569] hover:text-[#0F172A] ml-1">clear</button>
          )}
        </div>
      </div>

      {/* 2-tier toolbar */}
      <div className="space-y-2">
        {/* Row 1: search, sort, view, actions, primary CTA */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-[260px]">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#475569]" />
            <input
              ref={searchRef}
              className="w-full bg-[#F1F3F5] border-0 shadow-none rounded-md pl-8 pr-14 py-2 text-xs text-[#0F172A] outline-none transition-all duration-150 ease-out focus:bg-white focus:shadow-[0_0_0_2px_#0052CC]"
              placeholder="Search roles, companies, keywords…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
              {query && (
                <button onClick={() => setQuery('')} className="text-[#475569] hover:text-[#0F172A]" title="Clear search">
                  <X size={12} />
                </button>
              )}
              <kbd className="px-1.5 py-0.5 rounded border border-[#E2E8F0] bg-[#F1F3F5]/80 font-mono text-[11px] text-[#475569]">/</kbd>
            </div>
          </div>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            className="bg-[#F1F3F5] rounded-lg px-2 py-2 text-xs text-[#0F172A] outline-none shrink-0"
          >
            <option value="match">Sort: Match</option>
            <option value="salary">Sort: Salary</option>
            <option value="recent">Sort: Recent</option>
          </select>
          <div className="flex rounded-full bg-[#F1F3F5] p-0.5 overflow-hidden shrink-0">
            <button
              onClick={() => setView('cards')}
              className={`p-2 transition-colors ${view === 'cards' ? 'bg-[#EBF4FF] text-[#0052CC]' : 'text-[#475569] hover:bg-[#F1F3F5]'}`}
              title="Cards view"
            >
              <LayoutGrid size={13} />
            </button>
            <button
              onClick={() => setView('table')}
              className={`p-2 transition-colors ${view === 'table' ? 'bg-[#EBF4FF] text-[#0052CC]' : 'text-[#475569] hover:bg-[#F1F3F5]'}`}
              title="Table view"
            >
              <Rows3 size={13} />
            </button>
          </div>
          <button
            disabled={scanning}
            onClick={() => { setRescanning(true); onRescan(); }}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white text-xs text-[#0F172A] hover:bg-[#F1F3F5] transition-colors shrink-0"
          >
            <RefreshCcw size={12} className={scanning || rescanning ? 'animate-spin' : ''} /> {scanning ? 'Scanning…' : 'Rescan'}
          </button>
          <button onClick={onEditResume} className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white text-xs text-[#0F172A] hover:bg-[#F1F3F5] transition-colors shrink-0">
            <Pencil size={12} /> Edit Resume
          </button>
          <button
            onClick={onOpenAutoApply}
            className="ml-auto flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#0F172A] text-white text-xs font-semibold hover:bg-[#0F172A]/90 transition-colors shrink-0"
          >
            <Zap size={13} /> Auto Apply ({eligibleCount})
          </button>
        </div>

        {/* Row 2: saved searches */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-[11px] tracking-widest text-[#475569] mr-1">SAVED SEARCHES:</span>
          {[...PRESET_SEARCHES, ...customSearches].map((s) => (
            <button
              key={s.id}
              onClick={() => applySavedSearch(s)}
              className={`px-3 py-1.5 rounded-full text-[11px] font-medium transition-all ${
                activeSearchId === s.id
                  ? 'bg-[#0F172A] text-white'
                  : 'bg-[#F1F3F5] text-[#475569] hover:bg-[#EAE6DF] hover:text-[#0F172A]'
              }`}
              title={`Query: "${s.query}" · match ≥${s.minMatch}% · ${s.workMode}`}
            >
              {s.label}
            </button>
          ))}
          <button
            onClick={saveCurrentSearch}
            className="px-3 py-1.5 rounded-full bg-[#EBF4FF] text-[#0052CC] text-[11px] font-semibold hover:bg-[#D8EBFF] transition-colors"
          >
            + Save Search
          </button>
        </div>

        {/* Row 3: smart filters */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {/* portal pills */}
          <div className="flex flex-wrap items-center gap-1">
            {PORTAL_PILLS.map((p) => {
              const active = p === 'All' ? portalFilter === null : portalFilter === p;
              return (
                <button
                  key={p}
                  onClick={() => { setPortalFilter(p === 'All' ? null : p); setActiveSearchId(null); }}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-all ${
                    active ? 'bg-[#0F172A] text-white' : 'bg-[#F1F3F5] text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  {p}
                </button>
              );
            })}
          </div>

          {/* work mode segmented */}
          <div className="flex rounded-full bg-[#F1F3F5] p-1">
            {(['any', 'remote', 'hybrid', 'onsite'] as const).map((m) => (
              <button
                key={m}
                onClick={() => { setWorkModeFilter(m); setActiveSearchId(null); }}
                className={`px-3 py-1 rounded-full text-[11px] font-medium capitalize transition-all ${
                  workModeFilter === m ? 'bg-white text-[#0F172A] shadow-[0_1px_3px_rgba(16,24,40,0.10)]' : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {m === 'any' ? 'Any' : m}
              </button>
            ))}
          </div>

          {/* min match stepper pills */}
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-[11px] tracking-widest text-[#475569]">MATCH:</span>
            <div className="flex rounded-full bg-[#F1F3F5] p-1">
              {[
                { label: 'All', value: 0 },
                { label: '75%+', value: 75 },
                { label: '85%+', value: 85 },
                { label: '90%+', value: 90 },
              ].map((opt) => (
                <button
                  key={opt.value}
                  onClick={() => { setMinMatch(opt.value); setActiveSearchId(null); }}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-mono tabular-nums transition-all ${
                    minMatch === opt.value ? 'bg-white text-[#0052CC] font-bold shadow-[0_1px_3px_rgba(16,24,40,0.10)]' : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <span className="font-mono text-[11px] text-[#475569] tabular-nums">
            Showing {filtered.length} of {jobs.filter((j) => j.status !== 'skipped').length} jobs
          </span>
          {anyFilterActive && (
            <button onClick={clearFilters} className="text-[11px] text-[#0052CC] hover:text-[#5B21B6]">
              Clear filters
            </button>
          )}
        </div>
      </div>

      {/* Floating batch action bar */}
      {selectedIds.size > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2.5 rounded-full bg-white pl-5 pr-2 py-2 shadow-[0_8px_32px_-4px_rgba(16,24,40,0.22),0_2px_6px_rgba(16,24,40,0.08)]"
        >
          <span className="font-mono text-xs text-[#0F172A] tabular-nums font-bold whitespace-nowrap">
            {selectedIds.size} Job{selectedIds.size === 1 ? '' : 's'} Selected
          </span>
          <span className="w-px h-5 bg-[#EAE6DF]" />
          <button onClick={selectHighMatch} className="text-xs text-[#475569] hover:text-[#0052CC] whitespace-nowrap">Select ≥80%</button>
          <button onClick={autoTailorSelected} className="px-3.5 py-2 rounded-full bg-[#EBF4FF] text-[#0052CC] text-xs font-semibold hover:bg-[#D8EBFF] transition-colors whitespace-nowrap">
            Auto-Tailor All
          </button>
          <button
            onClick={addSelectedToQueue}
            className="px-4 py-2 rounded-full text-white text-xs font-bold transition-all hover:brightness-105 whitespace-nowrap"
            style={{ background: 'linear-gradient(135deg,#0052CC,#0747A6)', boxShadow: '0 4px 14px -2px rgba(236,0,140,0.35)' }}
          >
            Add to Auto-Apply Queue
          </button>
          <button onClick={() => setSelectedIds(new Set())} className="p-1.5 rounded-full text-[#475569] hover:bg-[#F1F3F5] hover:text-[#0F172A]" title="Clear selection">
            <X size={13} />
          </button>
        </motion.div>
      )}

      {/* Cards view */}
      {view === 'cards' && (
        <div className="space-y-2.5">
          {filtered.length === 0 && (
            <div className="surface-card p-8 text-center" data-testid="results-empty-filters">
              <ScanScene />
              <div className="text-sm font-medium text-[#0F172A] mt-2">No jobs match the current filters</div>
              <div className="text-xs text-[#475569] mt-1">Loosen the filters or scan again — inventory refreshes continuously</div>
            </div>
          )}
          {filtered.map((job, idx) => {
            const expanded = expandedId === job.id;
            const applied = job.status === 'applied';
            return (
              <motion.div
                key={job.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(idx * 0.03, 0.4), duration: 0.25 }}
                onClick={() => setInspectorJobId(job.id)}
                className={`rounded-lg p-4 transition-all cursor-pointer shadow-[0_1px_2px_rgba(16,24,40,0.04),0_8px_24px_-4px_rgba(16,24,40,0.05)] ${
                  applied ? 'bg-emerald-400/5' : 'bg-white hover:shadow-[0_2px_4px_rgba(16,24,40,0.05),0_12px_28px_-4px_rgba(16,24,40,0.07)]'
                }`}
              >
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={selectedIds.has(job.id)}
                    onChange={() => toggleSelect(job.id)}
                    onClick={(e) => e.stopPropagation()}
                    className="mt-3.5 accent-violet-400 shrink-0"
                    title="Select for bulk apply"
                  />
                  <MatchRing score={job.matchScore} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-display text-sm font-semibold text-[#0F172A]">{job.title}</span>
                      {applied && <span className="px-1.5 py-0.5 rounded bg-emerald-400/20 text-[#10B981] text-[11px] font-mono">APPLIED ✓</span>}
                      {job.status === 'saved' && <span className="px-1.5 py-0.5 rounded bg-[#EBF4FF] text-[#0052CC] text-[11px] font-mono">SAVED</span>}
                      {job.status === 'queued' && <span className="px-1.5 py-0.5 rounded bg-[#EBF4FF] text-[#0052CC] text-[11px] font-mono">QUEUED</span>}
                      <JobSignalBadges job={job} />
                    </div>
                    <div className="text-xs text-[#475569] mt-0.5">
                      <TierBadge tier={job.companyTier} /><CompanyIcon site={job.companySite} company={job.company} />{job.company} · {job.location} {job.remote && <span className="text-[#10B981]">· Remote</span>} · <span className="text-[#D97706]/90 tabular-nums">{formatSalaryRange(job.salaryMin, job.salaryMax, job.salaryLabel, normalizeCurrency(profile.currency))}</span>
                    </div>
                    {jobMetaRow(job)}
                    <div className="flex flex-wrap gap-1 mt-2">
                      {[...new Set(job.matchedSkills)].map((s) => (
                        <span key={s} className="px-1.5 py-0.5 rounded bg-emerald-400/10 border border-emerald-400/25 text-[#10B981] text-[11px]">{s}</span>
                      ))}
                      {[...new Set(job.missingSkills)].map((s) => (
                        <span key={s} className="px-1.5 py-0.5 rounded bg-[#D97706]/10 border border-amber-400/20 text-[#D97706]/80 text-[11px]">{s}</span>
                      ))}
                    </div>
                  </div>
                  <div className="flex flex-col gap-1.5 shrink-0">
                    {actionButtons(job)}
                    <button
                      onClick={(e) => { e.stopPropagation(); toggleExpand(job); }}
                      className="flex items-center justify-center gap-1 text-[11px] text-[#475569] hover:text-[#0F172A]"
                    >
                      <RotatingChevron open={expanded} size={11} />
                      details
                    </button>
                  </div>
                </div>
                {expanded && expandedDetails(job)}
              </motion.div>
            );
          })}
        </div>
      )}

      {/* Table view */}
      {view === 'table' && (
        <div className="surface-card overflow-hidden">
          <div className="overflow-x-auto max-h-[560px] overflow-y-auto">
            <table className="w-full text-left min-w-[900px]">
              <thead className="sticky top-0 z-10 bg-[#FFFFFF]/95 backdrop-blur-xl">
                <tr className="font-mono text-[11px] tracking-widest text-[#475569] border-b border-[#E2E8F0]">
                  <th className="py-2.5 pl-3 pr-2 w-8"></th>
                  <th className="py-2.5 px-2 w-16">MATCH</th>
                  <th className="py-2.5 px-2">ROLE & COMPANY</th>
                  <th className="py-2.5 px-2">SALARY</th>
                  <th className="py-2.5 px-2">SOURCE</th>
                  <th className="py-2.5 px-2">POSTED</th>
                  <th className="py-2.5 px-2">STATUS</th>
                  <th className="py-2.5 px-2 text-right pr-4">ACTIONS</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-10 text-center">
                        <ScanScene />
                        <div className="text-sm font-medium text-[#0F172A] mt-2">No jobs match the current filters</div>
                        <div className="text-xs text-[#475569] mt-1">Loosen the filters or scan again — inventory refreshes continuously</div>
                      </td>
                  </tr>
                )}
                {filtered.map((job) => {
                  const expanded = expandedId === job.id;
                  const rel = formatRelativeDate(job.postedAt);
                  return [
                    <tr
                      key={job.id}
                      onClick={() => setInspectorJobId(job.id)}
                      className={`border-b border-[#E2E8F0] cursor-pointer transition-colors ${expanded ? 'bg-[#0052CC]/5' : 'hover:bg-[#F8FAFC]'}`}
                    >
                      <td className="py-2.5 pl-3 pr-2" onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" checked={selectedIds.has(job.id)} onChange={() => toggleSelect(job.id)} className="accent-violet-400" />
                      </td>
                      <td className="py-1.5 px-2"><MatchRing score={job.matchScore} size={36} /></td>
                      <td className="py-2.5 px-2 max-w-[280px]">
                        <div className="text-xs font-medium text-[#0F172A] truncate">{job.title}</div>
                        <div className="text-[11px] text-[#475569] truncate"><TierBadge tier={job.companyTier} /><CompanyIcon site={job.companySite} company={job.company} />{job.company} · {job.location}{job.remote ? ' · Remote' : ''}</div>
                      </td>
                      <td className="py-2.5 px-2 font-mono text-[11px] text-[#D97706]/90 tabular-nums whitespace-nowrap">
                        {formatSalaryRange(job.salaryMin, job.salaryMax, job.salaryLabel, normalizeCurrency(profile.currency))}
                      </td>
                      <td className="py-2.5 px-2">
                        <span className="px-1.5 py-0.5 rounded bg-[#F1F3F5] text-[11px] font-mono text-[#475569] whitespace-nowrap">{job.source}</span>
                      </td>
                      <td className="py-2.5 px-2 font-mono text-[11px] text-[#475569] tabular-nums whitespace-nowrap" title={rel.exact}>{rel.label}</td>
                      <td className="py-2.5 px-2">
                        {job.status === 'applied' && <span className="px-1.5 py-0.5 rounded bg-emerald-400/20 text-[#10B981] text-[11px] font-mono">APPLIED</span>}
                        {job.status === 'saved' && <span className="px-1.5 py-0.5 rounded bg-[#EBF4FF] text-[#0052CC] text-[11px] font-mono">SAVED</span>}
                      {job.status === 'queued' && <span className="px-1.5 py-0.5 rounded bg-[#EBF4FF] text-[#0052CC] text-[11px] font-mono">QUEUED</span>}
                        {job.status === 'new' && <span className="px-1.5 py-0.5 rounded bg-[#F1F3F5] text-[#475569] text-[11px] font-mono">NEW</span>}
                      </td>
                      <td className="py-2.5 px-2 pr-4" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1.5">
                          {actionButtons(job, true)}
                          <RotatingChevron open={expanded} size={11} />
                        </div>
                      </td>
                    </tr>,
                    expanded && (
                      <tr key={`${job.id}-details`} className="border-b border-[#E2E8F0] bg-white/90">
                        <td colSpan={8} className="px-6 py-3">
                          {expandedDetails(job)}
                        </td>
                      </tr>
                    ),
                  ];
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      </div>

      {/* Executive dossier — persistent right pane (master-detail) */}
      {inspectorJob && (
        <div className="w-full md:w-[420px] shrink-0 md:sticky top-4 max-h-[calc(100vh-120px)] overflow-y-auto rounded-xl border border-[#E2E8F0] bg-white shadow-sm" data-testid="job-dossier-pane">
      <JobInspectorDrawer
        job={inspectorJob}
        profile={profile}
        onClose={() => setInspectorJobId(null)}
        onUpdateJob={onUpdateJob}
        onAddToQueue={addToQueue}
        onTailorResume={(job) => {
          if (onTailorResume) onTailorResume(job);
          else notify('Resume tailoring is wired in the workspace shell');
        }}
        notify={notify}
      />
        </div>
      )}
    </div>
  );
}
