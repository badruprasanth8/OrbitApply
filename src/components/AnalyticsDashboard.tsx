import { useMemo, useState } from 'react';
import { CheckCircle2, Clock, XCircle, Users, TrendingUp, Gauge, Filter } from 'lucide-react';
import type { ApplicationRecord, JobListing, ResumeProfile, WorkerLaneState } from '../types';
import { computeFunnelMetrics, readStageOverrides } from '../lib/journey';
import { AppliedTracker } from './market/AppliedTracker';
import { ProfileActivityTab } from './ProfileActivityTab';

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
        <div className="text-[11px] font-medium text-[#475569] truncate">{label}</div>
        <div className="text-[10px] text-[#475569]/80 truncate">{sub}</div>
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
  const matchedCount = jobs.filter((j) => j.status !== 'applied' && j.status !== 'skipped').length + applications.length;
  const metrics = useMemo(
    () => computeFunnelMetrics(scannedCount || jobs.length, matchedCount, applications, overrides, atsBefore, atsAfter),
    [scannedCount, jobs.length, matchedCount, applications, overrides, atsBefore, atsAfter]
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
            <span className="text-[10px] font-mono text-[#475569]">GitLens-style immutable application timeline</span>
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
