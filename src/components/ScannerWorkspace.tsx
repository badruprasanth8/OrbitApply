import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AccountItem,
  ApplicationRecord,
  AutoApplyConfig,
  DurableWorkflowRecord,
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
import { scanJobs, submitApplication, fetchSystemResources, startDurableWorkflow, sendOtpAction, fetchDurableWorkflows } from '../lib/api';
import { ProfileStage, type ProfileTabOps } from './ProfileStage';
import { WorkflowCommandHub } from './WorkflowCommandHub';
import { ResultsStage } from './ResultsStage';
import { AutoApplyPanel, type AutoApplyRunState } from './AutoApplyPanel';
import { HumanInputBanner } from './HumanInputBanner';
import { AppliedTracker } from './market/AppliedTracker';
import type { MarketSubTab } from './market/marketTypes';
import { RESUME_TEMPLATES, DEFAULT_RESUME_DESIGN, clampDesignConfig, estimateA4PageFillPct } from '../lib/resumeDesign';
import { isProfileEmpty } from '../lib/onboarding';
import { AnalyticsDashboard } from './AnalyticsDashboard';
import { TemplateGallery } from './TemplateGallery';
import { PreFlightGate } from './PreFlightGate';
import { HbsMarketEngine } from './HbsMarketEngine';
import { GlobeLocationPicker } from './GlobeLocationPicker';
import { CompanyDirectoryTable } from './CompanyDirectoryTable';
import { clusterJobsByRole, preflightChecks, preflightReady } from '../lib/journey';
import { OnboardingWizard } from './OnboardingWizard';
import type { ScannerStageCompositionProps } from '../motion/ScannerStageComposition';

function timeStamp(): string {
  return new Date().toLocaleTimeString('en-US', { hour12: false });
}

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
}) {
  const [jobs, setJobs] = useState<JobListing[]>([]);
  const [insights, setInsights] = useState<MarketInsights | null>(null);
  const [scanMeta, setScanMeta] = useState<{ liveApiCount: number; total: number }>(() => {
    try {
      return JSON.parse(localStorage.getItem('orbit-scan-meta') ?? '{"liveApiCount":0,"total":0}') as { liveApiCount: number; total: number };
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
  const [wizardOpen, setWizardOpen] = useState(false);
  const [studioView, setStudioView] = useState<'gallery' | 'editor'>('gallery');
  const [gallerySelection, setGallerySelection] = useState<ResumeTemplateId | null>(null);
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
    const rehydrate = async () => {
      const res = await fetchDurableWorkflows();
      if (cancelled || !res?.workflows) return;
      // server journal is the source of truth — workflows checkpoint server-side
      // before their first step, so anything the server dropped is genuinely gone
      const awaiting = res.workflows.filter((w) => w.status === 'awaiting_email_otp');
      setAwaitingWorkflows(awaiting);
      setAllWorkflows(res.workflows);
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

    const ticker = window.setInterval(() => {
      setScanProgress((p) => Math.min(92, p + Math.random() * 9));
    }, 260);

    try {
      const response = await scanJobs({
        targetRoles: profile.targetRoles,
        skills: profile.skills,
        workMode: profile.workMode,
        preferredLocations: profile.preferredLocations,
        minSalary: profile.minSalary,
      });

      const { jobs: scored, computeTimeUs } = scoreJobsWithWasm(profile, response.jobs);
      setLastScoreTimeUs(computeTimeUs);
      setJobs(scored);
      const liveCount = scored.filter((j) => j.dataOrigin === 'live-api').length;
      setScanMeta({ liveApiCount: liveCount, total: scored.length });
      try { localStorage.setItem('orbit-scan-meta', JSON.stringify({ liveApiCount: liveCount, total: scored.length })); } catch { /* quota */ }

      const total = scored.length;
      const avgMatch = total > 0 ? Math.round(scored.reduce((n, j) => n + j.matchScore, 0) / total) : 0;
      const remoteShare = total > 0 ? Math.round((scored.filter((j) => j.remote).length / total) * 100) : 0;
      const salaries = scored.map((j) => j.salaryMin ?? 0).filter((s) => s > 0).sort((a, b) => a - b);
      const median = salaries.length > 0 ? salaries[Math.floor(salaries.length / 2)] : 0;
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
        topRequestedSkills,
        sourcesScanned: response.sourcesScanned,
      });

      setScanProgress(100);
      window.setTimeout(() => {
        onStageChange('results');
        setScanning(false);
        notify(`Scan complete — ${total} jobs ranked by WASM engine in ${computeTimeUs} μs`);
      }, 450);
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
    onProfileChange({ ...profile, approved: true, approvedAt: new Date().toISOString() });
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
    const salaries = scored.map((j) => j.salaryMin ?? 0).filter((s) => s > 0).sort((a, b) => a - b);
    const median = salaries.length > 0 ? salaries[Math.floor(salaries.length / 2)] : 0;
    const skillCounts = new Map<string, number>();
    for (const j of scored) {
      for (const s of j.requiredSkills) skillCounts.set(s, (skillCounts.get(s) ?? 0) + 1);
    }
    const userSkills = new Set(profile.skills.map((s) => s.toLowerCase()));
    const topRequestedSkills = [...skillCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([skill, count]) => ({ skill, count, hasSkill: userSkills.has(skill) }));
    return { totalScanned: total, liveApiCount: liveCount, avgMatchScore: avgMatch, remoteSharePct: remoteShare, medianSalary: median, topRequestedSkills, sourcesScanned };
  }, [profile]);

  const updateJob = useCallback((updated: JobListing) => {
    setJobs((js) => js.map((j) => (j.id === updated.id ? updated : j)));
  }, []);

  const tailorResumeForJob = useCallback(
    (job: JobListing) => {
      // Honestly inject missing keywords: only skills already evidenced in the raw resume
      // text or overlapping with existing skill tokens — never fabricate.
      const resumeText = `${profile.rawResumeText ?? ''} ${profile.summary} ${profile.skills.join(' ')}`.toLowerCase();
      const honest = job.missingSkills.filter((skill) => {
        const tokens = skill.toLowerCase().split(/[\s/.-]+/).filter((t) => t.length > 2);
        return tokens.some((t) => resumeText.includes(t));
      });
      if (honest.length === 0) {
        notify(`No honest keyword overlap found for ${job.company} — resume left unchanged`);
        return;
      }
      const tailored: ResumeProfile = {
        ...profile,
        skills: [...profile.skills, ...honest.filter((s) => !profile.skills.includes(s))],
        approved: false,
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

  const applyNow = useCallback(
    async (job: JobListing) => {
      const account = accounts.find((a) => a.id === autoApplyConfig.accountId) ?? accounts[0];
      if (!account) {
        notify('No account configured — add an account first');
        return;
      }
      const note = job.tailoredCoverNote?.trim() || generateTailoredCoverNote(profile, job);
      try {
        const { application } = await submitApplication({
          job,
          profile,
          accountId: account.id,
          accountLabel: account.label,
          mode: 'manual',
          tailoredCoverNote: note,
        });
        onApplicationSubmitted(application);
        updateJob({ ...job, status: 'applied', tailoredCoverNote: note });
        notify(`Applied to ${job.company} — ${application.confirmationCode}`);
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
              `[lane ${laneId + 1}] ⏸ ${job.company} — EMAIL OTP GATE hit, dbos checkpoint ${res.workflow.workflowId}`,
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
    const queue = jobs
      .filter((j) => j.status !== 'applied' && j.status !== 'skipped')
      .filter((j) => j.matchScore >= autoApplyConfig.minMatchScore)
      .filter((j) => !autoApplyConfig.remoteOnly || j.remote)
      .slice(0, autoApplyConfig.maxApplications);

    if (queue.length === 0) {
      notify('No eligible jobs meet the threshold — lower min match or rescan');
      return;
    }

    const laneCount = Math.max(1, Math.min(autoApplyConfig.parallelJobs, queue.length, 16));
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
  }, [accounts, autoApplyConfig, jobs, runWorkerLane, onStageChange, log, notify]);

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
      eligibleJobs={jobs.filter((j) => j.status !== 'applied' && j.status !== 'skipped')}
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
      <div className="text-xs text-[#5B6470] mb-3 select-none">{crumb}</div>
    ),
    backButton: (
      <div className="flex justify-center py-8">
        <button
          onClick={onBack}
          className="min-w-[170px] px-6 py-2.5 rounded-md border border-[#0066CC] text-[#0066CC] bg-white text-sm font-medium hover:bg-[#EBF4FF] transition-colors duration-150"
        >
          Back
        </button>
      </div>
    ),
  });

  const connectedAccounts = accounts.filter((a) => a.status === 'connected').length;
  const queuedCount = jobs.filter((j) => j.status !== 'applied' && j.status !== 'skipped' && j.matchScore >= autoApplyConfig.minMatchScore).length;

  return (
    <div className="h-full overflow-y-auto px-6 py-5">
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
            <span className="w-14 h-14 rounded-full bg-[#EBF4FF] text-[#0066CC] flex items-center justify-center mb-4">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M19 8v6" /><path d="M22 11h-6" /></svg>
            </span>
            <h2 className="text-xl font-bold text-[#1F2937]">Add a profile to continue</h2>
            <p className="text-sm text-[#5B6470] mt-2 leading-relaxed max-w-[400px]">
              Upload an existing resume to extract your career graph automatically, or start fresh.
            </p>
            <button
              data-testid="lets-build-profile"
              onClick={() => setWizardOpen(true)}
              className="mt-6 px-8 py-3 rounded-md bg-[#0066CC] text-white text-sm font-semibold hover:bg-[#0052A3] transition-colors duration-150"
            >
              Let's Build Your Profile
            </button>
            <p className="mt-4 text-[11px] text-[#5B6470]">Market scanning and Autopilot unlock once your profile is ready</p>
          </div>
        </div>
      )}

      {mode === 'status' && !wizardOpen && !profileEmpty && (
        <div className="h-full flex flex-col max-w-[1100px] mx-auto">
          {/* Readiness banner */}
          <div className="surface-card w-full px-6 py-5 flex items-center gap-4 mt-2">
            <span className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${analysis.readyToScan ? 'bg-[#ECFDF5] text-[#10B981]' : 'bg-[#FFFBEB] text-[#F59E0B]'}`}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
            </span>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-semibold text-[#1F2937]">
                {analysis.readyToScan
                  ? `Your profile is ATS-ready (${Math.round(analysis.atsScore)}%) — ${connectedAccounts} account${connectedAccounts === 1 ? '' : 's'} connected, engines ready`
                  : `Profile incomplete — ATS score ${Math.round(analysis.atsScore)}%, finish the required details to scan`}
              </div>
              <div className="text-xs text-[#5B6470] mt-0.5">
                WASM engine {wasmMode === 'wasm' ? 'active' : 'in JS fallback'} · {applications.length} application{applications.length === 1 ? '' : 's'} submitted
              </div>
            </div>
            <button
              onClick={() => {
                onModeChange('market');
                if (jobs.length === 0 && analysis.readyToScan) void runScan();
              }}
              disabled={!analysis.readyToScan}
              className="px-6 py-2.5 rounded-md bg-[#0066CC] text-white text-sm font-semibold hover:bg-[#0052A3] disabled:opacity-40 disabled:cursor-not-allowed transition-colors duration-150 shrink-0"
            >
              Scan Market
            </button>
          </div>

          {/* 3-pillar command center */}
          <div className="flex-1 flex flex-col items-center justify-center gap-12 py-8">
            <div className="flex items-start justify-center gap-24">
              {([
                {
                  label: 'Resume',
                  count: Math.round(analysis.atsScore),
                  suffix: '%',
                  badgeTone: analysis.readyToScan ? 'bg-[#F59E0B]' : 'bg-[#EF4444]',
                  icon: (
                    <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6" /><path d="M16 13H8" /><path d="M16 17H8" /><path d="M10 9H8" /></svg>
                  ),
                  go: () => onModeChange('studio'),
                },
                {
                  label: 'Matches',
                  count: jobs.length,
                  suffix: '',
                  badgeTone: 'bg-[#F59E0B]',
                  icon: (
                    <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="2" /></svg>
                  ),
                  go: () => onModeChange('market'),
                },
                {
                  label: 'Queue',
                  count: queuedCount,
                  suffix: '',
                  badgeTone: queuedCount > 0 ? 'bg-[#EF4444]' : 'bg-[#F59E0B]',
                  icon: (
                    <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round"><path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z" /></svg>
                  ),
                  go: () => onModeChange('autopilot'),
                },
              ]).map((pillar) => (
                <button
                  key={pillar.label}
                  onClick={pillar.go}
                  className="group flex flex-col items-center gap-4 transition-transform duration-150 hover:-translate-y-1"
                >
                  <span className="relative w-[140px] h-[140px] rounded-full bg-[#F1F3F5] flex items-center justify-center text-[#64748B] group-hover:bg-[#E5E8EC] transition-colors duration-150">
                    {pillar.icon}
                    <span className={`absolute top-0 right-0 min-w-[30px] h-[30px] px-2 whitespace-nowrap rounded-full ${pillar.badgeTone} text-white font-mono text-[13px] tabular-nums flex items-center justify-center shadow-sm`}>
                      {pillar.count}{pillar.suffix}
                    </span>
                  </span>
                  <span className="flex items-center gap-1.5 text-base font-medium text-[#1F2937]">
                    {pillar.label}
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#0066CC" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4" /><path d="M12 8h.01" /></svg>
                  </span>
                </button>
              ))}
            </div>
            <div className="flex flex-col items-center gap-5">
              <p className="text-sm text-[#5B6470]">
                {jobs.length > 0
                  ? `Your last market scan found ${jobs.length} matching roles — ${queuedCount} ready to queue`
                  : analysis.readyToScan
                    ? 'Your profile is ready — scan the market to fill your match pipeline'
                    : 'Complete your profile to unlock market scanning and auto-apply'}
              </p>
              <button
                onClick={() => onModeChange('autopilot')}
                className="px-10 py-3.5 rounded-md bg-[#0066CC] text-white text-[15px] font-semibold hover:bg-[#0052A3] transition-colors duration-150"
              >
                Start Auto-Apply
              </button>
            </div>
          </div>
        </div>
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
                <div className="font-mono text-[11px] text-[#5B6470] px-1 mt-3">
                  {eligibleCount} jobs eligible at ≥{autoApplyConfig.minMatchScore}% match
                </div>
              </div>
            </div>

            {chrome.backButton}
          </div>
        );
      })()}

      {mode === 'studio' && studioView === 'gallery' && (() => {
        const chrome = subChrome('Resume Gallery › Template Library', () => onModeChange('status'));
        const currentTemplateId = RESUME_TEMPLATES.find((t) => JSON.stringify(clampDesignConfig(t.config)) === JSON.stringify(clampDesignConfig(profile.design ?? DEFAULT_RESUME_DESIGN)))?.id ?? null;
        return (
          <div className="h-full flex flex-col max-w-[1400px] mx-auto pb-4">
            {chrome.breadcrumb}
            <TemplateGallery
              profile={profile}
              selectedId={gallerySelection ?? currentTemplateId}
              onSelect={(id) => setGallerySelection(id)}
              onConfirm={() => {
                const tpl = RESUME_TEMPLATES.find((t) => t.id === gallerySelection);
                if (tpl) {
                  onProfileChange({ ...profile, design: clampDesignConfig(tpl.config) });
                  notify(`Applied ${tpl.name} — opening the studio editor`);
                }
                setStudioView('editor');
              }}
              confirmLabel="Open in Studio Editor →"
            />
            {chrome.backButton}
          </div>
        );
      })()}

      {mode === 'studio' && studioView === 'editor' && (
        <>
          <div className="flex items-center gap-2 max-w-[1400px] mx-auto mb-1">
            <button
              data-testid="studio-back-to-gallery"
              onClick={() => setStudioView('gallery')}
              className="px-3 py-1.5 rounded-md border border-[#0066CC] text-[#0066CC] bg-white text-xs font-medium hover:bg-[#EBF4FF]"
            >
              ← Template Gallery
            </button>
          </div>
          <ProfileStage
            profile={profile}
            analysis={analysis}
            accounts={accounts}
            onChangeProfile={onProfileChange}
            onApprove={approveAndScan}
            scanning={scanning}
            hasMarketResults={jobs.length > 0}
            onViewMarket={() => onModeChange('market')}
            notify={notify}
            profiles={profiles}
            activeProfileId={activeProfileId}
            tabOps={tabOps}
          />
          <div className="flex justify-center py-6">
            <button
              onClick={() => onModeChange('status')}
              className="min-w-[170px] px-6 py-2.5 rounded-md border border-[#0066CC] text-[#0066CC] bg-white text-sm font-medium hover:bg-[#EBF4FF] transition-colors duration-150"
            >
              Back
            </button>
          </div>
        </>
      )}

      {mode === 'workflows' && (
        <div className="max-w-[780px] mx-auto py-5">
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
            {chrome.backButton}
          </div>
        );
      })()}

      {mode === 'market' && (
        <div className="max-w-[1680px] mx-auto space-y-4 pb-8">
          <div className="text-xs text-[#5B6470] select-none">
            Market › {marketTab === 'discover' ? 'Discover Jobs' : marketTab === 'queue' ? 'Auto-Apply Queue' : 'Applied Tracker'}
          </div>
          {scanning && (
            <div className="surface-card p-4">
              <div className="flex items-center justify-between gap-4 mb-2">
                <div>
                  <div className="font-display text-sm font-semibold text-[#1F2937]">Scanning live market</div>
                  <div className="font-mono text-[11px] text-[#5B6470] mt-0.5">REMOTIVE · ARBEITNOW · JOBICY · LINKEDIN INDEX · DIRECT ATS</div>
                </div>
                <span className="font-mono text-xs text-[#0066CC] tabular-nums">{Math.round(scanProgress)}%</span>
              </div>
              <div className="h-1.5 rounded-full bg-[#F1F3F5] overflow-hidden">
                <div className="h-full bg-[#0066CC] transition-all duration-300" style={{ width: `${scanProgress}%` }} />
              </div>
            </div>
          )}

          {/* Custom Custom .hbs Market Engine — always accessible in Market, scan or no scan */}
          {!scanning && (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <button
                  data-testid="hbs-import-toggle"
                  onClick={() => setHbsOpen((v) => !v)}
                  className="whitespace-nowrap px-3.5 py-1.5 rounded-md border border-[#0066CC] text-[#0066CC] bg-white text-xs font-medium hover:bg-[#EBF4FF]"
                >
                  Custom .hbs Market Engine
                </button>
                <span className="text-[10px] font-mono text-[#5B6470]">paste a Google AI / Gemini / ChatGPT-generated job list — strict-validated before import</span>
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

          {/* Target & Market Setup � always visible pre-scan (globe targeting + dual-mode discovery) */}
                  {/* Step 4 target setup: 3D globe location workflow + dual-mode discovery */}
                  <GlobeLocationPicker
                    selectedLocations={profile.preferredLocations ?? []}
                    workModes={profile.workModes ?? (profile.workMode ? [profile.workMode] : [])}
                    onChange={(patch) => onProfileChange({ ...profile, ...patch })}
                  />

                  {/* dual-mode discovery switcher */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" data-testid="discovery-mode-switcher">
                    <button
                      data-testid="mode-company-targeted"
                      onClick={() => setDiscoveryMode('company')}
                      className={`text-left rounded-lg border p-4 transition-all ${discoveryMode === 'company' ? 'border-[#0066CC] bg-[#EBF4FF]/40 shadow-[0_0_0_1px_#0066CC]' : 'border-[#E2E6EA] bg-white hover:border-[#0066CC]/40'}`}
                    >
                      <div className="text-xs font-semibold text-[#1F2937]">Company-Targeted</div>
                      <div className="text-[11px] text-[#5B6470] mt-0.5 leading-relaxed">Pick employers from the Top-companies directory � career pages get crawled for matching roles</div>
                    </button>
                    <button
                      data-testid="mode-job-targeted"
                      onClick={() => setDiscoveryMode('job')}
                      className={`text-left rounded-lg border p-4 transition-all ${discoveryMode === 'job' ? 'border-[#0066CC] bg-[#EBF4FF]/40 shadow-[0_0_0_1px_#0066CC]' : 'border-[#E2E6EA] bg-white hover:border-[#0066CC]/40'}`}
                    >
                      <div className="text-xs font-semibold text-[#1F2937]">Job-Targeted Intelligent</div>
                      <div className="text-[11px] text-[#5B6470] mt-0.5 leading-relaxed">OrbitApply ranks all matching roles across any company inside your selected locations + work modes</div>
                    </button>
                  </div>

                  {discoveryMode === 'company' && (
                    <CompanyDirectoryTable
                      focusLocations={profile.preferredLocations ?? []}
                      notify={notify}
                      onQueued={() => notify?.('Company queue staged � scanners will crawl their career pages for matching roles')}
                    />
                  )}




          {!insights && !scanning && (
            <div className="surface-card max-w-xl mx-auto mt-16 p-8 text-center">
              <div className="font-display text-xl font-bold text-[#1F2937] mb-2">No market scan yet</div>
              <p className="text-sm text-[#5B6470] leading-relaxed mb-5">
                Scan live job sources with your current resume profile. Results stream into this workspace and stay available while you refine the studio.
              </p>
              <button
                onClick={() => void runScan()}
                disabled={!analysis.readyToScan}
                className="px-5 py-2.5 rounded-lg bg-[#0066CC] text-white text-sm font-semibold hover:bg-[#0052A3] disabled:opacity-40 disabled:cursor-not-allowed transition-colors duration-150"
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
                      className={`px-4 py-1.5 rounded-full text-xs font-medium transition-all ${
                        marketTab === t.key
                          ? 'bg-white text-[#1F2937] font-semibold shadow-[0_1px_3px_rgba(16,24,40,0.10)]'
                          : 'text-[#5B6470] hover:text-[#1F2937]'
                      }`}
                    >
                      {t.label}
                      {t.key === 'queue' && eligibleCount > 0 && (
                        <span className="ml-1.5 font-mono text-[11px] tabular-nums text-[#0066CC]">{eligibleCount}</span>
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
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#FFFBEB] text-[#D97706] text-xs font-semibold"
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
                        <span className="text-xs font-semibold text-[#1F2937]">Predicted Target Roles</span>
                        <span className="text-[10px] font-mono text-[#5B6470]">clustered from {jobs.length} scanned roles · verified overlap vs honest gaps</span>
                        <span className="flex-1" />
                        <button
                          data-testid="apply-in-auto-mode"
                          onClick={() => onModeChange('autopilot')}
                          className="px-5 py-2 rounded-md bg-[#0066CC] text-white text-xs font-semibold hover:bg-[#0052A3] transition-colors"
                        >
                          Apply in Auto-Mode →
                        </button>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                        {clusterJobsByRole(jobs, profile.skills).slice(0, 6).map((cluster) => (
                          <div key={cluster.title} className="rounded-md border border-[#E2E6EA] bg-white px-4 py-3.5" data-testid={`role-cluster-${cluster.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}>
                            <div className="flex items-baseline gap-2">
                              <span className="text-sm font-bold text-[#1F2937] flex-1 min-w-0 truncate">{cluster.title}</span>
                              <span className="text-[11px] font-mono text-[#0066CC] font-semibold shrink-0">{cluster.jobs.length} match{cluster.jobs.length === 1 ? '' : 'es'}</span>
                            </div>
                            <div className="text-[10px] font-mono text-[#5B6470] mt-0.5">avg match {cluster.avgMatchScore}%</div>
                            <div className="mt-2 flex flex-wrap gap-1">
                              {cluster.verifiedOverlap.slice(0, 5).map((s) => (
                                <span key={s} className="text-[9px] font-medium px-1.5 py-0.5 rounded-full bg-[#ECFDF5] text-[#047857]">{s} ✓</span>
                              ))}
                              {cluster.honestGaps.slice(0, 4).map((s) => (
                                <span key={s} className="text-[9px] font-medium px-1.5 py-0.5 rounded-full bg-[#FEF2F2] text-[#BE123C]">{s} gap</span>
                              ))}
                              {cluster.verifiedOverlap.length === 0 && cluster.honestGaps.length === 0 && (
                                <span className="text-[10px] text-[#5B6470]">skill tags enrich as jobs are scored</span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <ResultsStage
                    jobs={jobs}
                    insights={insights}
                    profile={profile}
                    onUpdateJob={updateJob}
                    onApplyNow={(job) => void applyNow(job)}
                    onRescan={() => void runScan()}
                    onEditResume={() => onModeChange('studio')}
                    onOpenAutoApply={() => setMarketTab('queue')}
                    onOpenInLinkedIn={onOpenInLinkedIn}
                    onTailorResume={tailorResumeForJob}
                    notify={notify}
                  />
                </div>
              )}

              {marketTab === 'queue' && (
                <div className="min-w-0">
                  {autoApplyPanel}
                  <div className="font-mono text-[11px] text-[#5B6470] px-1 mt-3">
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
                  className="min-w-[170px] px-6 py-2.5 rounded-md border border-[#0066CC] text-[#0066CC] bg-white text-sm font-medium hover:bg-[#EBF4FF] transition-colors duration-150"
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
