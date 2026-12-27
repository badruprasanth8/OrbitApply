import { useEffect, useMemo, useState } from 'react';
import { hiringJson, hiringRequest } from './api';
import { HiringIcon } from './icons';
import type { HiringPage, PoolNarrative, Requisition, RequisitionAnalytics } from './types';

const PIN_KEY = 'resume-scan-hiring-pinned-jds';

export type PinnedJd = { id: string; title: string };

export function readPinnedJds(): PinnedJd[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(PIN_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((p) => p && typeof p.id === 'string' && typeof p.title === 'string') : [];
  } catch {
    return [];
  }
}

export function writePinnedJds(pins: PinnedJd[]) {
  window.localStorage.setItem(PIN_KEY, JSON.stringify(pins.slice(0, 4)));
  window.dispatchEvent(new Event('hiring-pins-changed'));
}

const mutedClass = 'text-sm text-[#475569]';
const cardClass = 'surface-card p-4';
const buttonClass = 'inline-flex items-center justify-center gap-2 rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-sm font-medium text-[#0F172A] hover:border-[#0052CC] disabled:cursor-not-allowed disabled:opacity-50';
const primaryClass = 'inline-flex items-center justify-center gap-2 rounded-md bg-[#0052CC] px-3 py-2 text-sm font-medium text-white hover:bg-[#0747A6] disabled:cursor-not-allowed disabled:opacity-50';

function BarChart({ data, color = '#0052CC' }: { data: Array<{ label: string; value: number }>; color?: string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  const width = 320;
  const height = 120;
  const barWidth = width / data.length;
  return (
    <svg viewBox={`0 0 ${width} ${height + 20}`} className="w-full" role="img" aria-label="Bar chart">
      {data.map((d, i) => {
        const barHeight = (d.value / max) * (height - 14);
        return (
          <g key={d.label}>
            <rect x={i * barWidth + 6} y={height - barHeight} width={barWidth - 12} height={barHeight} rx={3} fill={color} opacity={0.85} />
            <text x={i * barWidth + barWidth / 2} y={height - barHeight - 4} textAnchor="middle" fontSize={10} fill="#0F172A">{d.value}</text>
            <text x={i * barWidth + barWidth / 2} y={height + 14} textAnchor="middle" fontSize={9} fill="#475569">{d.label}</text>
          </g>
        );
      })}
    </svg>
  );
}

function DonutChart({ data }: { data: Array<{ label: string; value: number }> }) {
  const total = data.reduce((n, d) => n + d.value, 0);
  const palette = ['#0052CC', '#0E7490', '#7C3AED', '#B45309', '#475569'];
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  return (
    <div className="flex items-center gap-4">
      <svg viewBox="0 0 110 110" className="w-28 shrink-0" role="img" aria-label="Vendor share">
        {total === 0 ? (
          <circle cx={55} cy={55} r={radius} fill="none" stroke="#E2E8F0" strokeWidth={16} />
        ) : data.map((d, i) => {
          const fraction = d.value / total;
          const dash = fraction * circumference;
          const segment = (
            <circle
              key={d.label}
              cx={55} cy={55} r={radius} fill="none"
              stroke={palette[i % palette.length]} strokeWidth={16}
              strokeDasharray={`${dash} ${circumference - dash}`}
              strokeDashoffset={-offset}
              transform="rotate(-90 55 55)"
            />
          );
          offset += dash;
          return segment;
        })}
        <text x={55} y={59} textAnchor="middle" fontSize={15} fontWeight={600} fill="#0F172A">{total}</text>
      </svg>
      <ul className="space-y-1 text-xs">
        {data.map((d, i) => (
          <li key={d.label} className="flex items-center gap-2">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: palette[i % palette.length] }} />
            <span className="text-[#0F172A]">{d.label}</span>
            <span className="text-[#475569]">{d.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function LineChart({ data }: { data: Array<{ label: string; value: number }> }) {
  const width = 320;
  const height = 100;
  if (data.length === 0) return <p className={mutedClass}>No submissions recorded yet.</p>;
  if (data.length < 2) return <p className={mutedClass}>Only one week of submissions so far — the trend line appears once more data accumulates.</p>;
  const max = Math.max(1, ...data.map((d) => d.value));
  const stepX = data.length > 1 ? width / (data.length - 1) : 0;
  const points = data.map((d, i) => `${data.length > 1 ? i * stepX : width / 2},${height - (d.value / max) * (height - 14)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${width} ${height + 16}`} className="w-full" role="img" aria-label="Weekly submissions trend">
      <polyline points={points} fill="none" stroke="#0052CC" strokeWidth={2} />
      {data.map((d, i) => (
        <g key={d.label}>
          <circle cx={data.length > 1 ? i * stepX : width / 2} cy={height - (d.value / max) * (height - 14)} r={3} fill="#0052CC" />
          <text x={data.length > 1 ? i * stepX : width / 2} y={height + 12} textAnchor="middle" fontSize={8} fill="#475569">{d.label.slice(5)}</text>
        </g>
      ))}
    </svg>
  );
}

export default function CockpitPage({
  initialRequisitionId,
  onNavigate,
}: {
  initialRequisitionId?: string;
  onNavigate: (page: HiringPage, target?: string) => void;
}) {
  const [requisitionId, setRequisitionId] = useState(initialRequisitionId || readPinnedJds()[0]?.id || '');
  // all non-archived JDs — including drafts, which are exactly what a
  // recruiter pins while still reviewing requirements
  const [openJds, setOpenJds] = useState<Requisition[]>([]);
  const [analytics, setAnalytics] = useState<RequisitionAnalytics | null>(null);
  const [narrative, setNarrative] = useState<PoolNarrative | null>(null);
  const [narrativeBusy, setNarrativeBusy] = useState(false);
  const [error, setError] = useState('');
  const [pins, setPins] = useState<PinnedJd[]>(readPinnedJds);

  useEffect(() => {
    if (initialRequisitionId) setRequisitionId(initialRequisitionId);
  }, [initialRequisitionId]);

  useEffect(() => {
    const sync = () => setPins(readPinnedJds());
    window.addEventListener('hiring-pins-changed', sync);
    return () => window.removeEventListener('hiring-pins-changed', sync);
  }, []);

  useEffect(() => {
    void hiringRequest<{ items: Requisition[] }>('/requisitions?pageSize=100')
      .then((result) => setOpenJds(result.items ?? []))
      .catch(() => setOpenJds([]));
  }, []);

  useEffect(() => {
    if (!requisitionId) { setAnalytics(null); return; }
    setError('');
    setNarrative(null);
    void hiringRequest<{ analytics: RequisitionAnalytics }>(`/requisitions/${encodeURIComponent(requisitionId)}/analytics`)
      .then((result) => setAnalytics(result.analytics))
      .catch((cause: Error) => { setAnalytics(null); setError(cause.message); });
  }, [requisitionId]);

  const pinned = useMemo(() => pins.some((p) => p.id === requisitionId), [pins, requisitionId]);

  const togglePin = () => {
    if (!analytics) return;
    if (pinned) {
      writePinnedJds(pins.filter((p) => p.id !== requisitionId));
    } else {
      writePinnedJds([{ id: requisitionId, title: analytics.title }, ...pins.filter((p) => p.id !== requisitionId)]);
    }
  };

  const loadNarrative = async () => {
    setNarrativeBusy(true);
    setError('');
    try {
      const result = await hiringRequest<{ narrative: PoolNarrative }>(
        `/requisitions/${encodeURIComponent(requisitionId)}/analytics/narrative`,
        hiringJson('POST'),
      );
      setNarrative(result.narrative);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Narrative failed');
    } finally {
      setNarrativeBusy(false);
    }
  };

  const funnelMax = Math.max(1, ...(analytics?.funnel.map((f) => f.count) ?? [1]));

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <h2 className="text-lg font-semibold">KPI cockpit</h2>
          <p className={mutedClass}>Infographics for one pinned JD — every number is an exact aggregate of matcher and pipeline records.</p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <select
            aria-label="Choose JD"
            className="rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-sm"
            value={requisitionId}
            onChange={(event) => setRequisitionId(event.target.value)}
          >
            <option value="">Choose a JD…</option>
            {openJds.map((jd) => <option key={jd.id} value={jd.id}>{jd.title}</option>)}
          </select>
          {analytics && (
            <button type="button" className={pinned ? buttonClass : primaryClass} onClick={togglePin} data-testid="cockpit-pin-toggle">
              <HiringIcon name={pinned ? 'busy' : 'matches'} size={13} />{pinned ? 'Pinned' : 'Pin this JD'}
            </button>
          )}
        </div>
      </div>

      {analytics?.stale && (
        <p role="status" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          These KPIs reflect scores computed before the JD requirements last changed — re-run matching in the Matches view for current figures.
        </p>
      )}
      {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-[#B91C1C]">{error}</p>}
      {!requisitionId && <p className={mutedClass}>Choose a JD above — or pin one from the Matches view — and its cockpit loads here.</p>}

      {analytics && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              { label: 'Candidates matched', value: analytics.totals.candidatesMatched },
              { label: 'Average score', value: `${analytics.totals.avgScore}/100` },
              { label: 'Top score', value: `${analytics.totals.topScore}/100` },
              { label: 'Active in pipeline', value: analytics.totals.activeSubmissions },
            ].map((stat) => (
              <div key={stat.label} className={cardClass}>
                <p className="text-2xl font-semibold">{stat.value}</p>
                <p className="text-xs text-[#475569]">{stat.label}</p>
              </div>
            ))}
          </div>

          <div className={cardClass}>
            <div className="mb-2 flex items-center justify-between gap-3">
              <h3 className="font-semibold">Why the pool looks like this</h3>
              <button type="button" className={primaryClass} disabled={narrativeBusy} onClick={() => void loadNarrative()} data-testid="pool-narrative-button">
                {narrativeBusy && <HiringIcon name="busy" className="animate-spin" />}
                {narrative ? 'Regenerate' : 'Explain in plain language'}
              </button>
            </div>
            {narrative ? (
              <div className="space-y-2">
                <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${narrative.source === 'llm' ? 'bg-[#E3F2FD] text-[#075985]' : 'bg-[#F1F5F9] text-[#475569]'}`}>
                  {narrative.source === 'llm' ? 'AI-written, evidence-checked' : 'Rule-based'}
                </span>
                <p className="text-sm leading-relaxed">{narrative.summary}</p>
                {narrative.llmError && <p className="text-xs text-[#475569]">AI narrative unavailable, showing exact analytics instead.</p>}
              </div>
            ) : (
              <p className={mutedClass}>Ask the local AI to read the pool in plain language — the output is verified against these exact numbers before it is shown.</p>
            )}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className={cardClass}>
              <h3 className="mb-2 font-semibold">Score distribution</h3>
              <BarChart data={analytics.scoreDistribution.map((b) => ({ label: b.range, value: b.count }))} />
              <p className="mt-1 text-xs text-[#475569]">Candidates per score band — a pool clustering low means the JD or the sourcing needs a second look.</p>
            </div>

            <div className={cardClass}>
              <h3 className="mb-2 font-semibold">Submission funnel</h3>
              <div className="space-y-1.5">
                {analytics.funnel.filter((f) => !['rejected', 'withdrawn'].includes(f.stage)).map((stage) => (
                  <div key={stage.stage} className="flex items-center gap-2">
                    <span className="w-20 text-xs capitalize text-[#475569]">{stage.stage}</span>
                    <div className="h-4 rounded-sm bg-[#0052CC]/85" style={{ width: `${Math.max(stage.count > 0 ? 4 : 0, (stage.count / funnelMax) * 100)}%` }} />
                    <span className="text-xs font-medium">{stage.count}</span>
                  </div>
                ))}
              </div>
              <button type="button" className="mt-3 text-xs font-medium text-[#0052CC] hover:underline" onClick={() => onNavigate('matches', requisitionId)}>
                Open full matches table
              </button>
            </div>

            <div className={cardClass}>
              <h3 className="mb-2 font-semibold">Requirement coverage</h3>
              {analytics.requirementCoverage.length === 0 ? (
                <p className={mutedClass}>No requirements defined on this JD.</p>
              ) : (
                <div className="space-y-1.5">
                  {analytics.requirementCoverage.map((req) => (
                    <div key={req.skill} className="flex items-center gap-2">
                      <span className="w-28 truncate text-xs text-[#0F172A]" title={req.skill}>{req.skill}</span>
                      <span className={`rounded px-1 text-[10px] font-medium ${req.level === 'must' ? 'bg-[#FEE2E2] text-[#B91C1C]' : 'bg-[#F1F5F9] text-[#475569]'}`}>{req.level}</span>
                      <div className="h-3.5 flex-1 rounded-sm bg-[#F1F5F9]">
                        <div
                          className="h-3.5 rounded-sm"
                          style={{ width: `${req.percent}%`, background: req.percent >= 60 ? '#15803D' : req.percent >= 30 ? '#B45309' : '#B91C1C' }}
                        />
                      </div>
                      <span className="w-10 text-right text-xs font-medium">{req.percent}%</span>
                    </div>
                  ))}
                </div>
              )}
              <p className="mt-2 text-xs text-[#475569]">Share of matched candidates with verbatim evidence for each requirement — green means the pool genuinely covers it.</p>
            </div>

            <div className={cardClass}>
              <h3 className="mb-2 font-semibold">Vendor quality</h3>
              {analytics.vendors.length === 0 ? (
                <p className={mutedClass}>No vendor submissions yet.</p>
              ) : (
                <>
                  <DonutChart data={analytics.vendors.map((v) => ({ label: v.name, value: v.submissions }))} />
                  <ul className="mt-3 space-y-1 text-xs">
                    {analytics.vendors.map((v) => (
                      <li key={v.vendorId} className="flex justify-between text-[#475569]">
                        <span>{v.name}</span>
                        <span>{v.avgScore != null ? `avg ${v.avgScore}/100 · best ${v.bestScore}` : 'not yet matched'}</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>

            <div className={`${cardClass} lg:col-span-2`}>
              <h3 className="mb-2 font-semibold">Weekly submissions</h3>
              <LineChart data={analytics.weeklySubmissions.map((w) => ({ label: w.week, value: w.count }))} />
            </div>
          </div>
        </>
      )}
    </section>
  );
}
