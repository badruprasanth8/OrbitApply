import { useMemo, useState } from 'react';
import { MessageSquarePlus, Trash2, ClipboardCheck } from 'lucide-react';
import type { ResumeProfile, JobListing } from '../types';
import { DeepCheckPanel } from './DeepCheckPanel';
import { loadThreads, persistThreads, threadUrgency, unansweredHours, postReplySilenceHours, medianResponseHours, type RecruiterThread } from '../lib/recruiterThreads';
import { formatRelativeDate } from '../lib/format';

/**
 * Inbound recruiter threads — the anti-ghosting surface for interest that
 * comes TO the user. Everything here is user-logged truth; the panel's only
 * job is making decay visible before the opportunity dies silently.
 */
export function RecruiterThreadsPanel({ profile, notify }: { profile?: ResumeProfile; notify?: (msg: string) => void }) {
  const [threads, setThreads] = useState<RecruiterThread[]>(() => loadThreads());
  const [adding, setAdding] = useState(false);
  const [triaging, setTriaging] = useState(false);
  const [roleTitle, setRoleTitle] = useState('');
  const [roleText, setRoleText] = useState('');
  const [name, setName] = useState('');
  const [company, setCompany] = useState('');
  const [channel, setChannel] = useState('linkedin');
  const [arrivedAt, setArrivedAt] = useState('');
  const [persistFailed, setPersistFailed] = useState(false);
  // when the user clicks mark-replied / they-replied, we ask WHEN it happened
  // before writing — logging time is not event time, and a backfilled reply
  // stamped at logging time would delay silence reminders already due.
  const [pendingAction, setPendingAction] = useState<{ id: string; kind: 'replied' | 'inbound' } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pendingDate, setPendingDate] = useState('');

  const sorted = useMemo(
    () => [...threads].filter((t) => !t.deleted).sort((a, b) =>
      Math.max(unansweredHours(b), postReplySilenceHours(b) >= 72 ? postReplySilenceHours(b) : 0) -
      Math.max(unansweredHours(a), postReplySilenceHours(a) >= 72 ? postReplySilenceHours(a) : 0)),
    [threads]
  );

  const save = (next: RecruiterThread[]) => {
    const ok = persistThreads(next);
    if (!ok) {
      // storage rejected the write — showing the edit as saved would be a
      // lie that reverts on reopen. keep the in-memory truth but say so.
      setPersistFailed(true);
      return;
    }
    setPersistFailed(false);
    setThreads(next);
  };

  const addThread = () => {
    const recruiterName = name.trim();
    if (!recruiterName) return;
    const now = new Date().toISOString();
    // arrival time is user-declared: an already-cold message logged today
    // must not start warm — the decay clock runs from when it ARRIVED.
    // clamp future arrivals: a date-only input can't express time, and a
    // future timestamp reads as zero-unanswered — which the panel treats as
    // replied, hiding the reply action on a thread never answered.
    const parsed = arrivedAt ? new Date(arrivedAt + 'T12:00:00').getTime() : NaN;
    const arrived = Number.isFinite(parsed) && parsed <= Date.now() ? new Date(parsed).toISOString() : now;
    save([
      ...threads,
      {
        id: `t-${Date.now().toString(36)}`,
        recruiterName,
        company: company.trim(),
        channel,
        lastInboundAt: arrived,
        lastReplyAt: null,
        note: '',
        createdAt: now,
        updatedAt: now,
      },
    ]);
    setName('');
    setCompany('');
    setArrivedAt('');
    setAdding(false);
    notify?.('Thread logged — reply within 24h while the interest is warm; the screening-reply drafter is in the AI editor');
  };

  const eventTime = (dateStr: string): string => {
    const parsed = dateStr ? new Date(dateStr + 'T12:00:00').getTime() : NaN;
    // same honesty rule as thread creation: clamp future/unparseable to now
    return Number.isFinite(parsed) && parsed <= Date.now() ? new Date(parsed).toISOString() : new Date().toISOString();
  };

  const confirmAction = () => {
    if (!pendingAction) return;
    const t = threads.find((x) => x.id === pendingAction.id);
    // date-only input synthesizes noon — an afternoon event backfilled to the
    // same date inverts causality (reply stamped BEFORE the inbound it
    // answers, so the loop never closes). the click itself is the ordering
    // assertion: a reply comes after the inbound it answers, a new inbound
    // after the reply it follows. clamp within-day inversions forward by a
    // minute — off by hours at most, never across days.
    // only SAME-CALENDAR-DAY inversions clamp — a date-only input synthesizes
    // noon, so an afternoon event backfilled to its own day can invert by
    // hours. an inversion across days is not rounding error: the user either
    // misread the date or the thread history is wrong, and silently rewriting
    // their entry to a different day would be fabricated data. cross-day
    // inversions are refused honestly instead.
    const clampAfter = (priorIso: string | null | undefined, iso: string): string | null => {
      if (!priorIso) return iso;
      const prior = Date.parse(priorIso);
      const at = Date.parse(iso);
      if (Number.isNaN(prior) || Number.isNaN(at) || at > prior) return iso;
      const sameDay = new Date(at).toDateString() === new Date(prior).toDateString();
      if (!sameDay) return null;
      return new Date(prior + 60_000).toISOString();
    };
    let when = eventTime(pendingDate);
    const now = new Date().toISOString();
    if (pendingAction.kind === 'replied') {
      const clamped = clampAfter(t?.lastInboundAt, when);
      if (clamped === null) {
        // inline, not a toast: the drawer does not always pass notify, and a
        // silent close would read as a successful save. the editor stays open
        // so the user corrects the date instead of re-clicking everything.
        setActionError('That date is before the recruiter message it answers — check the date; nothing was saved');
        return;
      }
      save(threads.map((x) => (x.id === pendingAction.id ? { ...x, lastReplyAt: clamped, updatedAt: now } : x)));
    } else {
      const clamped = clampAfter(t?.lastReplyAt, when);
      if (clamped === null) {
        setActionError('That date is before your own reply — check the date; nothing was saved');
        return;
      }
      save(threads.map((x) => (x.id === pendingAction.id ? { ...x, lastInboundAt: clamped, lastReplyAt: null, updatedAt: now } : x)));
      notify?.(`Inbound logged for ${t?.recruiterName ?? 'thread'} — reply within 24h while it is warm`);
    }
    setPendingAction(null);
    setPendingDate('');
    setActionError(null);
  };

  const markReplied = (t: RecruiterThread) => {
    setPendingAction({ id: t.id, kind: 'replied' });
    setPendingDate('');
  };

  const logNewInbound = (t: RecruiterThread) => {
    // the recruiter wrote back — ask when, since backfilled logging must not
    // restart a decay clock that is already running.
    setPendingAction({ id: t.id, kind: 'inbound' });
    setPendingDate('');
  };

  const removeThread = (t: RecruiterThread) => {
    // tombstone, not erasure — a stale tab merging its older copy must not
    // resurrect a thread the user deliberately removed.
    const now = new Date().toISOString();
    save(threads.filter((x) => x.id !== t.id).concat({ ...t, deleted: true, updatedAt: now }));
  };

  return (
    <div className="mb-3 rounded-md bg-[#F1F3F5] p-3">
      <div className="flex items-center justify-between">
        <div className="font-mono text-[11px] tracking-widest text-[#475569]">RECRUITER THREADS — ANTI-GHOSTING</div>
        {(() => {
          const median = medianResponseHours(threads);
          if (median === null) return null;
          const fast = median <= 24;
          return (
            <div className="mt-1 text-[10px] text-[#475569]" data-testid="reply-speed-insight">
              your median response time: <strong>{median === 0 ? 'same day' : median < 24 ? `${Math.round(median)}h` : median === 24 ? '~24h' : `${Math.round(median / 24)} days`}</strong> across {threads.filter((t) => t.lastReplyAt).length} answered threads —{' '}
              {fast ? 'inside the 24h window where replies convert' : 'outside the 24h window — recruiters batch-process roughly daily; faster is the single cheapest conversion fix'}
              {' '}(most recent cycle per thread)
            </div>
          );
        })()}
        <div className="flex items-center gap-3">
          <button
            onClick={() => setTriaging((v) => !v)}
            className="flex items-center gap-1 text-[11px] text-[#0052CC] hover:text-[#0052CC]/80 font-medium"
            title="Paste the role a recruiter sent you — instant per-requirement fit read before you invest in a call"
          >
            <ClipboardCheck size={13} /> triage a role
          </button>
          <button
            onClick={() => setAdding((v) => !v)}
            className="flex items-center gap-1 text-[11px] text-[#0052CC] hover:text-[#0052CC]/80 font-medium"
          >
            <MessageSquarePlus size={13} /> log inbound
          </button>
        </div>
      </div>

      {persistFailed && (
        <div className="mt-2 rounded bg-red-400/10 px-2 py-1.5 text-[11px] text-[#B91C1C]">
          Browser storage rejected the write — this change is not saved and will not survive a reload. Free up storage or export your data first.
        </div>
      )}

      {triaging && (
        <div className="mt-2 flex flex-col gap-1.5 rounded bg-white/60 p-2">
          <div className="text-[11px] text-[#475569]">
            Paste the role the recruiter sent — every requirement gets a verdict against your real resume before you invest in a call. Nothing is stored; the check runs once and the text stays in this browser tab only.
          </div>
          <input
            value={roleTitle}
            onChange={(e) => setRoleTitle(e.target.value)}
            placeholder="Role title — e.g. Senior HRBP, Zimmer Biomet"
            className="px-2 py-1.5 rounded border border-[#E2E8F0] text-xs bg-white"
          />
          <textarea
            value={roleText}
            onChange={(e) => setRoleText(e.target.value)}
            placeholder="Paste the full role description here…"
            rows={5}
            className="px-2 py-1.5 rounded border border-[#E2E8F0] text-xs bg-white resize-y"
          />
          {roleText.trim().length > 100 && profile ? (
            <InboundDeepCheck key={roleText.length + '-' + roleText.slice(0, 48)} title={roleTitle.trim() || 'Inbound role'} description={roleText} profile={profile} />
          ) : roleText.trim().length > 0 ? (
            <div className="text-[10px] text-[#475569]">
              {!profile ? 'Load your resume profile first — verdicts need something to check against.' : 'Keep pasting — the checker arms once the description has real content.'}
            </div>
          ) : null}
        </div>
      )}

      {adding && (
        <div className="mt-2 flex flex-col gap-1.5">
          <div className="flex gap-1.5">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Recruiter name"
              className="flex-1 min-w-0 px-2 py-1.5 rounded border border-[#E2E8F0] text-xs bg-white"
            />
            <input
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              placeholder="Company"
              className="flex-1 min-w-0 px-2 py-1.5 rounded border border-[#E2E8F0] text-xs bg-white"
            />
          </div>
          <div className="flex gap-1.5 items-center">
            <select
              value={channel}
              onChange={(e) => setChannel(e.target.value)}
              className="px-2 py-1.5 rounded border border-[#E2E8F0] text-xs bg-white"
            >
              <option value="linkedin">LinkedIn</option>
              <option value="email">Email</option>
              <option value="portal">Portal</option>
              <option value="other">Other</option>
            </select>
            <input
              type="date"
              value={arrivedAt}
              onChange={(e) => setArrivedAt(e.target.value)}
              title="When did the message actually arrive? Decay runs from arrival, not from when you log it"
              className="px-2 py-1.5 rounded border border-[#E2E8F0] text-xs bg-white"
            />
            <button
              onClick={addThread}
              disabled={!name.trim()}
              className="px-3 py-1.5 rounded-lg bg-[#0052CC] disabled:opacity-40 text-white text-xs font-semibold"
            >
              Log thread
            </button>
          </div>
        </div>
      )}

      {sorted.length === 0 && !adding && (
        <div className="mt-1.5 text-[11px] text-[#475569]">
          No inbound threads logged. When a recruiter messages you, log it here — the decay clock starts ticking and this surface makes silence visible.
        </div>
      )}

      {sorted.map((t) => {
        const urgency = threadUrgency(t);
        const hours = unansweredHours(t);
        const silence = postReplySilenceHours(t);
        const rel = formatRelativeDate(t.lastInboundAt);
        return (
          <div key={t.id} className="mt-2 flex items-start justify-between gap-2 rounded bg-white/60 px-2 py-1.5">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[#0F172A] truncate">
                {t.recruiterName}{t.company ? ` · ${t.company}` : ''}
              </div>
              <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                <span className="text-[10px] font-mono text-[#475569] uppercase">{t.channel}</span>
                <span className="text-[10px] font-mono text-[#475569]" title={rel.exact}>{rel.label}</span>
                {urgency === 'decaying' && (
                  <span className="px-1 py-0.5 rounded bg-amber-400/15 text-[#B45309] text-[10px] font-mono" title="Unanswered 24h+ — reply rates collapse as threads age. Draft a grounded reply in the AI editor.">
                    DECAYING {Math.floor(hours)}h
                  </span>
                )}
                {urgency === 'cold' && (
                  <span className="px-1 py-0.5 rounded bg-red-400/15 text-[#B91C1C] text-[10px] font-mono" title="Unanswered 72h+ — most threads this cold never convert. A late honest reply still beats silence.">
                    COLD {Math.floor(hours / 24)}d
                  </span>
                )}
                {urgency === 'fresh' && hours > 0 && (
                  <span className="px-1 py-0.5 rounded bg-emerald-400/15 text-[#047857] text-[10px] font-mono">WARM</span>
                )}
                {urgency === 'fresh' && hours === 0 && silence < 72 && (
                  <span className="px-1 py-0.5 rounded bg-slate-400/15 text-[#475569] text-[10px] font-mono">REPLIED</span>
                )}
                {silence >= 72 && (
                  <span className="px-1 py-0.5 rounded bg-amber-400/15 text-[#B45309] text-[10px] font-mono" title="You replied, they went quiet 3+ days. The honest play: exactly one short polite follow-up — then let it go. Chasing beyond that does not convert.">
                    SILENT {Math.floor(silence / 24)}d
                  </span>
                )}
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {hours > 0 && (
                <button
                  onClick={() => markReplied(t)}
                  className="px-2 py-1 rounded bg-[#0052CC]/10 text-[#0052CC] text-[10px] font-semibold hover:bg-[#0052CC]/20"
                >
                  mark replied
                </button>
              )}
              {hours === 0 && t.lastReplyAt && (
                <button
                  onClick={() => logNewInbound(t)}
                  className="px-2 py-1 rounded bg-emerald-500/10 text-[#047857] text-[10px] font-semibold hover:bg-emerald-500/20"
                  title="The recruiter wrote back — log it so decay tracking resumes on the new message"
                >
                  they replied
                </button>
              )}
              <button onClick={() => removeThread(t)} className="text-[#475569] hover:text-[#B91C1C] p-1" title="Remove thread">
                <Trash2 size={12} />
              </button>
            </div>
            {pendingAction?.id === t.id && (
              <div className="flex items-center gap-1.5 shrink-0">
                <input
                  type="date"
                  value={pendingDate}
                  onChange={(e) => setPendingDate(e.target.value)}
                  title={pendingAction.kind === 'replied' ? 'When did you actually reply? Blank means just now' : 'When did their message actually arrive? Blank means just now'}
                  className="px-1.5 py-1 rounded border border-[#E2E8F0] text-[10px] bg-white"
                />
                <button
                  onClick={confirmAction}
                  className="px-2 py-1 rounded bg-[#0052CC] text-white text-[10px] font-semibold"
                >
                  {pendingDate ? 'save' : 'just now'}
                </button>
                <button onClick={() => { setPendingAction(null); setActionError(null); }} className="text-[#475569] text-[10px] px-1">cancel</button>
              </div>
            )}
            {pendingAction?.id === t.id && actionError && (
              <div className="w-full mt-1 rounded bg-red-400/10 px-2 py-1 text-[10px] text-[#B91C1C]">{actionError}</div>
            )}
          </div>
        );
      })}
    </div>
  );
}


/**
 * Ad-hoc deep-check for a pasted inbound role (#213): the recruiter's JD is
 * not a scan job — it has no id, no source, no url — but the checker only
 * judges title/company/description, so a minimal shaped object is honest.
 */
function InboundDeepCheck({ title, description, profile }: { title: string; description: string; profile: ResumeProfile }) {
  const job = {
    id: 'inbound-adhoc',
    title,
    company: '',
    description,
    location: '',
    remote: false,
    url: '',
    source: 'Direct ATS',
    postedAt: '',
    matchScore: 0,
    matchedSkills: [],
    missingSkills: [],
    requiredSkills: [],
    salaryLabel: '',
    dataOrigin: 'market-index', // nearest honest enum member — the role is user-pasted, not live-api; invisible in the verdict panel
    adHoc: true,
    status: 'new',
  } as JobListing;
  return <DeepCheckPanel job={job} profile={profile} />;
}
