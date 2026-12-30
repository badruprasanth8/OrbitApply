// VolumeSearchPanel — the operating system for high-volume job search.
// Inspired by real 10k-application journeys: volume negates luck, but only
// with discipline — follow-ups on outreach, honest funnel math per channel,
// feedback capture, and rejection reframed as progress instead of failure.
//
// Self-contained state: reads/writes outreach + interviewFeedback through the
// generic /api/state sync (whitelisted server-side). Applications flow in as
// props from the workspace.

import { useEffect, useMemo, useState } from 'react';
import { Plus, Mail, MessageSquare, Video, Users, Phone, Trash2, TrendingUp, BrickWall, StickyNote } from 'lucide-react';
import type { ApplicationRecord, OutreachContact, OutreachChannel, OutreachStatus, InterviewFeedback, InterviewRoundType } from '../types';
import { computeStages, conversionByChannel, followUpsDue, failurePatterns, wallOfFailure } from '../lib/volumeSearch';
import { readStageOverrides } from '../lib/journey';

const CHANNEL_LABEL: Record<OutreachChannel, string> = {
  'cold-email': 'Cold email', 'linkedin-dm': 'LinkedIn DM', loom: 'Loom', referral: 'Referral', other: 'Other',
};
const CHANNEL_ICON: Record<OutreachChannel, React.ReactNode> = {
  'cold-email': <Mail size={13} />, 'linkedin-dm': <MessageSquare size={13} />, loom: <Video size={13} />, referral: <Users size={13} />, other: <MessageSquare size={13} />,
};
const STATUS_TONE: Record<OutreachStatus, string> = {
  sent: 'bg-[#EBF4FF] text-[#0052CC]',
  'followed-up': 'bg-[#FFFBEB] text-[#B45309]',
  replied: 'bg-[#ECFDF5] text-[#047857]',
  converted: 'bg-[#ECFDF5] text-[#047857]',
  dead: 'bg-[#F1F5F9] text-[#64748B]',
};
const ROUND_LABEL: Record<InterviewRoundType, string> = {
  'phone-screen': 'Phone screen', dsa: 'DSA', 'system-design': 'System design', 'hiring-manager': 'Hiring manager', culture: 'Culture', 'take-home': 'Take-home', other: 'Other',
};

function uid() { return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`; }

export function VolumeSearchPanel({ applications, notify }: { applications: ApplicationRecord[]; notify?: (msg: string) => void }) {
  const [outreach, setOutreach] = useState<OutreachContact[]>([]);
  const [feedback, setFeedback] = useState<InterviewFeedback[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [addingContact, setAddingContact] = useState(false);
  const [draft, setDraft] = useState<Partial<OutreachContact>>({ channel: 'cold-email' });
  const [feedbackFor, setFeedbackFor] = useState<string | null>(null);
  const [fbDraft, setFbDraft] = useState<Partial<InterviewFeedback>>({ roundType: 'phone-screen', outcome: 'pending' });

  useEffect(() => {
    // keys ride the same state blob; GET /api/state already returns everything
    fetch('/api/state').then((r) => r.json()).then((d) => {
      const state = d?.state ?? d ?? {};
      if (Array.isArray(state.outreach)) setOutreach(state.outreach);
      if (Array.isArray(state.interviewFeedback)) setFeedback(state.interviewFeedback);
      setLoaded(true);
    }).catch(() => setLoaded(true));
  }, []);

  // persist ONE collection per call: sending both would let a stale tab's
  // untouched collection overwrite newer edits from the other tab (lost-update).
  // the local backup must merge — putState writes what it gets as the whole
  // offline snapshot, so passing only these keys would erase profiles+applications
  // from the offline backup.
  const persist = async (key: 'outreach' | 'interviewFeedback', value: unknown[]) => {
    // local offline backup: merge into the existing snapshot so the other
    // workspace keys survive
    try {
      const raw = localStorage.getItem('orbit-apply-state-backup');
      const merged = raw ? { ...JSON.parse(raw), [key]: value } : { [key]: value };
      localStorage.setItem('orbit-apply-state-backup', JSON.stringify(merged));
    } catch { /* storage full/unavailable — non-fatal */ }
    // server: the PUT merges key-wise server-side, so send ONLY the changed
    // key. uploading the full backup would resurrect applications the user
    // cleared since this tab loaded
    try {
      const res = await fetch('/api/state', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ [key]: value }),
      });
      if (!res.ok) notify?.('saved locally — cloud sync will retry on next write');
    } catch {
      notify?.('saved locally — cloud sync will retry on next write');
    }
  };

  const overrides = useMemo(() => readStageOverrides(), []);
  const stages = useMemo(() => computeStages(applications, overrides), [applications, overrides]);
  const channels = useMemo(() => conversionByChannel(applications, overrides), [applications, overrides]);
  const due = useMemo(() => followUpsDue(outreach), [outreach]);
  const patterns = useMemo(() => failurePatterns(feedback), [feedback]);
  const wall = useMemo(() => wallOfFailure(applications, overrides, feedback), [applications, overrides, feedback]);

  const addContact = () => {
    if (!draft.name?.trim() || !draft.company?.trim()) return;
    const contact: OutreachContact = {
      id: uid(), name: draft.name.trim(), role: draft.role ?? '', company: draft.company.trim(),
      channel: draft.channel ?? 'cold-email', contactInfo: draft.contactInfo ?? '',
      sentAt: new Date().toISOString(),
      followUpAt: new Date(Date.now() + 3 * 86400_000).toISOString(),
      status: 'sent', notes: draft.notes ?? '',
    };
    const next = [contact, ...outreach];
    setOutreach(next); void persist('outreach', next);
    setAddingContact(false); setDraft({ channel: 'cold-email' });
    notify?.('outreach logged — follow-up due in 3 days');
  };

  const advanceStatus = (id: string, status: OutreachStatus) => {
    const next = outreach.map((c) => c.id === id
      ? { ...c, status, followUpAt: status === 'followed-up' ? new Date(Date.now() + 3 * 86400_000).toISOString() : c.followUpAt }
      : c);
    setOutreach(next); void persist('outreach', next);
  };

  const removeContact = (id: string) => {
    const next = outreach.filter((c) => c.id !== id);
    setOutreach(next); void persist('outreach', next);
  };

  const addFeedback = () => {
    if (!feedbackFor) return;
    if (feedbackFor === 'manual' && !(fbDraft.company ?? '').trim()) return;
    const app = applications.find((a) => a.id === feedbackFor);
    const entry: InterviewFeedback = {
      id: uid(), applicationId: feedbackFor === 'manual' ? '' : feedbackFor, company: app?.company ?? (fbDraft.company ?? '').trim(),
      round: feedback.filter((f) => f.applicationId === feedbackFor).length + 1,
      roundType: fbDraft.roundType ?? 'phone-screen', outcome: fbDraft.outcome ?? 'pending',
      notes: fbDraft.notes ?? '', createdAt: new Date().toISOString(),
    };
    const next = [entry, ...feedback];
    setFeedback(next); void persist('interviewFeedback', next);
    setFeedbackFor(null); setFbDraft({ roundType: 'phone-screen', outcome: 'pending' });
    notify?.('interview feedback captured');
  };

  const inputCls = 'w-full px-2.5 py-1.5 text-xs border border-[#E2E8F0] rounded-md focus:outline-none focus:border-[#0052CC]';
  const interviewingApps = applications.filter((a) => overrides[a.id]?.toLowerCase().includes('interview'));

  return (
    <div className="max-w-[1200px] mx-auto mt-6 space-y-5" data-testid="volume-search-panel">
      <div className="flex items-center gap-2">
        <TrendingUp size={16} className="text-[#0052CC]" />
        <h2 className="text-sm font-bold text-[#0F172A]">Volume search command center</h2>
        <span className="text-[10px] text-[#64748B]">volume negates luck — discipline converts it</span>
      </div>

      {/* wall of failure — rejection reframed honestly */}
      <div className="surface-card px-5 py-4 border-l-4 border-l-[#0052CC]" data-testid="wall-of-failure">
        <div className="flex items-center gap-4 flex-wrap">
          <div className="flex items-center gap-2">
            <BrickWall size={18} className="text-[#64748B]" />
            <div>
              <div className="text-2xl font-bold tabular-nums text-[#0F172A]">{wall.totalApplications}</div>
              <div className="text-[10px] text-[#64748B] uppercase tracking-wide">applications</div>
            </div>
          </div>
          <div>
            <div className="text-2xl font-bold tabular-nums text-[#EF4444]">{wall.rejections}</div>
            <div className="text-[10px] text-[#64748B] uppercase tracking-wide">rejections behind you</div>
          </div>
          <div>
            <div className="text-2xl font-bold tabular-nums text-[#10B981]">{wall.interviews}</div>
            <div className="text-[10px] text-[#64748B] uppercase tracking-wide">in play</div>
          </div>
          <p className="flex-1 min-w-[220px] text-xs text-[#475569] italic">{wall.message}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* conversion by channel — which channel works for YOU */}
        <div className="surface-card p-4">
          <h3 className="text-xs font-bold text-[#0F172A] mb-3">Conversion by channel</h3>
          <div className="flex gap-1 mb-3 h-2 rounded-full overflow-hidden bg-[#F1F5F9]" data-testid="funnel-strip">
            {stages.applied + stages.awaiting + stages.interviewing + stages.failed > 0 && (
              <>
                <div className="bg-[#0052CC]" style={{ width: `${(stages.applied / Math.max(1, applications.length)) * 100}%` }} title={`${stages.applied} applied`} />
                <div className="bg-[#F59E0B]" style={{ width: `${(stages.awaiting / Math.max(1, applications.length)) * 100}%` }} title={`${stages.awaiting} awaiting`} />
                <div className="bg-[#10B981]" style={{ width: `${(stages.interviewing / Math.max(1, applications.length)) * 100}%` }} title={`${stages.interviewing} interviewing`} />
                <div className="bg-[#EF4444]" style={{ width: `${(stages.failed / Math.max(1, applications.length)) * 100}%` }} title={`${stages.failed} failed`} />
              </>
            )}
          </div>
          {channels.length === 0 ? (
            <p className="text-xs text-[#64748B]">no applications yet — the funnel fills as you apply</p>
          ) : (
            <table className="w-full text-xs" data-testid="channel-conversion">
              <thead>
                <tr className="text-left text-[10px] uppercase text-[#64748B] border-b border-[#E2E8F0]">
                  <th className="pb-2 font-medium">channel</th>
                  <th className="pb-2 font-medium text-right">applied</th>
                  <th className="pb-2 font-medium text-right">interviews</th>
                  <th className="pb-2 font-medium text-right">conversion</th>
                </tr>
              </thead>
              <tbody>
                {channels.map((c) => (
                  <tr key={c.channel} className="border-b border-[#F1F5F9] last:border-0">
                    <td className="py-2 font-medium text-[#0F172A]">{c.channel}</td>
                    <td className="py-2 text-right tabular-nums">{c.total}</td>
                    <td className="py-2 text-right tabular-nums">{c.interviews}</td>
                    <td className={`py-2 text-right tabular-nums font-semibold ${c.conversionPct >= 5 ? 'text-[#047857]' : 'text-[#64748B]'}`}>{c.conversionPct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="mt-2 text-[10px] text-[#94A3B8]">cold outreach consistently outperforms mass channels — if yours does too, the outreach tracker below is where the leverage is</p>

          {/* failure patterns */}
          {patterns.length > 0 && (
            <div className="mt-4 pt-3 border-t border-[#E2E8F0]" data-testid="failure-patterns">
              <h4 className="text-[11px] font-bold text-[#0F172A] mb-2">Where interviews are lost</h4>
              <div className="flex flex-wrap gap-1.5">
                {patterns.map((p) => (
                  <span key={p.roundType} className="px-2 py-1 rounded-md bg-[#FEF2F2] text-[#B91C1C] text-[10px] font-medium">
                    {ROUND_LABEL[p.roundType] ?? 'Other'}: {p.failed}/{p.total} failed
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* outreach tracker */}
        <div className="surface-card p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs font-bold text-[#0F172A]">Outreach tracker {due.length > 0 && <span className="ml-1 px-1.5 py-0.5 rounded bg-[#FEF2F2] text-[#B91C1C] text-[10px]">{due.length} follow-up{due.length > 1 ? 's' : ''} due</span>}</h3>
            <button onClick={() => setAddingContact((v) => !v)} className="flex items-center gap-1 text-[11px] font-medium text-[#0052CC] hover:underline" data-testid="add-outreach">
              <Plus size={12} /> log outreach
            </button>
          </div>

          {addingContact && (
            <div className="mb-3 p-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input className={inputCls} placeholder="name *" value={draft.name ?? ''} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
                <input className={inputCls} placeholder="company *" value={draft.company ?? ''} onChange={(e) => setDraft({ ...draft, company: e.target.value })} />
                <input className={inputCls} placeholder="role (e.g. founder)" value={draft.role ?? ''} onChange={(e) => setDraft({ ...draft, role: e.target.value })} />
                <select className={inputCls} value={draft.channel} onChange={(e) => setDraft({ ...draft, channel: e.target.value as OutreachChannel })}>
                  {Object.entries(CHANNEL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
              <input className={inputCls} placeholder="contact (email / profile url)" value={draft.contactInfo ?? ''} onChange={(e) => setDraft({ ...draft, contactInfo: e.target.value })} />
              <input className={inputCls} placeholder="notes — what you offered, the angle" value={draft.notes ?? ''} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} />
              <div className="flex gap-2 justify-end">
                <button onClick={() => setAddingContact(false)} className="text-[11px] text-[#64748B]">cancel</button>
                <button onClick={addContact} className="px-3 py-1.5 rounded-md bg-[#0052CC] text-white text-[11px] font-semibold disabled:opacity-40" disabled={!draft.name?.trim() || !draft.company?.trim()} data-testid="save-outreach">log it</button>
              </div>
            </div>
          )}

          {outreach.length === 0 && !addingContact ? (
            <p className="text-xs text-[#64748B]">no outreach logged — the highest-conversion channel in volume searches is direct contact with founders and hiring managers, followed up on time</p>
          ) : (
            <div className="space-y-1.5 max-h-[300px] overflow-y-auto">
              {outreach.map((c) => {
                const isDue = (c.status === 'sent' || c.status === 'followed-up') && new Date(c.followUpAt).getTime() <= Date.now();
                return (
                  <div key={c.id} className={`flex items-center gap-2 px-2.5 py-2 rounded-md border ${isDue ? 'border-[#FCA5A5] bg-[#FEF2F2]' : 'border-[#E2E8F0]'}`}>
                    <span className="text-[#64748B]">{CHANNEL_ICON[c.channel]}</span>
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-medium text-[#0F172A] truncate">{c.name} · {c.company}</div>
                      <div className="text-[10px] text-[#64748B] truncate">{CHANNEL_LABEL[c.channel]}{isDue ? ' — follow-up due now' : c.status === 'sent' || c.status === 'followed-up' ? ` — follow up ${new Date(c.followUpAt).toLocaleDateString()}` : ''}</div>
                    </div>
                    <span className={`px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase ${STATUS_TONE[c.status]}`}>{c.status}</span>
                    {c.status !== 'converted' && c.status !== 'dead' && (
                      <select
                        className="text-[10px] border border-[#E2E8F0] rounded px-1 py-0.5"
                        value=""
                        onChange={(e) => { if (e.target.value) advanceStatus(c.id, e.target.value as OutreachStatus); }}
                      >
                        <option value="">advance…</option>
                        <option value="followed-up">followed up</option>
                        <option value="replied">replied</option>
                        <option value="converted">converted</option>
                        <option value="dead">dead</option>
                      </select>
                    )}
                    <button onClick={() => removeContact(c.id)} className="text-[#94A3B8] hover:text-[#EF4444]"><Trash2 size={11} /></button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* interview feedback capture */}
      <div className="surface-card p-4" data-testid="interview-feedback-section">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5"><StickyNote size={13} className="text-[#0052CC]" /> Interview feedback — your iteration loop</h3>
        </div>
        {(interviewingApps.length === 0 && feedback.length === 0 && !feedbackFor) ? (
          <div className="flex items-center gap-3 flex-wrap">
            <p className="text-xs text-[#64748B] flex-1 min-w-[200px]">when interviews start, capture what happened each round — the pattern of where you fail is the single most actionable data in your search</p>
            <button onClick={() => setFeedbackFor('manual')} disabled={!loaded} className="px-2.5 py-1 rounded-md border border-[#0052CC] text-[11px] font-semibold text-[#0052CC] hover:bg-[#EFF6FF] disabled:opacity-40" data-testid="add-feedback-manual">+ log a round manually</button>
          </div>
        ) : (
          <div className="space-y-2">
            {(
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] text-[#64748B]">log a round:</span>
                {interviewingApps.map((a) => (
                  <button key={a.id} onClick={() => setFeedbackFor(a.id)} className="px-2 py-1 rounded-md border border-[#E2E8F0] text-[11px] hover:border-[#0052CC] hover:text-[#0052CC]">
                    {a.company}
                  </button>
                ))}
                <button onClick={() => setFeedbackFor('manual')} disabled={!loaded} className="px-2 py-1 rounded-md border border-dashed border-[#0052CC]/50 text-[11px] text-[#0052CC] hover:bg-[#EFF6FF] disabled:opacity-40" data-testid="add-feedback-manual-inline">+ other company</button>
              </div>
            )}
            {feedbackFor && (
              <div className="p-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] flex items-end gap-2 flex-wrap">
                {feedbackFor === 'manual' && (
                  <input className={inputCls + ' !w-auto'} placeholder="company" value={fbDraft.company ?? ''} onChange={(e) => setFbDraft({ ...fbDraft, company: e.target.value })} data-testid="feedback-company-input" />
                )}
                <select className={inputCls + ' !w-auto'} value={fbDraft.roundType} onChange={(e) => setFbDraft({ ...fbDraft, roundType: e.target.value as InterviewRoundType })}>
                  {Object.entries(ROUND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
                <select className={inputCls + ' !w-auto'} value={fbDraft.outcome} onChange={(e) => setFbDraft({ ...fbDraft, outcome: e.target.value as InterviewFeedback['outcome'] })}>
                  <option value="pending">pending</option><option value="passed">passed</option><option value="failed">failed</option>
                </select>
                <input className={inputCls + ' flex-1 min-w-[180px]'} placeholder="what happened — questions, gaps, what you'd do differently" value={fbDraft.notes ?? ''} onChange={(e) => setFbDraft({ ...fbDraft, notes: e.target.value })} />
                <button onClick={addFeedback} className="px-3 py-1.5 rounded-md bg-[#0052CC] text-white text-[11px] font-semibold" data-testid="save-feedback">save</button>
                <button onClick={() => setFeedbackFor(null)} className="text-[11px] text-[#64748B]">cancel</button>
              </div>
            )}
            {feedback.slice(0, 8).map((f) => (
              <div key={f.id} className="flex items-center gap-2 text-xs px-2 py-1.5 rounded-md bg-[#F8FAFC]">
                <Phone size={11} className="text-[#64748B] shrink-0" />
                <span className="font-medium text-[#0F172A]">{f.company}</span>
                <span className="text-[#64748B]">R{f.round} {ROUND_LABEL[f.roundType]}</span>
                <span className={`px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase ${f.outcome === 'passed' ? 'bg-[#ECFDF5] text-[#047857]' : f.outcome === 'failed' ? 'bg-[#FEF2F2] text-[#B91C1C]' : 'bg-[#F1F5F9] text-[#64748B]'}`}>{f.outcome}</span>
                {f.notes && <span className="text-[#64748B] truncate flex-1">{f.notes}</span>}
              </div>
            ))}
          </div>
        )}
      </div>
      {!loaded && <p className="text-[10px] text-[#94A3B8]">loading outreach state…</p>}
    </div>
  );
}
