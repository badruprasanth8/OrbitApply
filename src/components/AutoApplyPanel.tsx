import { Play, Pause, Square, RefreshCcw, Cpu, MailCheck } from 'lucide-react';
import { useState } from 'react';
import { ProcessIcon } from './ProcessIcon';
import { OtpActionCard } from './OtpActionCard';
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
  Balanced: 'text-[#0066CC] border-[#0066CC]/40 bg-[#0066CC]/10',
  Turbo: 'text-[#0066CC] border-[#0066CC]/40 bg-[#0066CC]/10',
  Hyper: 'text-[#0066CC] border-[#0066CC]/40 bg-[#EBF4FF]',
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
  idle: 'border-[#E2E6EA] text-[#5B6470]',
  running: 'border-[#0066CC]/40 text-[#0066CC]',
  awaiting_email_otp: 'border-amber-400/50 text-[#D97706]',
  submitted: 'border-emerald-400/40 text-[#10B981]',
  failed: 'border-red-400/40 text-[#BE123C]',
};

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

  const rec = systemResources?.recommendation;
  const maxSafe = rec?.maxSafe ?? 8;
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
          className={`px-3 py-1.5 rounded-full text-[11px] font-medium transition-colors ${runFilter === pill.id ? 'bg-[#0066CC] text-white' : 'bg-white border border-[#E2E6EA] text-[#5B6470] hover:border-[#0066CC]/50'}`}
        >
          {pill.label}
        </button>
      ))}
      <span className="w-px h-4 bg-[#E2E6EA]" />
      <button
        data-testid="run-filter-sandbox-toggle"
        onClick={() => setShowSandbox((v) => !v)}
        className={`px-3 py-1.5 rounded-full text-[11px] font-medium transition-colors ${showSandbox ? 'bg-[#F59E0B] text-white' : 'bg-white border border-[#E2E6EA] text-[#5B6470] hover:border-[#F59E0B]/50'}`}
        title="Sandbox / E2E test runs are hidden by default so the live panel stays clean"
      >
        {showSandbox ? 'Sandbox visible' : `Sandbox hidden (${sandboxCount})`}
      </button>
      <span className="flex-1" />
      <button
        data-testid="clear-finished-runs"
        onClick={() => void clearFinished()}
        disabled={clearing}
        className="px-3 py-1.5 rounded-md border border-[#E2E6EA] text-[11px] font-medium text-[#5B6470] hover:text-[#BE123C] hover:border-[#BE123C]/40 transition-colors disabled:opacity-40"
      >
        {clearing ? 'Archiving...' : 'Clear Finished / Test Runs'}
      </button>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Hardware & parallelism recommender */}
      <div className="surface-card p-5">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Cpu size={15} className="text-[#0066CC]" />
            <h3 className="font-display text-sm font-semibold text-[#1F2937]">Hardware & Parallelism Recommender</h3>
          </div>
          <div className="flex items-center gap-2">
            {rec && (
              <span className={`px-2 py-0.5 rounded-full border font-mono text-[11px] tracking-widest ${TIER_COLORS[rec.tier]}`}>
                {rec.tier.toUpperCase()}
              </span>
            )}
            <button onClick={onRefreshResources} className="p-1.5 rounded-lg text-[#5B6470] hover:text-[#0066CC] hover:bg-[#F1F3F5]" title="Refresh system telemetry">
              <RefreshCcw size={13} />
            </button>
          </div>
        </div>

        {systemResources ? (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3">
              <div className="rounded-md bg-[#F1F3F5] p-3">
                <div className="font-mono text-[11px] tracking-widest text-[#5B6470] mb-1">CPU</div>
                <div className="text-xs text-[#1F2937] font-medium truncate">{systemResources.cpu.model}</div>
                <div className="font-mono text-[11px] text-[#0066CC] mt-0.5 tabular-nums">{systemResources.cpu.cores} cores · {systemResources.arch}</div>
                {systemResources.accelerators?.npuDetected && (
                  <div className="flex items-center gap-1.5 mt-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                    <span className="font-mono text-[11px] text-[#10B981] truncate" title={systemResources.accelerators.npuName}>
                      NPU · {systemResources.accelerators.npuName}
                    </span>
                  </div>
                )}
                {systemResources.accelerators?.gpuName && (
                  <div className="font-mono text-[11px] text-[#0066CC] mt-1 truncate" title={systemResources.accelerators.gpuName}>
                    GPU · {systemResources.accelerators.gpuName}
                  </div>
                )}
              </div>
              <div className="rounded-md bg-[#F1F3F5] p-3">
                <div className="flex justify-between mb-1">
                  <span className="font-mono text-[11px] tracking-widest text-[#5B6470]">RAM</span>
                  <span className="font-mono text-[11px] text-[#5B6470]">
                    {systemResources.ram.freeGb.toFixed(1)} free / {systemResources.ram.totalGb.toFixed(1)} GB
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[#F1F3F5] overflow-hidden mt-1.5">
                  <div
                    className={`h-full rounded-full transition-all ${ramPct > 85 ? 'bg-red-400' : ramPct > 65 ? 'bg-[#D97706]' : 'bg-emerald-400'}`}
                    style={{ width: `${ramPct}%` }}
                  />
                </div>
                <div className="font-mono text-[11px] text-[#5B6470] mt-1">{ramPct}% in use</div>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5 mb-3">
              <span className="px-2 py-0.5 rounded border border-orange-400/30 bg-orange-400/10 text-[#C2410C] font-mono text-[11px] tracking-wider">
                RUST RSBUILD · {systemResources.buildpack.bundler}
              </span>
              <span className="px-2 py-0.5 rounded border border-orange-400/30 bg-orange-400/10 text-[#C2410C] font-mono text-[11px] tracking-wider">
                SWC · LIGHTNINGCSS
              </span>
              <span className={`px-2 py-0.5 rounded border font-mono text-[11px] tracking-wider ${
                systemResources.dbos.mode === 'dbos-postgres'
                  ? 'border-emerald-400/30 bg-emerald-400/10 text-[#10B981]'
                  : 'border-[#0066CC]/30 bg-[#0066CC]/10 text-[#0066CC]'
              }`}>
                DBOS {systemResources.sdks.dbos} · {systemResources.dbos.mode === 'dbos-postgres' ? 'POSTGRES DURABLE' : 'LOCAL CHECKPOINT'}
              </span>
              <span className={`px-2 py-0.5 rounded border font-mono text-[11px] tracking-wider ${
                systemResources.stagehand.liveBrowserReady
                  ? 'border-emerald-400/30 bg-emerald-400/10 text-[#10B981]'
                  : 'border-[#E2E6EA] bg-[#F8F6F2] text-[#5B6470]'
              }`}>
                STAGEHAND {systemResources.sdks.stagehand} · {systemResources.stagehand.liveBrowserReady ? `LIVE ${systemResources.stagehand.envMode}` : 'DETERMINISTIC'}
              </span>
            </div>

            <p className="font-mono text-[11px] leading-relaxed text-[#5B6470] mb-4">{rec?.rationale}</p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-end">
              <div>
                <div className="flex justify-between mb-1.5">
                  <label className="font-mono text-[11px] tracking-widest text-[#5B6470]">PARALLEL WORKERS</label>
                  <span className="font-mono text-[11px] text-[#0066CC] tabular-nums">{config.parallelJobs} / max safe {maxSafe}</span>
                </div>
                <div className="flex rounded-full bg-[#F1F3F5] p-1 w-fit">
                  {[1, 2, 4].map((n) => (
                    <button
                      key={n}
                      onClick={() => onConfigChange({ ...config, parallelJobs: Math.min(n, maxSafe) })}
                      disabled={runState.running}
                      className={`px-4 py-1.5 rounded-full font-mono text-xs tabular-nums transition-all disabled:opacity-40 ${
                        config.parallelJobs === n ? 'bg-white text-[#0066CC] font-bold shadow-[0_1px_3px_rgba(16,24,40,0.10)]' : 'text-[#5B6470] hover:text-[#1F2937]'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                  <button
                    onClick={() => onConfigChange({ ...config, parallelJobs: rec?.recommended ?? 4 })}
                    disabled={runState.running}
                    className={`px-4 py-1.5 rounded-full text-xs font-medium transition-all disabled:opacity-40 ${
                      config.parallelJobs === (rec?.recommended ?? 4) && ![1, 2, 4].includes(config.parallelJobs)
                        ? 'bg-white text-[#0066CC] font-bold shadow-[0_1px_3px_rgba(16,24,40,0.10)]'
                        : 'text-[#5B6470] hover:text-[#1F2937]'
                    }`}
                    title={`Hardware recommendation: ${rec?.recommended ?? '?'} workers`}
                  >
                    Auto{rec ? ` ·${rec.recommended}` : ''}
                  </button>
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => onConfigChange({ ...config, parallelJobs: rec?.recommended ?? 4 })}
                  disabled={runState.running}
                  className="flex-1 px-3 py-2 rounded-lg border border-[#0066CC]/40 bg-[#EBF4FF] text-[#0066CC] text-xs font-medium hover:bg-[#D8EBFF] transition-colors disabled:opacity-40"
                >
                  Apply Recommended ({rec?.recommended ?? '?'} workers)
                </button>
                <button
                  onClick={() => onConfigChange({ ...config, emailOtpGuard: !config.emailOtpGuard })}
                  disabled={runState.running}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors disabled:opacity-40 ${
                    config.emailOtpGuard
                      ? 'border-amber-400/40 bg-[#D97706]/10 text-[#D97706]'
                      : 'border-[#E2E6EA] text-[#5B6470] hover:bg-[#F1F3F5]'
                  }`}
                  title="Pause workflows at email verification gates using durable DBOS checkpoints"
                >
                  <MailCheck size={12} />
                  Email OTP Guard {config.emailOtpGuard ? 'ON' : 'OFF'}
                </button>
              </div>
            </div>
          </>
        ) : (
          <div className="text-xs text-[#5B6470] py-3 flex items-center gap-2">
            <span>System telemetry unavailable — is the API server running?</span>
            <button onClick={onRefreshResources} className="text-[#0066CC] hover:text-[#0066CC]">retry</button>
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
              <div key={wf.workflowId} className="rounded-lg border border-[#E2E6EA] bg-white px-4 py-3 flex items-center gap-3" data-testid={`wf-row-${wf.workflowId}`}>
                <span className={`w-2 h-2 rounded-full shrink-0 ${wf.status === 'completed' ? 'bg-[#10B981]' : wf.status === 'failed' ? 'bg-[#EF4444]' : wf.status === 'running' ? 'bg-[#0066CC] animate-pulse' : 'bg-[#F59E0B]'}`} />
                <span className="text-xs font-semibold text-[#1F2937]">{wf.company}</span>
                <span className="text-[11px] text-[#5B6470] truncate flex-1">{wf.jobTitle}</span>
                <span className="px-1.5 py-0.5 rounded bg-[#F1F3F5] text-[10px] font-mono text-[#5B6470]">{wf.status}</span>
              </div>
            )
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Controls */}
        <div className="surface-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-[#1F2937]">Autopilot Console</h3>
            <span className="font-mono text-[11px] tracking-widest text-[#0066CC]">{queue.length} JOBS QUEUED · MATCH ≥ {config.minMatchScore}%</span>
          </div>

          <div className="space-y-3">
            <div>
              <div className="flex justify-between mb-1">
                <label className="font-mono text-[11px] tracking-widest text-[#5B6470]">MIN MATCH SCORE</label>
                <span className="font-mono text-[11px] text-[#0066CC]">{config.minMatchScore}%</span>
              </div>
              <input type="range" min={40} max={95} step={1} value={config.minMatchScore} onChange={(e) => onConfigChange({ ...config, minMatchScore: Number(e.target.value) })} className="w-full orbit-slider" disabled={runState.running} />
            </div>
            <div>
              <div className="flex justify-between mb-1">
                <label className="font-mono text-[11px] tracking-widest text-[#5B6470]">MAX BATCH</label>
                <span className="font-mono text-[11px] text-[#0066CC]">{config.maxApplications} jobs</span>
              </div>
              <input type="range" min={1} max={25} value={config.maxApplications} onChange={(e) => onConfigChange({ ...config, maxApplications: Number(e.target.value) })} className="w-full orbit-slider" disabled={runState.running} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-mono text-[11px] tracking-widest text-[#5B6470] mb-1">TARGET ACCOUNT</label>
                <select
                  value={config.accountId}
                  onChange={(e) => onConfigChange({ ...config, accountId: e.target.value })}
                  className="w-full bg-[#F1F3F5] rounded-lg px-2 py-2 text-xs text-[#1F2937] outline-none"
                  disabled={runState.running}
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>{a.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-mono text-[11px] tracking-widest text-[#5B6470] mb-1">EXECUTION MODE</label>
                <select
                  value={config.executionMode}
                  onChange={(e) => onConfigChange({ ...config, executionMode: e.target.value as AutoApplyConfig['executionMode'] })}
                  className="w-full bg-[#F1F3F5] rounded-lg px-2 py-2 text-xs text-[#1F2937] outline-none"
                  disabled={runState.running}
                >
                  <option value="smart-auto">Smart Auto</option>
                  <option value="stagehand-live">Stagehand Live Browser</option>
                  <option value="desktop-assisted">Desktop Assisted</option>
                  <option value="dry-run">Dry Run</option>
                </select>
              </div>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs text-[#5B6470]">Auto-tailor cover note per job</span>
              <button
                onClick={() => onConfigChange({ ...config, autoTailorNote: !config.autoTailorNote })}
                className={`w-10 h-5 rounded-full transition-colors relative ${config.autoTailorNote ? 'bg-emerald-500/80' : 'bg-[#E2E6EA]'}`}
                disabled={runState.running}
              >
                <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${config.autoTailorNote ? 'left-5' : 'left-0.5'}`} />
              </button>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs text-[#5B6470]">Remote-only queue</span>
              <button
                onClick={() => onConfigChange({ ...config, remoteOnly: !config.remoteOnly })}
                className={`w-10 h-5 rounded-full transition-colors relative ${config.remoteOnly ? 'bg-emerald-500/80' : 'bg-[#E2E6EA]'}`}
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
                style={{ background: 'linear-gradient(135deg,#0066CC,#0052A3)', boxShadow: '0 6px 18px -4px rgba(236,0,140,0.30)' }}
              >
                <Play size={14} /> Start Auto-Apply · {config.parallelJobs} lanes
              </button>
            )}
            {runState.running && !runState.paused && (
              <button onClick={onPause} className="flex-1 flex items-center justify-center gap-2 py-3 rounded-md bg-[#D97706]/90 text-white font-bold text-sm hover:bg-[#D97706] transition-colors">
                <Pause size={14} /> Pause
              </button>
            )}
            {runState.running && runState.paused && (
              <button onClick={onResume} className="flex-1 flex items-center justify-center gap-2 py-3 rounded-md bg-[#1F2937] text-white font-bold text-sm hover:bg-[#1F2937] transition-colors">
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
            <div className="font-mono text-[11px] tracking-widest text-[#5B6470] mb-2">QUEUE PREVIEW</div>
            <div className="space-y-1 max-h-36 overflow-y-auto">
              {queue.length === 0 && <div className="text-xs text-[#5B6470] py-2">No jobs meet the current threshold.</div>}
              {queue.map((j, i) => (
                <div key={j.id} className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs bg-[#F8F9FA]">
                  <span className="font-mono text-[11px] text-[#5B6470] w-5">{String(i + 1).padStart(2, '0')}</span>
                  <span className="flex-1 truncate text-[#1F2937]">{j.title} — {j.company}</span>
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
              <h3 className="font-display text-sm font-semibold text-[#1F2937]">Parallel Worker Lanes</h3>
              <span className="font-mono text-[11px] text-[#5B6470]">{lanes.filter((l) => l.status === 'running').length} active / {lanes.length} lanes</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {lanes.length === 0 && (
                <div className="col-span-2 text-xs text-[#5B6470] py-4 text-center">
                  Lanes initialize when the engine starts — {config.parallelJobs} workers will run concurrently
                </div>
              )}
              {lanes.map((lane) => (
                <div key={lane.laneId} className={`rounded-md border bg-[#F8F9FA] p-3 transition-all ${LANE_STATUS_CLS[lane.status].split(' ')[0]}`}>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="font-mono text-[11px] tracking-widest text-[#5B6470]">WORKER #{lane.laneId + 1}</span>
                    <span className={`px-1.5 py-0.5 rounded font-mono text-[11px] tracking-wider border ${LANE_STATUS_CLS[lane.status]}`}>
                      {lane.status === 'awaiting_email_otp' ? 'AWAITING OTP' : lane.status.toUpperCase()}
                    </span>
                  </div>
                  {lane.jobId ? (
                    <>
                      <div className="text-xs text-[#1F2937] font-medium truncate">{lane.jobTitle}</div>
                      <div className="text-[11px] text-[#5B6470] truncate">{lane.company} · {Math.round(lane.matchScore)}% match</div>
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
                        <span className="font-mono text-[11px] text-[#5B6470] truncate">{friendlyLaneStep(lane.step)}</span>
                      </div>
                    </>
                  ) : (
                    <div className="text-[11px] text-[#5B6470] py-1">idle</div>
                  )}
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between border-t border-[#E2E6EA] mt-3 pt-3">
              <span className="font-mono text-[11px] tracking-widest text-[#5B6470]">SESSION SUBMITTED</span>
              <span className="font-display text-lg font-bold text-[#10B981]">{submitted.length}</span>
            </div>
          </div>

          <div className="surface-card p-5">
            <h3 className="font-display text-sm font-semibold text-[#1F2937] mb-3">Live Telemetry</h3>
            <div className="space-y-1 max-h-56 overflow-y-auto font-mono text-[11px]">
              {runState.log.length === 0 && <div className="text-[#5B6470] text-xs py-2">No telemetry yet.</div>}
              {[...runState.log].reverse().map((entry, i) => (
                <div key={i} className="flex gap-2">
                  <span className="text-[#5B6470] shrink-0">{entry.time}</span>
                  <span className={entry.tone === 'success' ? 'text-[#10B981]' : entry.tone === 'error' ? 'text-[#BE123C]' : 'text-[#5B6470]'}>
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
