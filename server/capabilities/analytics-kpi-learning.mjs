/** Analytics/KPI lane: derives metrics only from local application, workflow, and telemetry evidence. */
import { capabilityText, profileCompletion } from './shared.mjs';
import { queryActivity } from '../services/activityTimeline.mjs';
import { getAutomationTelemetrySummary, readTelemetryJsonl } from '../automation/telemetry.mjs';
import { getStagehandEngineStatus } from '../automation/engineStatus.mjs';
import { getDbosStatus, listDurableWorkflows } from '../workflows/dbosEngine.mjs';
import { activeLlmProvider } from '../config/platformConfig.mjs';

function activity(pageSize = 200) {
  try { return queryActivity({ pageSize }); } catch { return { events: [], total: 0, facets: { portals: [], locations: [] } }; }
}
function group(events, key) {
  const out = {};
  for (const e of events) { const k = e[key] || 'unknown'; out[k] = (out[k] ?? 0) + 1; }
  return Object.fromEntries(Object.entries(out).sort((a, b) => b[1] - a[1]));
}
function rate(n, d) { return d ? Math.round((n / d) * 100) : 0; }
function funnelData() {
  const a = activity(200);
  const events = a.events;
  const statuses = group(events, 'status');
  const total = events.length;
  const interviewing = events.filter((e) => e.status === 'interviewing').length;
  const applied = events.filter((e) => e.status === 'applied').length;
  const failed = events.filter((e) => e.status === 'failed').length;
  return { activity: a, total, interviewing, applied, failed, statuses };
}
function noData(capability, metric) {
  return capabilityText(capability, `Not enough local outcome evidence exists to calculate ${metric}. I will not infer or invent performance metrics.`, { data: { action: 'insufficient-evidence', metric } });
}

export const handlers = {
  'application-funnel': ({ capability }) => {
    const f = funnelData();
    if (!f.total) return noData(capability, 'the application funnel');
    return capabilityText(capability, `Application funnel from ${f.total} local application record(s): applied ${f.applied}, interviewing ${f.interviewing}, failed/paused evidence ${f.failed}, interview conversion ${rate(f.interviewing, f.total)}%.`, { data: { total: f.total, applied: f.applied, interviewing: f.interviewing, failed: f.failed, conversionPct: rate(f.interviewing, f.total), statuses: f.statuses } });
  },

  'response-rate-by-template': ({ capability }) => {
    const f = funnelData();
    if (!f.total) return noData(capability, 'response rate by template');
    const rows = f.activity.events.map((e) => ({ template: e.snapshot?.templateId ?? e.templateId ?? 'unrecorded', status: e.status }));
    const grouped = {};
    for (const r of rows) { grouped[r.template] ??= { total: 0, interviewing: 0 }; grouped[r.template].total += 1; if (r.status === 'interviewing') grouped[r.template].interviewing += 1; }
    return capabilityText(capability, 'Template response rates use only records where template evidence exists; older applications may be marked unrecorded rather than guessed.', { data: { templates: grouped, caveat: 'template snapshots are sparse in legacy records' } });
  },

  'keyword-outcome-correlation': ({ capability }) => {
    const f = funnelData();
    if (!f.total) return noData(capability, 'keyword/outcome correlation');
    return capabilityText(capability, `Keyword/outcome correlation requires stored tailored-keyword snapshots. ${f.total} application record(s) exist, but correlation is only calculated when keyword evidence is attached to each application; otherwise the honest answer is insufficient evidence.`, { data: { action: 'keyword-snapshots-required', total: f.total } });
  },

  'portal-success-rates': ({ capability }) => {
    const f = funnelData();
    if (!f.total) return noData(capability, 'portal success rates');
    const portals = group(f.activity.events, 'portal');
    const detailed = {};
    for (const portal of Object.keys(portals)) {
      const rows = f.activity.events.filter((e) => (e.portal || 'unknown') === portal);
      detailed[portal] = { total: rows.length, interviewing: rows.filter((e) => e.status === 'interviewing').length, failed: rows.filter((e) => e.status === 'failed').length };
    }
    return capabilityText(capability, `Portal outcome rates across ${Object.keys(portals).length} portal(s): ${Object.entries(detailed).slice(0, 5).map(([p, r]) => `${p}: ${r.interviewing}/${r.total} interviews`).join('; ')}.`, { data: { portals: detailed } });
  },

  'time-to-offer': ({ capability }) => capabilityText(capability, 'Time-to-offer cannot be calculated until an application record carries a verified offer outcome and date. Current local statuses do not prove offers, so no estimate was fabricated.', { data: { action: 'offer-evidence-required' } }),

  'weekly-job-search-report': ({ capability }) => {
    const f = funnelData();
    const since = new Date(Date.now() - 7 * 86400_000).toISOString();
    const recent = f.activity.events.filter((e) => e.timestamp >= since);
    if (!recent.length) return noData(capability, 'the weekly job-search report');
    return capabilityText(capability, `Weekly report: ${recent.length} application event(s) in the last 7 days across ${new Set(recent.map((e) => e.portal)).size} portal(s); interview evidence ${recent.filter((e) => e.status === 'interviewing').length}.`, { data: { total: recent.length, portals: group(recent, 'portal'), statuses: group(recent, 'status'), since } });
  },

  'profile-completeness-kpi': ({ capability, ctx }) => {
    const completion = profileCompletion(ctx.profile);
    return capabilityText(capability, `Profile completeness KPI is ${completion.score}%. Missing highest-value evidence: ${completion.missing.slice(0, 3).map((m) => m.advice).join(' ') || 'none'}.`, { data: completion });
  },

  'ai-latency-cost-metrics': ({ capability }) => {
    const provider = activeLlmProvider();
    return capabilityText(capability, `AI provider is ${provider.configured ? `configured (${provider.label ?? provider.id})` : 'not configured'}. Exact latency/cost telemetry is not yet persisted per request, so no numeric cost or latency is fabricated. Local inference has zero per-token vendor cost when using a local endpoint.`, { data: { provider: { id: provider.id, configured: provider.configured, local: /local|ollama/.test(provider.id ?? provider.label ?? '') }, telemetry: 'not-persisted' } });
  },

  'automation-quality-metrics': ({ capability }) => {
    const engine = getStagehandEngineStatus();
    const telemetry = getAutomationTelemetrySummary();
    const lowConfidenceRows = readTelemetryJsonl('low-confidence-mappings.jsonl');
    return capabilityText(capability, `Automation quality evidence: ${engine.totalRuns} run(s), ${engine.totalOtpVerified} OTP verification(s), ${engine.lowConfidenceMappings} low-confidence mapping counter(s), ${telemetry.lowConfidenceMappings} persisted low-confidence event(s). Low-confidence mappings are quality pauses, not silent failures.`, { data: { engine, telemetry, recentLowConfidence: lowConfidenceRows.slice(-10) } });
  },

  'improvement-recommendations': ({ capability, ctx }) => {
    const completion = profileCompletion(ctx.profile);
    const engine = getStagehandEngineStatus();
    const f = funnelData();
    const recs = [];
    if (completion.score < 90) recs.push(...completion.missing.slice(0, 3).map((m) => m.advice));
    if (engine.lowConfidenceMappings > 0) recs.push('Review recurring low-confidence form mappings and save precise human-approved answers.');
    if (f.total > 0 && rate(f.interviewing, f.total) < 10) recs.push('Inspect job fit before applying; low interview conversion suggests targeting or tailoring gaps.');
    if (!recs.length) recs.push('Core evidence is healthy; keep applications targeted and maintain outcome snapshots.');
    return capabilityText(capability, `Improvement recommendations: ${recs.slice(0, 4).join(' ')}`, { data: { recommendations: recs, inputs: { profileCompletion: completion.score, lowConfidenceMappings: engine.lowConfidenceMappings, applications: f.total } } });
  },
};
