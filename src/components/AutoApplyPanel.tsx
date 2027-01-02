import { Play, Pause, Square, RefreshCcw, Cpu, MailCheck } from 'lucide-react';
import { useState } from 'react';
import { ProcessIcon } from './ProcessIcon';
import { useHostedMode } from './HostedAccountMenu';
import { OtpActionCard } from './OtpActionCard';
import { HumanInputBanner } from './HumanInputBanner';
import type {
  AccountItem,
  ApplicationRecord,
  AutoApplyConfig,
  DurableWorkflowRecord,
  JobListing,
  SystemResources,
  WorkerLaneState,
} from '../types';

export interface AutoApplyRunState {
  running: boolean;
  paused: boolean;
  activeJobId: string | null;
  activeStep: number;
  log: Array<{ time: string; message: string; tone: 'info' | 'success' | 'error' }>;
}

const TIER_COLORS: Record<string, string> = {
  Eco: 'text-[#10B981] border-emerald-400/40 bg-emerald-400/10',
  Balanced: 'text-[#0052CC] border-[#0052CC]/40 bg-[#0052CC]/10',
  Turbo: 'text-[#0052CC] border-[#0052CC]/40 bg-[#0052CC]/10',
  Hyper: 'text-[#0052CC] border-[#0052CC]/40 bg-[#EBF4FF]',
};

function friendlyLaneStep(step: string): string {
  const s = step.toLowerCase();
  if (s.includes('wasm_tailor') || s.includes('starting')) return 'Parsing Form';
  if (s.includes('stagehand_fill')) return 'Mapping Semantic Fields';
  if (s.includes('extract_otp') || s.includes('post /api')) return 'Uploading Curated PDF';
  if (s.includes('awaiting')) return step;
  if (s.includes('submitted') || s.includes('otp verified')) return step;
  if (s.includes('dry-run')) return 'Dry-run simulated';
  return step;
}

const LANE_STATUS_CLS: Record<WorkerLaneState['status'], string> = {
  idle: 'border-[#E2E8F0] text-[#475569]',
  running: 'border-[#0052CC]/40 text-[#0052CC]',
  awaiting_email_otp: 'border-amber-400/50 text-[#D97706]',
  submitted: 'border-emerald-400/40 text-[#10B981]',
  failed: 'border-red-400/40 text-[#BE123C]',
};


/** Mini horizontal stepper for a workflow row — where the application IS in
 *  its journey, not just its last status string. Same visual language as the
 *  onboarding wizard stepper. */
const WF_STAGES = ['queued', 'filling', 'review', 'done'] as const;
function wfStageIndex(status: string): number {
  if (status === 'completed' || status === 'submitted') return 3;
  if (status === 'awaiting_human_review' || status === 'awaiting_human_captcha' || status === 'awaiting_input') return 2;
  if (status === 'running' || status === 'filling' || status === 'in_progress') return 1;
  if (status === 'failed') return -1;
  return 0; // queued, deferred, everything else
}
function WfStepper({ status }: { status: string }) {
  const idx = wfStageIndex(status);
  if (status === 'failed') {
    return <span className="text-[10px] font-mono text-[#BE123C]" data-testid="wf-stepper-failed">failed — retry queued</span>;
  }
  return (
    <div className="flex items-center gap-0" role="list" aria-label={`Application progress: ${WF_STAGES[Math.max(0, idx)]}`} data-testid="wf-stepper">
      {WF_STAGES.map((label, i) => {
        const done = idx > i;
        const active = idx === i;
        return (
          <div key={label} className="flex items-center" role="listitem">
            {i > 0 && <div className={`h-px w-2.5 mx-0.5 ${idx >= i ? 'bg-[#10B981]' : 'bg-[#D7DCE2]'}`} />}
            <div className="flex flex-col items-center" title={label}>
              <span
                aria-hidden="true"
                className={`rounded-full transition-all ${
                  done ? 'w-1.5 h-1.5 bg-[#10B981]' : active ? 'w-2 h-2 bg-[#0052CC] ring-2 ring-[#0052CC]/20' : 'w-1.5 h-1.5 bg-[#D7DCE2]'
                }`}
              />
              <span className={`text-[8px] leading-tight mt-0.5 ${active ? 'text-[#0F172A] font-semibold' : done ? 'text-[#10B981]' : 'text-[#94A3B8]'}`}>
                {label}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function AutoApplyPanel({
  config,
  accounts,
  eligibleJobs,
  runState,
  submitted,
  lanes,
  awaitingWorkflows,
  allWorkflows,
  systemResources,
  onConfigChange,
  onStart,
  onPause,
  onResume,
  onStop,
  onRefreshResources,
  onOtpAction,
}: {
  config: AutoApplyConfig;
  accounts: AccountItem[];
  eligibleJobs: JobListing[];
  runState: AutoApplyRunState;
  submitted: ApplicationRecord[];
  lanes: WorkerLaneState[];
  awaitingWorkflows: DurableWorkflowRecord[];
  allWorkflows?: DurableWorkflowRecord[];
  systemResources: SystemResources | null;
  onConfigChange: (c: AutoApplyConfig) => void;
  onStart: () => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onRefreshResources: () => void;
  onOtpAction: (
    workflowId: string,
    action: { type: 'SUBMIT_CODE'; code: string } | { type: 'RESEND_OTP' } | { type: 'RESTART_STEP' }
  ) => Promise<{ ok: boolean; rejected?: boolean; reason?: string; error?: string }>;
}) {
  const hosted = useHostedMode();
  const [runFilter, setRunFilter] = useState<'active' | 'queued' | 'completed' | 'archived'>('active');
  const [showSandbox, setShowSandbox] = useState(false);
  const [clearing, setClearing] = useState(false);

  const isSandboxWf = (wf: DurableWorkflowRecord) => {
    const url = String((wf as { jobUrl?: string }).jobUrl ?? '');
    const invalidTarget = /\b(linkedin\.com\/jobs\/search|x\.com|twitter\.com)\b/.test(url);
    return url.startsWith('/api/test-ats') || /\bexample\.(com|org|net)\b/.test(url) || invalidTarget || /sandbox/i.test(wf.jobTitle + wf.company);
  };
  const workflowPool = (allWorkflows && allWorkflows.length > 0 ? allWorkflows : awaitingWorkflows);
  const liveWorkflows = workflowPool.filter((wf) => showSandbox || !isSandboxWf(wf));
  const activeWfs = liveWorkflows.filter((wf) => !(wf as { archived?: boolean }).archived && wf.status !== 'completed' && wf.status !== 'failed');
  const completedWfs = liveWorkflows.filter((wf) => !(wf as { archived?: boolean }).archived && (wf.status === 'completed' || wf.status === 'failed'));
  const archivedWfs = liveWorkflows.filter((wf) => Boolean((wf as { archived?: boolean }).archived));
  const queuedWfs = liveWorkflows.filter((wf) => !(wf as { archived?: boolean }).archived && ((wf.status as string) === 'queued' || (wf.status as string) === 'deferred' || (wf as { scheduler?: string }).scheduler === 'deferred_daily_cap'));
  const visibleWfs = runFilter === 'active' ? activeWfs : runFilter === 'queued' ? queuedWfs : runFilter === 'completed' ? completedWfs : archivedWfs;
  const sandboxCount = workflowPool.filter((wf) => isSandboxWf(wf) && !(wf as { archived?: boolean }).archived).length;

  const resolveWfExternal = async (workflowId: string, outcome: 'submitted' | 'abandoned') => {
    // same attestation endpoint the banner uses — honest close-outs recorded
    // server-side; the banner's own poll picks the state change up within
    // seconds and both surfaces agree.
    try {
      await fetch(`/api/workflows/${workflowId}/resolve-external`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ outcome }),
      });
    } catch { /* the row simply stays — no false success */ }
  };

  const clearFinished = async () => {
    setClearing(true);
    try {
      const res = await fetch('/api/workflows/clear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope: 'finished' }),
      });
      const data = await res.json().catch(() => ({}));
      window.dispatchEvent(new CustomEvent('orbit:workflows-cleared', { detail: data }));
    } finally {
      setClearing(false);
    }
  };

  const queue = eligibleJobs
    .filter((j) => j.matchScore >= config.minMatchScore && (!config.remoteOnly || j.remote))
    .slice(0, config.maxApplications);
  // #374: below-threshold queued jobs are real but were invisible — the user
  // added them and the queue read '0 queued'. they surface now as what they
  // are: held, not queued for firing.
  // held = jobs the user EXPLICITLY queued (status) that fall below the
  // auto-fire threshold — not the whole inventory; counting every scanned
  // row would be its own lie.
  const heldBelowThreshold = eligibleJobs
    .filter((j) => j.status === 'queued' && (j.matchScore < config.minMatchScore || (config.remoteOnly && !j.remote)));

  const rec = systemResources?.recommendation;
  // consumption-side enforcement: the server clamps the STORED config at 2
  // lanes in hosted mode, but the launch path reads the in-memory client
  // config — so the lane ceiling must live here too, or a hosted tenant whose
  // capacity probe over-reports still OOMs its container with chromium lanes
  const HOSTED_LANE_CEILING = 2;
  const maxSafe = hosted ? Math.min(rec?.maxSafe ?? HOSTED_LANE_CEILING, HOSTED_LANE_CEILING) : (rec?.maxSafe ?? 8);
  // persisted config can exceed the hardware-safe lane count (e.g. saved on a
  // stronger machine) — always clamp the displayed/enforced lanes to maxSafe
  const effectiveLanes = Math.max(1, Math.min(config.parallelJobs, maxSafe));
  const ramPct = systemResources ? Math.round((systemResources.ram.usedGb / systemResources.ram.totalGb) * 100) : 0;

  const renderFilterBar = () => workflowPool.length === 0 ? null : (
    <div className="surface-card px-4 py-3 flex items-center gap-2 flex-wrap" data-testid="run-filter-bar">
      {([
        { id: 'active' as const, label: `Active & Paused (${activeWfs.length})` },
        { id: 'queued' as const, label: `Queued (${queuedWfs.length})` },
        { id: 'completed' as const, label: `Completed (${completedWfs.length})` },
        { id: 'archived' as const, label: `Archived (${archivedWfs.length})` },
      ]).map((pill) => (
        <button
          key={pill.id}
          data-testid={`run-filter-${pill.id}`}
          onClick={() => setRunFilter(pill.id)}
          className={`px-3 py-1.5 rounded-full text-[11px] font-medium transition-colors ${runFilter === pill.id ? 'bg-[#0052CC] text-white' : 'bg-white border border-[#E2E8F0] text-[#475569] hover:border-[#0052CC]/50'}`}
        >
          {pill.label}
        </button>
      ))}
      <span className="w-px h-4 bg-[#E2E8F0]" />
      <button
        data-testid="run-filter-sandbox-toggle"
        onClick={() => setShowSandbox((v) => !v)}
        className={`px-3 py-1.5 rounded-full text-[11px] font-medium transition-colors ${showSandbox ? 'bg-[#F59E0B] text-white' : 'bg-white border border-[#E2E8F0] text-[#475569] hover:border-[#F59E0B]/50'}`}
        title="Sandbox / E2E test runs are hidden by default so the live panel stays clean"
      >
        {showSandbox ? 'Sandbox visible' : `Sandbox hidden (${sandboxCount})`}
      </button>
      <span className="flex-1" />
      <button
        data-testid="clear-finished-runs"
        onClick={() => void clearFinished()}
        disabled={clearing}
        className="px-3 py-1.5 rounded-md border border-[#E2E8F0] text-[11px] font-medium text-[#475569] hover:text-[#BE123C] hover:border-[#BE123C]/40 transition-colors disabled:opacity-40"
      >
        {clearing ? 'Archiving...' : 'Clear Finished / Test Runs'}
      </button>
    </div>
  );

  const stopAndClearQueue = async () => {
    onStop();
    try {
      const res = await fetch('/api/workflows/clear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope: 'queued' }),
      });
      const data = await res.json().catch(() => ({}));
      window.dispatchEvent(new CustomEvent('orbit:workflows-cleared', { detail: data }));
    } catch { /* stop already happened locally — archival is best-effort */ }
  };

  const workersActive = runState.running || runState.paused || queuedWfs.length > 0 || activeWfs.length > 0;

  return (
    <div className="space-y-4">
      <HumanInputBanner />
      {workersActive && (
        <div
          data-testid="apply-control-bar"
          className="sticky top-0 z-20 surface-card px-4 py-2.5 flex items-center gap-2 border-l-2 border-l-[#0052CC]"
        >
          <span className="text-xs font-medium text-[#0F172A]">
            {runState.running ? (runState.paused ? 'Paused' : 'Applying…') : `${activeWfs.length + queuedWfs.length} runs in progress`}
          </span>
          <span className="flex-1" />
          {runState.running && (
            <button
              data-testid="pause-all-btn"
              onClick={() => (runState.paused ? onResume() : onPause())}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#E2E8F0] bg-white text-xs font-medium text-[#334155] hover:bg-[#F8FAFC] transition-colors"
            >
              {runState.paused ? <Play size={12} className="text-emerald-600" /> : <Pause size={12} className="text-[#D97706]" />}
              {runState.paused ? 'Resume All' : 'Pause All'}
            </button>
          )}
          <button
            data-testid="stop-clear-queue-btn"
            onClick={() => void stopAndClearQueue()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#BE123C]/30 bg-white text-xs font-medium text-[#BE123C] hover:bg-[#FEF2F2] transition-colors"
          >
            <Square size={11} /> Stop &amp; Clear Queue
          </button>
        </div>
      )}
      {/* Hardware & parallelism recommender */}
      <div className="surface-card p-5">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Cpu size={15} className="text-[#0052CC]" />
            <h3 className="font-display text-sm font-semibold text-[#0F172A]">Submission Pace</h3>
          </div>
          <div className="flex items-center gap-2">
            {rec && (
              <span className={`px-2 py-0.5 rounded-full border font-mono text-[11px] tracking-widest ${TIER_COLORS[rec.tier]}`}>
                {rec.tier.toUpperCase()}
              </span>
            )}
            <button onClick={onRefreshResources} className="p-1.5 rounded-lg text-[#475569] hover:text-[#0052CC] hover:bg-[#F1F3F5]" title="Refresh system telemetry">
              <RefreshCcw size={13} />
            </button>
          </div>
        </div>

        {hosted && (
          <p className="text-[11px] text-[#64748B] leading-relaxed mb-3">
            Your workspace runs on resume-scan cloud — parallelism is managed within your tenant's share of the hosted hardware, so machine telemetry and desktop capacity math don't apply here.
          </p>
        )}
        {systemResources ? (
          <>
            {!hosted && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3">
              <div className="rounded-md bg-[#F1F3F5] p-3">
                <div className="font-mono text-[11px] tracking-widest text-[#475569] mb-1">CPU</div>
                <div className="text-xs text-[#0F172A] font-medium truncate">{systemResources.cpu.model}</div>
                <div className="font-mono text-[11px] text-[#0052CC] mt-0.5 tabular-nums">{systemResources.cpu.cores > 0 ? `${systemResources.cpu.cores} cores` : 'cores undetectable'} · {systemResources.arch}</div>
                {systemResources.accelerators?.npuDetected && (
                  <div className="flex items-center gap-1.5 mt-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                    <span className="font-mono text-[11px] text-[#10B981] truncate" title={systemResources.accelerators.npuName}>
                      NPU · {systemResources.accelerators.npuName}
                    </span>
                  </div>
                )}
                {systemResources.accelerators?.gpuName && (
                  <div className="font-mono text-[11px] text-[#0052CC] mt-1 truncate" title={systemResources.accelerators.gpuName}>
                    GPU · {systemResources.accelerators.gpuName}
                  </div>
                )}
              </div>
              <div className="rounded-md bg-[#F1F3F5] p-3">
                <div className="flex justify-between mb-1">
                  <span className="font-mono text-[11px] tracking-widest text-[#475569]">RAM</span>
                  <span className="font-mono text-[11px] text-[#475569]">
                    {systemResources.ram.freeGb.toFixed(1)} free / {systemResources.ram.totalGb.toFixed(1)} GB
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[#F1F3F5] overflow-hidden mt-1.5">
                  <div
                    className={`h-full rounded-full transition-all ${ramPct > 85 ? 'bg-red-400' : ramPct > 65 ? 'bg-[#D97706]' : 'bg-emerald-400'}`}
                    style={{ width: `${ramPct}%` }}
                  />
                </div>
                <div className="font-mono text-[11px] text-[#475569] mt-1">{ramPct}% in use</div>
              </div>
            </div>
            )}

            {!hosted && <p className="font-mono text-[11px] leading-relaxed text-[#475569] mb-4">{rec?.rationale}</p>}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-end">
              <div>
                <div className="flex justify-between mb-1.5">
                  <label className="font-mono text-[11px] tracking-widest text-[#475569]">Applications at once</label>
                  <span className="font-mono text-[11px] text-[#0052CC] tabular-nums">{effectiveLanes} / max safe {maxSafe}</span>
                </div>
                <div className="flex rounded-full bg-[#F1F3F5] p-1 w-fit">
                  {(() => {
                    // presets capped by what the hardware safely supports — a 3-lane
                    // machine offers Gentle/Balanced/Fast·3, never a dead or
                    // dishonest choice.
                    const lanes = [...new Set([1, 2, Math.min(4, maxSafe)].filter((n) => n <= maxSafe))];
                    const labels = ['Gentle', 'Balanced', 'Fast'];
                    return lanes.map((n, i) => (
                      <button
                        key={n}
                        onClick={() => onConfigChange({ ...config, parallelJobs: n })}
                        disabled={runState.running}
                        className={`px-4 py-1.5 rounded-full font-mono text-xs tabular-nums transition-all disabled:opacity-40 ${
                          effectiveLanes === n ? 'bg-white text-[#0052CC] font-bold shadow-[0_1px_3px_rgba(16,24,40,0.10)]' : 'text-[#475569] hover:text-[#0F172A]'
                        }`}
                      >{labels[i] ?? 'Fast'} · {n}</button>
                    ));
                  })()}
                  {!hosted && (
                  <button
                    onClick={() => onConfigChange({ ...config, parallelJobs: rec?.recommended ?? 4 })}
                    disabled={runState.running}
                    className={`px-4 py-1.5 rounded-full text-xs font-medium transition-all disabled:opacity-40 ${
                      config.parallelJobs === (rec?.recommended ?? 4) && ![1, 2, 4].includes(config.parallelJobs)
                        ? 'bg-white text-[#0052CC] font-bold shadow-[0_1px_3px_rgba(16,24,40,0.10)]'
                        : 'text-[#475569] hover:text-[#0F172A]'
                    }`}
                    title={`Hardware recommendation: ${rec?.recommended ?? '?'} workers`}
                  >
                    Auto{rec ? ` ·${rec.recommended}` : ''}
                  </button>
                  )}
                </div>
              </div>
              <div className="flex gap-2">
                {!hosted && (
                <button
                  onClick={() => onConfigChange({ ...config, parallelJobs: rec?.recommended ?? 4 })}
                  disabled={runState.running}
                  className="flex-1 px-3 py-2 rounded-lg border border-[#0052CC]/40 bg-[#EBF4FF] text-[#0052CC] text-xs font-medium hover:bg-[#D8EBFF] transition-colors disabled:opacity-40"
                >
                  Apply Recommended ({rec?.recommended ?? '?'} workers)
                </button>
                )}
                <button
                  onClick={() => onConfigChange({ ...config, emailOtpGuard: !config.emailOtpGuard })}
                  disabled={runState.running}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors disabled:opacity-40 ${
                    config.emailOtpGuard
                      ? 'border-amber-400/40 bg-[#D97706]/10 text-[#D97706]'
                      : 'border-[#E2E8F0] text-[#475569] hover:bg-[#F1F3F5]'
                  }`}
                  title="Pause workflows at email verification gates — progress is saved durably and resumes automatically"
                >
                  <MailCheck size={12} />
                  Email OTP Guard {config.emailOtpGuard ? 'ON' : 'OFF'}
                </button>
              </div>
            </div>
          </>
        ) : (
          <div className="text-xs text-[#475569] py-3 flex items-center gap-2">
            <span>System telemetry unavailable — is the API server running?</span>
            <button onClick={onRefreshResources} className="text-[#0052CC] hover:text-[#0052CC]">retry</button>
          </div>
        )}
      </div>

      {/* Interactive OTP action cards — submit / resend / restart state machine */}
      {/* Run filter bar rendered below the launch controls */}
      {renderFilterBar && renderFilterBar()}

      {visibleWfs.length > 0 && (
        <div className="space-y-3">
          {visibleWfs.map((wf) => (
            wf.status === 'awaiting_email_otp' ? (
              <OtpActionCard
                key={wf.workflowId}
                workflowId={wf.workflowId}
                jobTitle={wf.jobTitle}
                company={wf.company}
                otpState={wf.otpState ?? null}
                fallbackEmail={wf.otpChallenge?.targetEmail}
                onAction={onOtpAction}
              />
            ) : (
              <div key={wf.workflowId} className="rounded-lg border border-[#E2E8F0] bg-white px-4 py-3 flex items-center gap-3" data-testid={`wf-row-${wf.workflowId}`}>
                <span className={`w-2 h-2 rounded-full shrink-0 ${wf.status === 'completed' ? 'bg-[#10B981]' : wf.status === 'failed' ? 'bg-[#EF4444]' : wf.status === 'running' ? 'bg-[#0052CC] animate-pulse' : 'bg-[#F59E0B]'}`} />
                <span className="text-xs font-semibold text-[#0F172A]">{wf.company}</span>
                <span className="text-[11px] text-[#475569] truncate flex-1">{wf.jobTitle}</span>
                <WfStepper status={wf.status as string} />
                {((wf.status as string) === 'awaiting_human_review' || (wf.status as string) === 'awaiting_human_captcha') && (
                  // close-out affordances on the row itself (#371) — the banner
                  // above carried them but the row read as a dead-end; a paused
                  // workflow the user finished in the browser was uncompletable
                  // from the queue they were looking at.
                  <span className="flex items-center gap-1 shrink-0">
                    {(wf as { jobUrl?: string }).jobUrl && /^https?:\/\//.test((wf as { jobUrl?: string }).jobUrl ?? '') && (
                      <a
                        href={(wf as { jobUrl?: string }).jobUrl}
                        target="_blank"
                        rel="noreferrer"
                        data-testid={`wf-open-${wf.workflowId}`}
                        className="px-2 py-1 rounded bg-[#1D4ED8] text-[10px] font-semibold text-white hover:bg-[#1E40AF]"
                      >Open →</a>
                    )}
                    <button
                      type="button"
                      data-testid={`wf-submitted-${wf.workflowId}`}
                      onClick={() => void resolveWfExternal(wf.workflowId, 'submitted')}
                      className="px-2 py-1 rounded bg-[#047857] text-[10px] font-semibold text-white hover:bg-[#065F46]"
                    >Submitted ✓</button>
                    <button
                      type="button"
                      data-testid={`wf-abandoned-${wf.workflowId}`}
                      onClick={() => void resolveWfExternal(wf.workflowId, 'abandoned')}
                      className="px-2 py-1 rounded border border-[#E2E8F0] text-[10px] font-medium text-[#64748B] hover:bg-[#F1F3F5]"
                    >Abandoned</button>
                  </span>
                )}
              </div>
            )
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Controls */}
        <div className="surface-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-[#0F172A]">Autopilot Console</h3>
            <span className="font-mono text-[11px] tracking-widest text-[#0052CC]">{queue.length} JOBS QUEUED · MATCH ≥ {config.minMatchScore}%{heldBelowThreshold.length > 0 ? ` · ${heldBelowThreshold.length} HELD BELOW THRESHOLD` : ''}</span>
          </div>

          <div className="space-y-3">
            <div>
              <div className="flex justify-between mb-1">
                <label className="font-mono text-[11px] tracking-widest text-[#475569]">MIN MATCH SCORE</label>
                <span className="font-mono text-[11px] text-[#0052CC]">{config.minMatchScore}%</span>
              </div>
              <input type="range" min={40} max={95} step={1} value={config.minMatchScore} onChange={(e) => onConfigChange({ ...config, minMatchScore: Number(e.target.value) })} className="w-full orbit-slider" disabled={runState.running} />
            </div>
            <div>
              <div className="flex justify-between mb-1">
                <label className="font-mono text-[11px] tracking-widest text-[#475569]">MAX BATCH</label>
                <span className="font-mono text-[11px] text-[#0052CC]">{config.maxApplications} jobs</span>
              </div>
              <input type="range" min={1} max={25} value={config.maxApplications} onChange={(e) => onConfigChange({ ...config, maxApplications: Number(e.target.value) })} className="w-full orbit-slider" disabled={runState.running} />
            </div>
            <div className="flex flex-col sm:grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-mono text-[11px] tracking-widest text-[#475569] mb-1">TARGET ACCOUNT</label>
                <select
                  value={config.accountId}
                  onChange={(e) => onConfigChange({ ...config, accountId: e.target.value })}
                  className="w-full bg-[#F1F3F5] rounded-lg px-2 py-2 text-xs text-[#0F172A] outline-none"
                  disabled={runState.running}
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>{a.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-mono text-[11px] tracking-widest text-[#475569] mb-1">EXECUTION MODE</label>
                <select
                  value={config.executionMode}
                  onChange={(e) => onConfigChange({ ...config, executionMode: e.target.value as AutoApplyConfig['executionMode'] })}
                  className="w-full bg-[#F1F3F5] rounded-lg px-2 py-2 text-xs text-[#0F172A] outline-none"
                  disabled={runState.running}
                >
                  <option value="smart-auto">Smart Auto</option>
                  <option value="stagehand-live">Guided Browser Fill</option>
                  <option value="desktop-assisted">Desktop Assisted</option>
                  <option value="dry-run">Dry Run</option>
                </select>
              </div>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs text-[#475569]">Auto-tailor cover note per job</span>
              <button
                onClick={() => onConfigChange({ ...config, autoTailorNote: !config.autoTailorNote })}
                className={`w-10 h-5 rounded-full transition-colors relative ${config.autoTailorNote ? 'bg-emerald-500/80' : 'bg-[#E2E8F0]'}`}
                disabled={runState.running}
              >
                <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${config.autoTailorNote ? 'left-5' : 'left-0.5'}`} />
              </button>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs text-[#475569]">Remote-only queue</span>
              <button
                onClick={() => onConfigChange({ ...config, remoteOnly: !config.remoteOnly })}
                className={`w-10 h-5 rounded-full transition-colors relative ${config.remoteOnly ? 'bg-emerald-500/80' : 'bg-[#E2E8F0]'}`}
                disabled={runState.running}
              >
                <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${config.remoteOnly ? 'left-5' : 'left-0.5'}`} />
              </button>
            </div>
          </div>

          <div className="flex gap-2 pt-1">
            {!runState.running && (
              <button
                onClick={onStart}
                disabled={queue.length === 0}
                className="flex-1 flex items-center justify-center gap-2 py-3 rounded-full text-white font-semibold text-sm hover:brightness-105 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                style={{ background: 'linear-gradient(135deg,#0052CC,#0747A6)', boxShadow: '0 6px 18px -4px rgba(236,0,140,0.30)' }}
              >
                <Play size={14} /> Start Auto-Apply · {effectiveLanes} {effectiveLanes === 1 ? 'lane' : 'lanes'}
              </button>
            )}
            {runState.running && !runState.paused && (
              <button onClick={onPause} className="flex-1 flex items-center justify-center gap-2 py-3 rounded-md bg-[#D97706]/90 text-white font-bold text-sm hover:bg-[#D97706] transition-colors">
                <Pause size={14} /> Pause
              </button>
            )}
            {runState.running && runState.paused && (
              <button onClick={onResume} className="flex-1 flex items-center justify-center gap-2 py-3 rounded-md bg-[#0F172A] text-white font-bold text-sm hover:bg-[#0F172A] transition-colors">
                <Play size={14} /> Resume
              </button>
            )}
            {runState.running && (
              <button onClick={onStop} className="px-5 py-3 rounded-md border border-red-400/40 text-[#BE123C] font-semibold text-sm hover:bg-red-400/10 transition-colors">
                <Square size={14} />
              </button>
            )}
          </div>

          {/* Queue preview */}
          <div>
            <div className="font-mono text-[11px] tracking-widest text-[#475569] mb-2">QUEUE PREVIEW</div>
            <div className="space-y-1 max-h-36 overflow-y-auto">
              {queue.length === 0 && <div className="text-xs text-[#475569] py-2">No jobs meet the current threshold.{heldBelowThreshold.length > 0 ? ` ${heldBelowThreshold.length} queued job${heldBelowThreshold.length === 1 ? ' is' : 's are'} held below it — deep-check + tailor to raise fit, or lower the threshold.` : ''}</div>}
              {queue.map((j, i) => (
                <div key={j.id} className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs bg-[#F8FAFC]">
                  <span className="font-mono text-[11px] text-[#475569] w-5">{String(i + 1).padStart(2, '0')}</span>
                  <span className="flex-1 truncate text-[#0F172A]">{j.title} — {j.company}</span>
                  <span className="font-mono text-[11px] text-[#10B981]">{Math.round(j.matchScore)}%</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Parallel lanes + telemetry */}
        <div className="space-y-4">
          <div className="surface-card p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-display text-sm font-semibold text-[#0F172A]">Parallel Worker Lanes</h3>
              <span className="font-mono text-[11px] text-[#475569]">{lanes.filter((l) => l.status === 'running').length} active / {lanes.length} lanes</span>
            </div>
            <div className="flex flex-col sm:grid sm:grid-cols-2 gap-2">
              {lanes.length === 0 && (
                <div className="col-span-2 text-xs text-[#475569] py-4 text-center">
                  Lanes initialize when the engine starts — {effectiveLanes} workers will run concurrently
                </div>
              )}
              {lanes.map((lane) => (
                <div key={lane.laneId} className={`rounded-md border bg-[#F8FAFC] p-3 transition-all ${LANE_STATUS_CLS[lane.status].split(' ')[0]}`}>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="font-mono text-[11px] tracking-widest text-[#475569]">WORKER #{lane.laneId + 1}</span>
                    <span className={`px-1.5 py-0.5 rounded font-mono text-[11px] tracking-wider border ${LANE_STATUS_CLS[lane.status]}`}>
                      {lane.status === 'awaiting_email_otp' ? 'AWAITING OTP' : lane.status.toUpperCase()}
                    </span>
                  </div>
                  {lane.jobId ? (
                    <>
                      <div className="text-xs text-[#0F172A] font-medium truncate">{lane.jobTitle}</div>
                      <div className="text-[11px] text-[#475569] truncate">{lane.company} · {Math.round(lane.matchScore)}% match</div>
                      <div className="flex items-center gap-1.5 mt-2">
                        <ProcessIcon
                          state={
                            lane.status === 'running'
                              ? 'active'
                              : lane.status === 'submitted'
                                ? 'success'
                                : lane.status === 'awaiting_email_otp'
                                  ? 'warning'
                                  : lane.status === 'failed'
                                    ? 'error'
                                    : 'idle'
                          }
                          size={11}
                        />
                        <span className="font-mono text-[11px] text-[#475569] truncate">{friendlyLaneStep(lane.step)}</span>
                      </div>
                    </>
                  ) : (
                    <div className="text-[11px] text-[#475569] py-1">idle</div>
                  )}
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between border-t border-[#E2E8F0] mt-3 pt-3">
              <span className="font-mono text-[11px] tracking-widest text-[#475569]">SESSION SUBMITTED</span>
              <span className="font-display text-lg font-bold text-[#10B981]">{submitted.length}</span>
            </div>
          </div>

          <div className="surface-card p-5">
            <h3 className="font-display text-sm font-semibold text-[#0F172A] mb-3">Live Telemetry</h3>
            <div className="space-y-1 max-h-56 overflow-y-auto font-mono text-[11px]">
              {runState.log.length === 0 && <div className="text-[#475569] text-xs py-2">No telemetry yet.</div>}
              {[...runState.log].reverse().map((entry, i) => (
                <div key={i} className="flex gap-2">
                  <span className="text-[#475569] shrink-0">{entry.time}</span>
                  <span className={entry.tone === 'success' ? 'text-[#10B981]' : entry.tone === 'error' ? 'text-[#BE123C]' : 'text-[#475569]'}>
                    {entry.message}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

