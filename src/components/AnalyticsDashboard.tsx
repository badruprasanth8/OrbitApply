import { useMemo, useState } from 'react';
import { CheckCircle2, Clock, XCircle, Users, TrendingUp, Gauge, Filter, BarChart3, Target, Building2 } from 'lucide-react';
import type { ApplicationRecord, JobListing, ResumeProfile, WorkerLaneState } from '../types';
import { computeFunnelMetrics, readStageOverrides, classifyApplication } from '../lib/journey';
import { isPracticeApplication } from './ApplicationsDrawer';
import { AppliedTracker } from './market/AppliedTracker';
import { ProfileActivityTab } from './ProfileActivityTab';
import { ChartScene, TrackScene } from './EmptyStateScene';

function KpiCard({ label, value, sub, icon, tone = 'cobalt' }: { label: string; value: string | number; sub: string; icon: React.ReactNode; tone?: 'cobalt' | 'emerald' | 'amber' | 'rose' }) {
  const tones = {
    cobalt: 'bg-[#EBF4FF] text-[#0052CC]',
    emerald: 'bg-[#ECFDF5] text-[#10B981]',
    amber: 'bg-[#FFFBEB] text-[#F59E0B]',
    rose: 'bg-[#FEF2F2] text-[#EF4444]',
  };
  return (
    <div className="surface-card px-4 py-4 flex items-center gap-3">
      <span className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${tones[tone]}`}>{icon}</span>
      <div className="min-w-0">
        <div className="text-xl font-bold text-[#0F172A] tabular-nums leading-tight" data-testid={`kpi-${label.toLowerCase().replace(/[^a-z]+/g, '-')}`}>{value}</div>
        <div className="text-[11px] font-medium text-[#475569] leading-snug">{label}</div>
        <div className="text-[10px] text-[#475569]/80 leading-snug">{sub}</div>
      </div>
    </div>
  );
}

function LaneCard({ lane }: { lane: WorkerLaneState }) {
  const tone =
    lane.status === 'running' ? 'bg-[#0052CC]' : lane.status === 'awaiting_email_otp' ? 'bg-[#F59E0B]' : lane.status === 'failed' ? 'bg-[#EF4444]' : lane.status === 'submitted' ? 'bg-[#10B981]' : 'bg-[#D7DCE2]';
  return (
    <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2.5">
      <div className="flex items-center gap-2">
        <span className={`w-2 h-2 rounded-full ${tone} ${lane.status === 'running' ? 'animate-pulse' : ''}`} />
        <span className="text-xs font-semibold text-[#0F172A]">Worker {lane.laneId}</span>
        <span className="text-[10px] font-mono text-[#475569] uppercase">{lane.status.replace(/_/g, ' ')}</span>
      </div>
      <div className="mt-1 text-[11px] text-[#475569] truncate">{lane.step || 'idle — waiting for queue'}</div>
    </div>
  );
}

/** Applications-per-day for the trailing `days` window — measured from real
 *  `appliedAt` timestamps, oldest first. */
function dailySeries(applications: ApplicationRecord[], days: number): Array<{ label: string; count: number }> {
  const out: Array<{ label: string; count: number }> = [];
  const now = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - i);
    const next = d.getTime() + 86_400_000;
    const count = applications.filter((a) => {
      const t = Date.parse(a.appliedAt);
      return !Number.isNaN(t) && t >= d.getTime() && t < next;
    }).length;
    out.push({ label: `${d.getMonth() + 1}/${d.getDate()}`, count });
  }
  return out;
}

function VelocityChart({ applications }: { applications: ApplicationRecord[] }) {
  const series = useMemo(() => dailySeries(applications, 14), [applications]);
  const max = Math.max(1, ...series.map((s) => s.count));
  const total = series.reduce((n, s) => n + s.count, 0);
  const bestDay = series.reduce((b, s) => (s.count > b.count ? s : b), series[0]);
  return (
    <div data-testid="kpi-velocity-chart">
      <div className="flex items-baseline gap-2 mb-2">
        <span className="text-xs font-semibold text-[#0F172A]">Application velocity</span>
        <span className="text-[10px] font-mono text-[#475569]">{total === 0 ? 'no applications in the last 14 days yet' : `${total} in 14 days · peak ${bestDay.count} on ${bestDay.label}`}</span>
      </div>
      <div className="flex items-end gap-1 h-16">
        {series.map((s) => (
          <div key={s.label} className="flex-1 flex flex-col items-center gap-0.5 min-w-0" title={`${s.label}: ${s.count} application${s.count === 1 ? '' : 's'}`}>
            <span className="text-[8px] font-mono text-[#64748B] tabular-nums leading-none">{s.count > 0 ? s.count : ''}</span>
            <div
              data-testid={`velocity-bar-${s.label.replace('/', '-')}`}
              className={`w-full rounded-sm ${s.count > 0 ? 'bg-[#0052CC]' : 'bg-[#F1F3F5]'}`}
              style={{ height: `${Math.max(6, Math.round((s.count / max) * 44))}px` }}
            />
            {Number(s.label.split('/')[1]) % 2 === 0 && <span className="text-[7px] font-mono text-[#94A3B8] leading-none">{s.label}</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

function SourceEffectiveness({ applications, overrides }: { applications: ApplicationRecord[]; overrides: Record<string, string> }) {
  const rows = useMemo(() => {
    // the ghost horizon: three weeks of silence after applying is the honest
    // line past which 'still waiting' reads as 'never answering'. inside the
    // horizon the outcome is genuinely unknown — counting it either way
    // would invent data.
    const GHOST_HORIZON_MS = 21 * 86_400_000;
    const now = Date.now();
    const bySource = new Map<string, { total: number; interviewing: number; failed: number; scores: number[]; pastHorizon: number; responded: number }>();
    for (const a of applications) {
      // practice runs (sandbox ATS, example.com) never get answers by
      // construction — counting them manufactures ghosting that never
      // happened and makes real sources look unresponsive.
      if (isPracticeApplication(a)) continue;
      const key = a.source || 'Unknown';
      const row = bySource.get(key) ?? { total: 0, interviewing: 0, failed: 0, scores: [], pastHorizon: 0, responded: 0 };
      row.total += 1;
      const st = classifyApplication(a, overrides);
      if (st === 'interviewing') row.interviewing += 1;
      if (st === 'failed') row.failed += 1;
      const t = Date.parse(a.appliedAt);
      const override = (overrides[a.id] ?? '').toLowerCase();
      // never-sent records cannot be ghosted: opened/queued never reached an
      // employer, and a submission-failed status is a delivery failure, not
      // an answer. the override is the only honest outcome signal — its
      // presence means the user engaged with this as a real application.
      const wasSent = a.status === 'submitted' || override.length > 0;
      if (wasSent && !Number.isNaN(t) && now - t >= GHOST_HORIZON_MS) {
        row.pastHorizon += 1;
        // a rejection IS a response — the ghost dimension measures whether
        // the channel answers at all, not whether the answer was yes.
        if (st === 'interviewing' || override.includes('reject')) row.responded += 1;
      }
      if (typeof a.matchScore === 'number' && a.matchScore > 0) row.scores.push(a.matchScore);
      bySource.set(key, row);
    }
    return [...bySource.entries()]
      .map(([source, r]) => ({
        source,
        total: r.total,
        interviewing: r.interviewing,
        failed: r.failed,
        rawRate: (r.interviewing / r.total) * 100,
        interviewRate: Math.round((r.interviewing / r.total) * 100),
        avgMatch: r.scores.length ? Math.round(r.scores.reduce((x, y) => x + y, 0) / r.scores.length) : null,
        pastHorizon: r.pastHorizon,
        responded: r.responded,
        rawResponseRate: r.pastHorizon > 0 ? (r.responded / r.pastHorizon) * 100 : null,
      }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 6);
  }, [applications, overrides]);

  if (rows.length === 0) {
    return <div className="text-xs text-[#475569] py-2">No applications yet — source effectiveness appears once you apply.</div>;
  }
  return (
    <div data-testid="kpi-source-effectiveness">
      <div className="flex items-baseline gap-2 mb-2">
        <span className="text-xs font-semibold text-[#0F172A]">Source effectiveness</span>
        <span className="text-[10px] font-mono text-[#475569]">interview rate + avg match per job source</span>
      </div>
      <div className="overflow-x-auto -mx-1 px-1" tabIndex={0} role="region" aria-label="Source effectiveness — scrollable table">
      <table className="w-full min-w-[420px] text-[11px]">
        <thead>
          <tr className="text-left text-[10px] font-mono uppercase tracking-wider text-[#64748B]">
            <th className="py-1 pr-2 font-medium">Source</th>
            <th className="py-1 pr-2 font-medium text-right">Applied</th>
            <th className="py-1 pr-2 font-medium text-right">Interviews</th>
            <th className="py-1 pr-2 font-medium text-right">Rate</th>
            <th className="py-1 pr-2 font-medium text-right" title="Of applications 3+ weeks old, the share that got any response — interview or rejection. Inside 3 weeks the outcome is genuinely unknown.">Response</th>
            <th className="py-1 font-medium text-right">Avg match</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#F1F3F5]">
          {rows.map((r) => (
            <tr key={r.source} data-testid={`source-row-${r.source.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}>
              <td className="py-1.5 pr-2 font-medium text-[#0F172A] truncate max-w-[140px]">{r.source}</td>
              <td className="py-1.5 pr-2 text-right font-mono tabular-nums text-[#475569]">{r.total}</td>
              <td className="py-1.5 pr-2 text-right font-mono tabular-nums text-[#10B981]">{r.interviewing}</td>
              <td className="py-1.5 pr-2 text-right font-mono tabular-nums text-[#475569]">{r.interviewRate}%</td>
              <td className="py-1.5 pr-2 text-right font-mono tabular-nums">
                {r.pastHorizon >= 3 && r.rawResponseRate != null ? (
                  <span className={r.rawResponseRate < 30 ? 'text-[#DC2626]' : 'text-[#475569]'} title={`${r.responded} of ${r.pastHorizon} applications 3+ weeks old got any response`}>{Math.round(r.rawResponseRate)}%</span>
                ) : (
                  <span className="text-[#94A3B8]" title={r.pastHorizon > 0 ? `only ${r.pastHorizon} application${r.pastHorizon === 1 ? '' : 's'} past the 3-week horizon — too few to say honestly` : 'nothing 3+ weeks old yet'}>—</span>
                )}
              </td>
              <td className="py-1.5 text-right font-mono tabular-nums text-[#0052CC]">{r.avgMatch != null ? `${r.avgMatch}%` : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <SourceInsight rows={rows} />
    </div>
  );
}

// the table shows numbers; the insight says what they mean — but only when
// the data can honestly support a claim. minimum cohort sizes, self-selected
// sample framing, and never a recommendation beyond what the delta shows.
function SourceInsight({ rows }: { rows: { source: string; total: number; interviewing: number; failed: number; rawRate: number; interviewRate: number; pastHorizon?: number; responded?: number; rawResponseRate?: number | null }[] }) {
  const insight = useMemo(() => {
    const significant = rows.filter((r) => r.total >= 5);
    if (significant.length < 2) return null;
    // compare RAW rates — rounding first manufactures significance: 2/7 vs
    // 1/7 is a 14.3-point gap that rounds into a passing 15.
    const best = [...significant].sort((a, b) => b.rawRate - a.rawRate)[0];
    const worst = [...significant].sort((a, b) => a.rawRate - b.rawRate)[0];
    if (best.source === worst.source) return null;
    const delta = best.rawRate - worst.rawRate;
    if (delta < 15) return null;
    // zero-interview worst sources are the anti-ghosting signal — but only
    // when no failed outcomes could be hiding post-interview rejections.
    // outcome overrides hold one value per application: a rejection recorded
    // after an interview erases the interview from view, and claiming zero
    // interviews then is a lie about the data.
    if (worst.interviewing === 0) {
      if (worst.failed > 0) {
        return `Your ${worst.source} applications (n=${worst.total}) show no recorded interviews — note ${worst.failed} outcome${worst.failed === 1 ? '' : 's'} recorded there may include post-interview rejections the tracker cannot distinguish. ${best.source} converts at ${best.interviewRate}% for comparison (self-selected sample).`;
      }
      return `Your ${worst.source} applications (n=${worst.total}) produced zero interviews so far, while ${best.source} converts at ${best.interviewRate}% — small self-selected sample, but the channel mix may be where your time goes to die.`;
    }
    return `${best.source} converts at ${best.interviewRate}% vs ${worst.source} at ${worst.interviewRate}% (n=${best.total}/${worst.total} — self-selected sample). Worth weighing when choosing where the next application goes.`;
  }, [rows]);

  // the ghost dimension (#254): interview conversion measures whether the
  // channel says yes — response rate measures whether it says ANYTHING. a
  // channel that never answers is where applications go to die regardless
  // of fit. same honesty rules: minimum cohorts, horizon-qualified, raw
  // rates compared, self-selected framing.
  const ghostInsight = useMemo(() => {
    const qualified = rows.filter((r) => (r.pastHorizon ?? 0) >= 5 && typeof r.rawResponseRate === 'number');
    if (qualified.length < 2) return null;
    const most = [...qualified].sort((a, b) => (b.rawResponseRate ?? 0) - (a.rawResponseRate ?? 0))[0];
    const least = [...qualified].sort((a, b) => (a.rawResponseRate ?? 0) - (b.rawResponseRate ?? 0))[0];
    if (most.source === least.source) return null;
    const delta = (most.rawResponseRate ?? 0) - (least.rawResponseRate ?? 0);
    if (delta < 25) return null;
    return `Of applications 3+ weeks old: ${most.source} answered ${Math.round(most.rawResponseRate ?? 0)}% of the time vs ${least.source} at ${Math.round(least.rawResponseRate ?? 0)}% (rejection counts as an answer — this measures silence, not success). n=${most.pastHorizon}/${least.pastHorizon}, self-selected sample — but silence at that gap is a pattern, not noise.`;
  }, [rows]);

  if (!insight && !ghostInsight) return null;
  return (
    <div className="mt-2 space-y-1.5">
      {insight && (
        <p className="text-[10.5px] leading-relaxed text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] rounded-lg px-2.5 py-1.5" data-testid="source-insight">
          {insight}
        </p>
      )}
      {ghostInsight && (
        <p className="text-[10.5px] leading-relaxed text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] rounded-lg px-2.5 py-1.5" data-testid="ghost-insight">
          {ghostInsight}
        </p>
      )}
    </div>
  );
}

function MatchScoreStats({ jobs, applications }: { jobs: JobListing[]; applications: ApplicationRecord[] }) {
  const stats = useMemo(() => {
    const scored = jobs.filter((j) => typeof j.matchScore === 'number' && j.matchScore > 0);
    const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
    const scannedAvg = avg(scored.map((j) => j.matchScore as number));
    const appliedAvg = avg(applications.map((a) => a.matchScore).filter((n) => typeof n === 'number' && (n as number) > 0) as number[]);
    const high = scored.filter((j) => (j.matchScore as number) >= 75).length;
    const mid = scored.filter((j) => (j.matchScore as number) >= 50 && (j.matchScore as number) < 75).length;
    const low = scored.filter((j) => (j.matchScore as number) < 50).length;
    return { scannedAvg, appliedAvg, high, mid, low, total: scored.length };
  }, [jobs, applications]);

  if (stats.total === 0) {
    return <div className="text-xs text-[#475569] py-2">No scored jobs yet — scan the market to see match distribution.</div>;
  }
  const pct = (n: number) => Math.round((n / stats.total) * 100);
  return (
    <div data-testid="kpi-match-distribution">
      <div className="flex items-baseline gap-2 mb-2">
        <span className="text-xs font-semibold text-[#0F172A]">Match quality</span>
        <span className="text-[10px] font-mono text-[#475569]">
          avg scanned {stats.scannedAvg ?? '—'}% · avg applied {stats.appliedAvg ?? '—'}%
        </span>
      </div>
      <div className="flex h-3 rounded-full overflow-hidden bg-[#F1F3F5]" data-testid="match-distribution-bar">
        {stats.high > 0 && <div className="bg-[#10B981]" style={{ width: `${pct(stats.high)}%` }} title={`${stats.high} strong matches (75%+)`} />}
        {stats.mid > 0 && <div className="bg-[#F59E0B]" style={{ width: `${pct(stats.mid)}%` }} title={`${stats.mid} moderate matches (50–74%)`} />}
        {stats.low > 0 && <div className="bg-[#CBD5E1]" style={{ width: `${pct(stats.low)}%` }} title={`${stats.low} weak matches (<50%)`} />}
      </div>
      <div className="mt-1.5 flex items-center gap-3 text-[10px] font-mono text-[#475569]">
        <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-[#10B981]" />{stats.high} strong 75%+</span>
        <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-[#F59E0B]" />{stats.mid} moderate</span>
        <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-[#CBD5E1]" />{stats.low} weak</span>
      </div>
    </div>
  );
}


/** Visual conversion funnel — scanned → matched → applied → interviewing.
 *  Widths are proportional to stage counts (log-softened so tiny pipelines
 *  still read), conversion percentages sit on the connectors. Pure CSS —
 *  no chart dependency. */
function PipelineFunnel({ metrics }: { metrics: ReturnType<typeof computeFunnelMetrics> }) {
  const stages = useMemo(() => {
    // statuses are mutually exclusive buckets, but the funnel is cumulative:
    // everyone interviewing or awaiting first applied. counting only the
    // 'applied' bucket drops applications the moment they advance, which
    // prints impossible conversion rates (e.g. 1-of-2 interviewing = 100%+).
    const interviewing = metrics.byStatus.interviewing;
    const everApplied = Math.max(metrics.applied, metrics.byStatus.applied + metrics.byStatus.awaiting + metrics.byStatus.interviewing);
    const rows = [
      { key: 'scanned', label: 'Scanned', count: metrics.scanned, color: '#0052CC' },
      { key: 'matched', label: 'Matched', count: metrics.matched, color: '#0747A6' },
      { key: 'applied', label: 'Applied', count: everApplied, color: '#10B981' },
      { key: 'interviewing', label: 'Interviewing', count: interviewing, color: '#F59E0B' },
    ];
    return rows;
  }, [metrics]);
  const max = Math.max(1, ...stages.map((s) => s.count));
  if (metrics.scanned === 0 && metrics.applied === 0) {
    return (
      <div className="py-2 text-center" data-testid="pipeline-funnel-empty">
        <ChartScene />
        <div className="text-xs font-medium text-[#0F172A] mt-1">Scan the market and apply</div>
        <div className="text-[11px] text-[#475569] mt-0.5">The funnel fills in as your pipeline moves</div>
      </div>
    );
  }
  return (
    <div data-testid="pipeline-funnel">
      <div className="space-y-1.5">
        {stages.map((s, i) => {
          const prev = i > 0 ? stages[i - 1] : null;
          const conv = prev && prev.count > 0 ? Math.round((s.count / prev.count) * 100) : null;
          // widths proportional but floor at 14% so small counts stay visible
          const widthPct = Math.max(14, Math.round((s.count / max) * 100));
          return (
            <div key={s.key} className="flex items-center gap-2" data-testid={`funnel-row-${s.key}`}>
              <div className="w-20 text-right text-[11px] font-medium text-[#475569] shrink-0">{s.label}</div>
              <div className="flex-1 flex items-center gap-2">
                <div
                  className="h-6 rounded-md flex items-center px-2 transition-all"
                  style={{ width: `${widthPct}%`, background: s.color, minWidth: '2.5rem' }}
                >
                  <span className="text-[11px] font-bold text-white tabular-nums">{s.count}</span>
                </div>
                {conv != null && (
                  <span className="text-[10px] font-mono text-[#94A3B8] shrink-0" data-testid={`funnel-conv-${s.key}`}>{conv}%</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-2 text-[10px] text-[#94A3B8] font-mono">widths proportional to volume · percentages are stage-to-stage conversion</div>
    </div>
  );
}

/** Donut ring of application status mix — applied/awaiting/interviewing/failed. */
export function StatusDonut({ byStatus }: { byStatus: { applied: number; awaiting: number; interviewing: number; failed: number } }) {
  const total = byStatus.applied + byStatus.awaiting + byStatus.interviewing + byStatus.failed;
  if (total === 0) {
    return (
      <div className="py-2 text-center" data-testid="status-donut-empty">
        <TrackScene />
        <div className="text-xs font-medium text-[#0F172A] mt-1">No applications yet</div>
        <div className="text-[11px] text-[#475569] mt-0.5">The ring fills in as you apply</div>
      </div>
    );
  }
  const segments = [
    { label: 'applied', count: byStatus.applied, color: '#10B981' },
    { label: 'awaiting', count: byStatus.awaiting, color: '#0052CC' },
    { label: 'interviewing', count: byStatus.interviewing, color: '#F59E0B' },
    { label: 'failed', count: byStatus.failed, color: '#EF4444' },
  ].filter((s) => s.count > 0);
  // build conic-gradient stops
  let acc = 0;
  const stops = segments.map((s) => {
    const start = (acc / total) * 360;
    acc += s.count;
    const end = (acc / total) * 360;
    return `${s.color} ${start}deg ${end}deg`;
  }).join(', ');
  return (
    <div className="flex items-center gap-4" data-testid="status-donut">
      <div className="relative shrink-0" style={{ width: 96, height: 96 }}>
        <div className="rounded-full" style={{ width: 96, height: 96, background: `conic-gradient(${stops})` }} />
        <div className="absolute rounded-full bg-white flex flex-col items-center justify-center" style={{ inset: 22 }}>
          <span className="text-lg font-bold text-[#0F172A] tabular-nums leading-none">{total}</span>
          <span className="text-[8.5px] text-[#475569] mt-0.5">total</span>
        </div>
      </div>
      <div className="space-y-1">
        {segments.map((s) => (
          <div key={s.label} className="flex items-center gap-1.5 text-[11px]" data-testid={`donut-legend-${s.label}`}>
            <span className="w-2 h-2 rounded-full shrink-0" style={{ background: s.color }} />
            <span className="font-medium text-[#0F172A] tabular-nums">{s.count}</span>
            <span className="text-[#475569]">{s.label}</span>
            <span className="text-[#94A3B8] font-mono text-[10px]">{Math.round((s.count / total) * 100)}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function AnalyticsDashboard({
  applications,
  jobs,
  lanes,
  scannedCount,
  atsBefore,
  atsAfter,
  notify,
  profile,
}: {
  applications: ApplicationRecord[];
  jobs: JobListing[];
  lanes: WorkerLaneState[];
  scannedCount: number;
  atsBefore?: number;
  atsAfter?: number;
  notify: (msg: string) => void;
  profile: ResumeProfile;
}) {
  const overrides = useMemo(() => readStageOverrides(), []);
  // funnel semantics: a job that produced an application is counted once via
  // the application — counting it in the in-flight set too double-counted it,
  // which is how matched could exceed scanned (61 > 60 in the validation
  // sweep). applications whose job entry is gone (or never existed — manual
  // entries) still count once via the application itself.
  const appliedJobIds = new Set(applications.map((a) => a.jobId));
  // scan-scoped funnel: "matched" means the corpus jobs that clear the
  // product's own action tier (score ≥ 50 — the mid/high bands the match
  // distribution card renders) and haven't been acted on, plus corpus
  // applications. counting every corpus job as in-flight — regardless of fit —
  // printed impossible math (62 matched > 60 scanned) in production.
  const corpusIds = new Set(jobs.map((j) => j.id));
  const corpusApplied = applications.filter((a) => corpusIds.has(a.jobId)).length;
  const inFlight = jobs.filter((j) => (j.matchScore ?? 0) >= 50 && j.status !== 'applied' && j.status !== 'skipped' && !appliedJobIds.has(j.id)).length;
  const matchedCount = inFlight + corpusApplied;
  const metrics = useMemo(
    () => computeFunnelMetrics(scannedCount || jobs.length, matchedCount, applications, overrides, atsBefore, atsAfter, undefined, corpusApplied),
    [scannedCount, jobs.length, matchedCount, applications, overrides, atsBefore, atsAfter, corpusApplied]
  );

  const activeLanes = lanes.filter((l) => l.status !== 'idle');

  const [dashTab, setDashTab] = useState<'pipeline' | 'activity'>('pipeline');

  return (
    <div className="max-w-[1200px] mx-auto space-y-5 pb-6" data-testid="analytics-dashboard">
      {/* dashboard tab strip */}
      <div className="flex rounded-full bg-[#F1F3F5] p-1 w-fit" data-testid="analytics-tabs">
        {([{ key: 'pipeline', label: 'Pipeline & Workers' }, { key: 'activity', label: 'Activity' }] as const).map((t) => (
          <button
            key={t.key}
            data-testid={`analytics-tab-${t.key}`}
            onClick={() => setDashTab(t.key)}
            className={`px-4 py-1.5 rounded-full text-xs font-medium transition-all ${dashTab === t.key ? 'bg-white text-[#0F172A] font-semibold shadow-[0_1px_3px_rgba(16,24,40,0.10)]' : 'text-[#475569] hover:text-[#0F172A]'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {dashTab === 'activity' && (
        <div className="surface-card px-4 py-4">
          <div className="flex items-center gap-2 mb-3">
            <span className="text-sm font-semibold text-[#0F172A]">Profile Activity</span>
            <span className="text-[10px] font-mono text-[#475569]">Immutable application timeline</span>
          </div>
          <ProfileActivityTab />
        </div>
      )}

      {dashTab === 'pipeline' && (<>

      {/* KPI row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Total Applied"
          value={metrics.applied}
          sub={`+${metrics.dailyVelocity} today · daily velocity`}
          icon={<CheckCircle2 size={18} strokeWidth={1.9} />}
          tone="emerald"
        />
        <KpiCard
          label="Status Breakdown"
          value={`${metrics.byStatus.applied}/${metrics.byStatus.awaiting}/${metrics.byStatus.interviewing}/${metrics.byStatus.failed}`}
          sub="applied · awaiting · interviewing · failed"
          icon={<Clock size={18} strokeWidth={1.9} />}
          tone="amber"
        />
        <KpiCard
          label="Scan → Match → Apply"
          value={`${metrics.scanToMatchRatio}% → ${metrics.matchToApplyRatio}%`}
          sub={`${metrics.scanned} scanned · ${metrics.matched} matched · ${metrics.applied} applied`}
          icon={<Filter size={18} strokeWidth={1.9} />}
          tone="cobalt"
        />
        <KpiCard
          label="Interview Ratio & ATS Lift"
          value={`${metrics.interviewRatio}%${metrics.avgAtsLift != null ? ` · +${metrics.avgAtsLift}` : ''}`}
          sub={metrics.avgAtsLift != null ? 'response ratio · before→after ATS score lift' : 'response ratio — tailor a resume to measure ATS lift'}
          icon={<TrendingUp size={18} strokeWidth={1.9} />}
          tone="rose"
        />
      </div>

      {/* pipeline conversion funnel — visual */}
      <div className="surface-card px-4 py-4">
        <div className="flex items-center gap-2 mb-3">
          <Filter size={14} className="text-[#0052CC]" />
          <span className="text-sm font-semibold text-[#0F172A]">Pipeline Funnel</span>
          <span className="text-[10px] font-mono text-[#475569]">scan → match → apply → interview conversion</span>
        </div>
        <PipelineFunnel metrics={metrics} />
      </div>

      {/* Detailed KPI panels — measured-only analytics */}
      <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-4 gap-4" data-testid="kpi-detail-grid">
        <div className="surface-card px-4 py-4">
          <div className="flex items-center gap-2 mb-3">
            <BarChart3 size={14} className="text-[#0052CC]" />
            <span className="text-sm font-semibold text-[#0F172A]">Velocity</span>
          </div>
          <VelocityChart applications={applications} />
        </div>
        <div className="surface-card px-4 py-4">
          <div className="flex items-center gap-2 mb-3">
            <Target size={14} className="text-[#0052CC]" />
            <span className="text-sm font-semibold text-[#0F172A]">Match Quality</span>
          </div>
          <MatchScoreStats jobs={jobs} applications={applications} />
        </div>
        <div className="surface-card px-4 py-4">
          <div className="flex items-center gap-2 mb-3">
            <Building2 size={14} className="text-[#0052CC]" />
            <span className="text-sm font-semibold text-[#0F172A]">Sources</span>
          </div>
          <SourceEffectiveness applications={applications} overrides={overrides} />
        </div>
        <div className="surface-card px-4 py-4">
          <div className="flex items-center gap-2 mb-3">
            <CheckCircle2 size={14} className="text-[#0052CC]" />
            <span className="text-sm font-semibold text-[#0F172A]">Status Mix</span>
          </div>
          <StatusDonut byStatus={metrics.byStatus} />
        </div>
      </div>

      {/* Live worker lanes */}
      <div className="surface-card px-4 py-4">
        <div className="flex items-center gap-2 mb-3">
          <Gauge size={14} className="text-[#0052CC]" />
          <span className="text-sm font-semibold text-[#0F172A]">Live Worker Lanes</span>
          <span className="text-[10px] font-mono text-[#475569]">{activeLanes.length} active · {lanes.length} total</span>
        </div>
        {lanes.length === 0 ? (
          <div className="text-xs text-[#475569] py-3 text-center">No workers launched yet — start Auto-Apply to watch live application lanes execute here in real time</div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5" data-testid="analytics-lanes">
            {lanes.map((l) => (<LaneCard key={l.laneId} lane={l} />))}
          </div>
        )}
      </div>

      {/* Application records — kanban/table with snapshots */}
      <div className="surface-card px-4 py-4">
        <div className="flex items-center gap-2 mb-3">
          <Users size={14} className="text-[#0052CC]" />
          <span className="text-sm font-semibold text-[#0F172A]">Application Records</span>
          <span className="text-[10px] font-mono text-[#475569]">{applications.length} records · immutable PDF snapshots + confirmation codes</span>
          {metrics.byStatus.failed > 0 && (
            <span className="flex items-center gap-1 text-[10px] font-medium text-[#BE123C] bg-[#FEF2F2] px-2 py-0.5 rounded-full ml-auto">
              <XCircle size={10} /> {metrics.byStatus.failed} failed — retry queued
            </span>
          )}
        </div>
        <AppliedTracker applications={applications} jobs={jobs} activeProfileName="Active Profile" notify={notify} profile={profile} />
      </div>
      </>)}
    </div>
  );
}
