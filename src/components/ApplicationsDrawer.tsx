import { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Download, Search, Inbox } from 'lucide-react';
import type { ApplicationRecord, ResumeProfile } from '../types';
import { formatRelativeDate } from '../lib/format';
import { RotatingChevron } from './ProcessIcon';
import { RecruiterThreadsPanel } from './RecruiterThreadsPanel';
import { TrackScene } from './EmptyStateScene';

function download(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// the pipeline tracker stores progression (interviewing/offer) as per-id
// overrides in localStorage — an application that advanced is not being
// ghosted, and the badge must respect that truth.
function pipelineProgressed(id: string): boolean {
  try {
    const raw = localStorage.getItem('orbit-pipeline-stages');
    if (!raw) return false;
    const map = JSON.parse(raw) as Record<string, string>;
    const stage = map[id];
    return stage === 'interviewing' || stage === 'offer';
  } catch {
    return false;
  }
}

function daysSince(iso: string): number {
  const t = Date.parse(iso ?? '');
  if (Number.isNaN(t)) return 0;
  return Math.floor((Date.now() - t) / 86_400_000);
}


/** practice runs (sandbox ATS, example.com) never count as real applications —
 * the header total excludes them, so the drawer must label them or the counts
 * read as a bug (#266) */
export function isPracticeApplication(a: ApplicationRecord): boolean {
  // url signals only — they are unambiguous. a title/company text match
  // false-positives on real jobs ('Sandbox' is an actual employer name,
  // 'sandbox environments' a real role), and exclusion anywhere this
  // predicate is used would silently drop real applications from analytics.
  const url = String(a.applyUrl ?? '');
  return url.startsWith('/api/test-ats') || /\bexample\.(com|org|net)\b/.test(url);
}

export function ApplicationsDrawer({
  applications,
  profile,
  notify,
  open,
  onClose,
  onUpdateApplication,
}: {
  applications: ApplicationRecord[];
  profile?: ResumeProfile;
  notify?: (msg: string) => void;
  open: boolean;
  onClose: () => void;
  onUpdateApplication?: (a: ApplicationRecord) => void;
}) {
  const [query, setQuery] = useState('');
  const [editingUrlId, setEditingUrlId] = useState<string | null>(null);
  const [urlDraft, setUrlDraft] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const filtered = useMemo(() => {
    const validRows = applications.filter((a) => a && typeof a.jobTitle === 'string' && typeof a.company === 'string');
    if (!query) return validRows;
    const q = query.toLowerCase();
    return validRows.filter((a) => `${a.jobTitle} ${a.company} ${a.confirmationCode ?? ''}`.toLowerCase().includes(q));
  }, [applications, query]);

  // malformed rows (bad imports, legacy corruption) must not crash the render
  const valid = applications.filter((a) => a && typeof a.id === 'string' && typeof a.jobTitle === 'string' && typeof a.company === 'string');
  // the header total must agree with the Applications button count that
  // opened this drawer — real applications only; practice rows stay visible
  // below with their badge rather than inflating the number.
  const realRows = valid.filter((a) => !isPracticeApplication(a));
  const realCount = realRows.length;
  const practiceCount = valid.length - realCount;
  // subtotals count the same real set the total does — a practice run's
  // auto-mode row must not inflate AUTO-APPLIED past TOTAL APPLIED, and
  // practice match scores must not dilute the average.
  const autoCount = realRows.filter((a) => a.mode === 'auto').length;
  const avgMatch = realRows.length > 0 ? Math.round(realRows.reduce((n, a) => n + (typeof a.matchScore === 'number' ? a.matchScore : 0), 0) / realRows.length) : 0;

  const exportJson = () => download('orbit-applications.json', JSON.stringify(applications, null, 2), 'application/json');
  const exportCsv = () => {
    const header = 'id,jobTitle,company,source,matchScore,accountLabel,mode,status,appliedAt,confirmationCode,applyUrl';
    const rows = applications.map((a) =>
      [a.id, a.jobTitle, a.company, a.source, a.matchScore, a.accountLabel, a.mode, a.status, a.appliedAt, a.confirmationCode, a.applyUrl]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(',')
    );
    download('orbit-applications.csv', [header, ...rows].join('\n'), 'text/csv');
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex justify-end bg-[#0F172A]/20 backdrop-blur-[1px]"
          onClick={onClose}
        >
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', stiffness: 320, damping: 34 }}
            className="w-[560px] max-w-full h-full surface-card flex flex-col"
            style={{ boxShadow: '-12px 0 40px rgba(16,24,40,0.12)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#E2E8F0]">
              <h2 className="font-display text-lg font-semibold text-[#0F172A]">Applications</h2>
              <div className="flex items-center gap-2">
                <button onClick={exportJson} className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] text-xs text-[#0F172A] hover:bg-[#F1F3F5]">
                  <Download size={11} /> JSON
                </button>
                <button onClick={exportCsv} className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] text-xs text-[#0F172A] hover:bg-[#F1F3F5]">
                  <Download size={11} /> CSV
                </button>
                <button onClick={onClose} className="p-1.5 text-[#475569] hover:text-[#0F172A]" title="Close (Esc)">
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 px-5 py-3 border-b border-[#E2E8F0]">
              {[
                { label: practiceCount > 0 ? `TOTAL APPLIED (+${practiceCount} practice)` : 'TOTAL APPLIED', value: realCount, color: 'text-[#0F172A]' },
                { label: 'AUTO-APPLIED', value: autoCount, color: 'text-[#0052CC]' },
                { label: 'AVG MATCH', value: `${avgMatch}%`, color: 'text-[#10B981]' },
              ].map((s) => (
                <div key={s.label} className="text-center py-1">
                  <div className={`font-display text-lg font-bold tabular-nums ${s.color}`}>{s.value}</div>
                  <div className="font-mono text-[11px] tracking-widest text-[#475569]">{s.label}</div>
                </div>
              ))}
            </div>

            <div className="px-5 py-3 border-b border-[#E2E8F0]">
              <div className="relative">
                <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#475569]" />
                <input
                  className="w-full bg-[#F1F3F5] rounded-lg pl-8 pr-3 py-2 text-xs text-[#0F172A] outline-none focus:shadow-[0_0_0_2px_#0052CC]"
                  placeholder="Search applications…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-3 space-y-2">
              <RecruiterThreadsPanel profile={profile} notify={notify} />
              {filtered.length === 0 && (
                <div className="flex flex-col items-center gap-3 py-14 text-center">
                  <Inbox size={28} className="text-[#475569]" strokeWidth={1.5} />
                  {applications.length === 0 && <div className="flex justify-center mb-2"><TrackScene /></div>}
                  <div className="text-sm font-medium text-[#0F172A]">
                    {applications.length === 0 ? 'Nothing here yet' : 'No matches'}
                  </div>
                  <div className="text-sm text-[#475569] mt-0.5">
                    {applications.length === 0 ? 'Run a market scan and apply — every application lands here.' : 'No applications match your search.'}
                  </div>
                </div>
              )}
              {filtered.map((app) => {
                const expanded = expandedId === app.id;
                const rel = formatRelativeDate(app.appliedAt);
                return (
                  <div key={app.id} className="rounded-md bg-[#F1F3F5] p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-[#0F172A] truncate">
                          {app.jobTitle}
                          {isPracticeApplication(app) && (
                            <span className="ml-1.5 align-middle font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#E2E8F0] text-[#475569]" title="Practice run — excluded from the application count in the header">practice</span>
                          )}
                        </div>
                        <div className="text-xs text-[#475569]">{app.company} · {app.source}</div>
                        <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                          <span className="px-1.5 py-0.5 rounded bg-emerald-400/15 text-[#10B981] text-[11px] font-mono">{app.confirmationCode}</span>
                          <span className={`px-1.5 py-0.5 rounded text-[11px] font-mono ${app.mode === 'auto' ? 'bg-[#EBF4FF] text-[#0052CC]' : 'bg-[#EBF4FF] text-[#0052CC]'}`}>
                            {(app.mode ?? 'manual').toUpperCase()}
                          </span>
                          {app.status === 'opened' ? (
                            <span className="px-1.5 py-0.5 rounded bg-amber-400/15 text-[#D97706] text-[11px] font-mono" title="You opened the posting — finish applying, then mark it submitted">
                              IN PROGRESS
                            </span>
                          ) : null}
                          {app.status === 'submitted' ? (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-400/15 text-[#047857] text-[11px] font-mono" title="Application submitted">
                              SUBMITTED
                            </span>
                          ) : null}
                          {app.status === 'failed' ? (
                            <span className="px-1.5 py-0.5 rounded bg-red-400/15 text-[#B91C1C] text-[11px] font-mono" title="The automation could not complete this application">
                              FAILED
                            </span>
                          ) : null}
                          <span className="text-[11px] font-mono text-[#475569] tabular-nums" title={rel.exact}>{rel.label}</span>
                          {app.status === 'submitted' && !pipelineProgressed(app.id) && daysSince(app.appliedAt) >= 7 && (
                            <span
                              className="px-1.5 py-0.5 rounded bg-amber-400/15 text-[#B45309] text-[11px] font-mono"
                              title="No response in 7+ days. Threads die silently — a short status-check nudge revives more of them than waiting does. Draft one in the AI editor: interview tab → 'Nudge an unanswered application'."
                            >
                              FOLLOW UP?
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        {typeof app.matchScore === 'number' && !Number.isNaN(app.matchScore) && app.matchScore > 0 ? (
                          <span className="font-mono text-xs text-[#10B981] font-bold tabular-nums">{Math.round(app.matchScore)}%</span>
                        ) : null}
                        <button onClick={() => setExpandedId(expanded ? null : app.id)} className="text-[#475569] hover:text-[#0F172A]">
                          <RotatingChevron open={expanded} />
                        </button>
                      </div>
                    </div>
                    {expanded && (
                      <div className="mt-2 pt-2 border-t border-[#E2E8F0]">
                        <div className="font-mono text-[11px] tracking-widest text-[#475569] mb-1">TAILORED COVER NOTE</div>
                        <p className="text-xs text-[#475569] leading-relaxed whitespace-pre-wrap">{app.tailoredCoverNote || '—'}</p>
                        {app.applyUrl && (
                          <a href={app.applyUrl} target="_blank" rel="noreferrer" className="inline-block mt-2 text-[11px] text-[#0052CC] hover:text-[#0052CC]">
                            Open original posting ↗
                          </a>
                        )}
                        {onUpdateApplication && (
                          editingUrlId === app.id ? (
                            <div className="mt-2 flex items-center gap-1.5">
                              <input
                                value={urlDraft}
                                onChange={(e) => setUrlDraft(e.target.value)}
                                placeholder="paste the live posting url"
                                className="flex-1 px-2 py-1 rounded border border-[#E2E8F0] text-[11px] outline-none focus:border-[#0052CC]"
                              />
                              <button
                                onClick={() => {
                                  const next = urlDraft.trim();
                                  if (/^https?:\/\//i.test(next)) onUpdateApplication({ ...app, applyUrl: next });
                                  setEditingUrlId(null);
                                }}
                                className="px-2 py-1 rounded bg-[#0052CC] text-white text-[11px] font-semibold"
                              >Save</button>
                              <button onClick={() => setEditingUrlId(null)} className="px-2 py-1 text-[11px] text-[#475569]">Cancel</button>
                            </div>
                          ) : (
                            // enterprise ats reqs churn constantly — the same role dies
                            // and reposts under a new requisition id (production-verified:
                            // adobe aep died mid-loop, reposted under a new R-number). a
                            // dead tracked link with no recourse silently strands the
                            // user's application tracking. this is the recourse.
                            <button
                              onClick={() => { setEditingUrlId(app.id); setUrlDraft(app.applyUrl ?? ''); }}
                              className="mt-1.5 block text-[10px] text-[#94A3B8] hover:text-[#0052CC] underline decoration-dotted"
                            >
                              posting moved or died? paste the live link
                            </button>
                          )
                        )}
                        {app.status === 'opened' && onUpdateApplication && (
                          <button
                            onClick={() => onUpdateApplication({ ...app, status: 'submitted', appliedAt: new Date().toISOString() })}
                            className="mt-2 ml-0 block px-3 py-1.5 rounded-lg bg-[#0052CC] hover:bg-[#0052CC]/90 text-white text-xs font-semibold transition-colors"
                          >
                            Mark as submitted
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
