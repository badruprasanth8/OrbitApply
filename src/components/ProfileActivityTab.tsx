import { useCallback, useEffect, useState } from 'react';
import { Search, ChevronLeft, ChevronRight, ChevronDown, FileText, GitCommitHorizontal, Trash2 } from 'lucide-react';

interface ActivityEvent {
  id: string;
  type: string;
  company: string;
  jobTitle: string;
  portal: string;
  location: string;
  targetMode: string;
  status: 'applied' | 'interviewing' | 'paused' | 'failed';
  timestamp: string;
  confirmationCode: string;
  matchScore: number | null;
  matchDelta: number | null;
  accountLabel: string;
  snapshot: { pdfPath: string | null; coverLetter: string | null; confirmationCode: string | null } | null;
}

interface ActivityResult {
  events: ActivityEvent[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
  facets: { portals: string[]; locations: string[] };
}

const STATUS_META: Record<string, { color: string; bg: string; label: string }> = {
  applied: { color: '#10B981', bg: 'bg-[#ECFDF5]', label: 'Applied' },
  interviewing: { color: '#10B981', bg: 'bg-[#ECFDF5]', label: 'Interviewing' },
  paused: { color: '#F59E0B', bg: 'bg-[#FFFBEB]', label: 'Paused' },
  failed: { color: '#EF4444', bg: 'bg-[#FEF2F2]', label: 'Failed' },
};

const TYPE_COLOR: Record<string, string> = {
  'Application Submitted': '#0052CC',
  'OTP Verified': '#10B981',
  'Resume Tailored': '#0052CC',
  'Template Selected': '#0052CC',
  'Profile Extracted': '#0052CC',
  'Status Changed': '#F59E0B',
};

function fmtDate(ts: string) {
  if (!ts) return '';
  const d = new Date(ts);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ' · ' + d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
}

/**
 * Profile activity timeline — vertical branch line with color-coded
 * status nodes, instant search, faceted filters, expandable immutable-snapshot
 * drawers and server-backed pagination.
 */
export function ProfileActivityTab() {
  const [result, setResult] = useState<ActivityResult>({ events: [], total: 0, page: 1, pageSize: 25, pages: 1, facets: { portals: [], locations: [] } });
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [status, setStatus] = useState('');
  const [portal, setPortal] = useState('');
  const [location, setLocation] = useState('');
  const [mode, setMode] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [clearing, setClearing] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(search), 260);
    return () => window.clearTimeout(t);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        search: debouncedSearch, status, portal, location, mode, dateFrom, dateTo,
        page: String(page), pageSize: String(pageSize),
      });
      const res = await fetch(`/api/activity?${params}`);
      const data = await res.json();
      if (data?.ok) {
        setResult({
          events: data.events ?? [], total: data.total ?? 0, page: data.page ?? 1,
          pageSize: data.pageSize ?? pageSize, pages: data.pages ?? 1,
          facets: data.facets ?? { portals: [], locations: [] },
        });
      }
    } catch { /* keep last good */ } finally {
      setLoading(false);
    }
  }, [debouncedSearch, status, portal, location, mode, dateFrom, dateTo, page, pageSize]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setPage(1); }, [debouncedSearch, status, portal, location, mode, dateFrom, dateTo, pageSize]);

  const clearActivity = async () => {
    // user-requested data control (#489): destructive by design — wipes the
    // merged timeline (application events + extension-session milestones).
    // the applied tracker's own ledger is a separate store and survives.
    setClearing(true);
    try {
      const res = await fetch('/api/activity', { method: 'DELETE' });
      const data = await res.json();
      if (data?.ok) {
        setConfirmClear(false);
        setResult({ events: [], total: 0, page: 1, pageSize, pages: 1, facets: { portals: [], locations: [] } });
      }
    } catch { /* surface nothing — the timeline simply stays */ } finally {
      setClearing(false);
    }
  };

  const toggleExpand = (id: string) => {
    setExpanded((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectCls = 'bg-white border border-[#E2E8F0] rounded-md px-2 py-1 text-[11px] text-[#0F172A] focus:outline-none focus:border-[#0052CC]';

  return (
    <div data-testid="profile-activity-tab" className="space-y-3">
      {/* search + filter bar */}
      <div className="flex items-center gap-2 flex-wrap">
        <div className="relative flex-1 min-w-[180px]">
          <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#475569]" />
          <input
            data-testid="activity-search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search company, job title, confirmation code…"
            className="w-full bg-white border border-[#E2E8F0] rounded-md pl-8 pr-3 py-1.5 text-[12px] text-[#0F172A] outline-none focus:border-[#0052CC] transition-all"
          />
        </div>
        <select data-testid="filter-status" value={status} onChange={(e) => setStatus(e.target.value)} className={selectCls}>
          <option value="">All statuses</option>
          <option value="applied">Applied</option>
          <option value="interviewing">Interviewing</option>
          <option value="paused">Paused</option>
          <option value="failed">Failed</option>
        </select>
        <select data-testid="filter-portal" value={portal} onChange={(e) => setPortal(e.target.value)} className={selectCls}>
          <option value="">All portals</option>
          {result.facets.portals.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <select data-testid="filter-location" value={location} onChange={(e) => setLocation(e.target.value)} className={selectCls}>
          <option value="">All locations</option>
          {result.facets.locations.map((l) => <option key={l} value={l}>{l}</option>)}
        </select>
        <select data-testid="filter-mode" value={mode} onChange={(e) => setMode(e.target.value)} className={selectCls}>
          <option value="">Any target mode</option>
          <option value="job">Job-targeted</option>
          <option value="company">Company-targeted</option>
        </select>
        <input data-testid="filter-date-from" type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className={selectCls} />
        <input data-testid="filter-date-to" type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className={selectCls} />
        {!confirmClear ? (
          <button
            data-testid="activity-clear"
            onClick={() => setConfirmClear(true)}
            className="ml-auto flex items-center gap-1 text-[11px] text-[#475569] hover:text-[#B91C1C] transition-colors px-2 py-1"
            title="Clear activity history"
          >
            <Trash2 size={12} /> Clear
          </button>
        ) : (
          <span className="ml-auto flex items-center gap-1.5 text-[11px]" data-testid="activity-clear-confirm">
            <span className="text-[#B91C1C]">Erase all activity history?</span>
            <button
              data-testid="activity-clear-yes"
              onClick={() => void clearActivity()}
              disabled={clearing}
              className="bg-[#B91C1C] text-white rounded px-2 py-0.5 font-semibold disabled:opacity-50"
            >{clearing ? 'Clearing…' : 'Erase'}</button>
            <button
              data-testid="activity-clear-no"
              onClick={() => setConfirmClear(false)}
              className="text-[#475569] px-1 py-0.5"
            >Cancel</button>
          </span>
        )}
      </div>

      {/* timeline */}
      <div className="rounded-md border border-[#E2E8F0] bg-white overflow-hidden">
        <div className="max-h-[440px] overflow-y-auto px-4 py-3">
          {result.events.length === 0 && !loading && (
            <div className="text-center py-10 text-xs text-[#475569]">No activity matches these filters</div>
          )}
          <div className="relative">
            {/* vertical branch line */}
            {result.events.length > 0 && (
              <div className="absolute left-[7px] top-2 bottom-2 w-px bg-[#E2E8F0]" aria-hidden />
            )}
            {result.events.map((ev) => {
              const meta = STATUS_META[ev.status] ?? STATUS_META.applied;
              const nodeColor = ev.status === 'applied' || ev.status === 'interviewing'
                ? '#10B981'
                : ev.status === 'paused' ? '#F59E0B' : ev.status === 'failed' ? '#EF4444' : (TYPE_COLOR[ev.type] ?? '#0052CC');
              const isOpen = expanded.has(ev.id);
              return (
                <div key={ev.id} data-testid={`activity-event-${ev.id}`} className="relative pl-6 pb-3 last:pb-0">
                  {/* node */}
                  <span
                    className="absolute left-0 top-1.5 w-[15px] h-[15px] rounded-full border-2 bg-white flex items-center justify-center"
                    style={{ borderColor: nodeColor }}
                  >
                    <span className="w-[5px] h-[5px] rounded-full" style={{ backgroundColor: nodeColor }} />
                  </span>
                  <button
                    data-testid={`activity-expand-${ev.id}`}
                    onClick={() => toggleExpand(ev.id)}
                    className="w-full text-left rounded-md px-2.5 py-2 hover:bg-[#F8FAFC] transition-colors"
                  >
                    <div className="flex items-center gap-2 flex-wrap">
                      <GitCommitHorizontal size={11} style={{ color: nodeColor }} className="shrink-0" />
                      <span className="text-[12px] font-semibold text-[#0F172A]">{ev.type}</span>
                      <span className="text-[11px] text-[#475569] truncate">{ev.jobTitle} — {ev.company}</span>
                      <span className={`text-[9px] font-semibold px-1.5 py-0.5 rounded-full uppercase tracking-wide ${meta.bg}`} style={{ color: meta.color }}>
                        {meta.label}
                      </span>
                      <span className="flex-1" />
                      <span className="text-[10px] font-mono text-[#475569] tabular-nums">{fmtDate(ev.timestamp)}</span>
                      <ChevronDown size={11} className={`text-[#475569] transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                    </div>
                    <div className="flex items-center gap-2 mt-1 flex-wrap">
                      {ev.portal && <span className="text-[9px] font-mono px-1.5 py-0.5 rounded-full bg-[#F1F3F5] text-[#475569] uppercase">{ev.portal}</span>}
                      {ev.location && <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-[#F1F3F5] text-[#475569]">{ev.location}</span>}
                      {ev.confirmationCode && <span className="text-[9px] font-mono text-[#10B981]">{ev.confirmationCode}</span>}
                      {ev.matchScore != null && <span className="text-[9px] font-mono font-bold text-[#0052CC]">{Math.round(ev.matchScore)}%</span>}
                    </div>
                  </button>

                  {isOpen && (
                    <div data-testid={`activity-detail-${ev.id}`} className="ml-2 mt-1 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-3 space-y-2">
                      <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px]">
                        <div><span className="text-[#475569]">Company:</span> <span className="font-medium text-[#0F172A]">{ev.company || '—'}</span></div>
                        <div><span className="text-[#475569]">Portal:</span> <span className="font-mono text-[#0F172A]">{ev.portal || '—'}</span></div>
                        <div><span className="text-[#475569]">Target mode:</span> <span className="font-medium text-[#0F172A]">{ev.targetMode === 'company' ? 'Company-targeted' : 'Job-targeted'}</span></div>
                        <div><span className="text-[#475569]">Account:</span> <span className="text-[#0F172A]">{ev.accountLabel || '—'}</span></div>
                        {ev.matchDelta != null && (
                          <div><span className="text-[#475569]">ATS match delta:</span> <span className="font-mono font-semibold text-[#0052CC]">{ev.matchDelta > 0 ? '+' : ''}{ev.matchDelta}%</span></div>
                        )}
                        {ev.confirmationCode && (
                          <div><span className="text-[#475569]">Confirmation:</span> <span className="font-mono text-[#10B981]">{ev.confirmationCode}</span></div>
                        )}
                      </div>
                      {ev.snapshot ? (
                        <div className="space-y-1.5 pt-1 border-t border-[#E2E8F0]">
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#0F172A]">
                            <FileText size={11} className="text-[#0052CC]" /> Immutable submission snapshot
                          </div>
                          {ev.snapshot.pdfPath && (
                            <div className="text-[10px] font-mono text-[#475569] truncate" title={ev.snapshot.pdfPath}>PDF: {ev.snapshot.pdfPath.split(/[\\/]/).pop()}</div>
                          )}
                          {ev.snapshot.coverLetter && (
                            <div className="text-[10px] text-[#475569] leading-relaxed max-h-24 overflow-y-auto whitespace-pre-wrap rounded bg-white border border-[#E2E8F0] px-2.5 py-2">
                              {ev.snapshot.coverLetter.slice(0, 600)}{ev.snapshot.coverLetter.length > 600 ? '…' : ''}
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="text-[10px] text-[#475569] pt-1 border-t border-[#E2E8F0]">No snapshot captured for this record</div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* pagination */}
      <div className="flex items-center gap-3 flex-wrap">
        <span className="text-[11px] text-[#475569]" data-testid="activity-total">
          {result.total} events · page {result.page} of {result.pages}
        </span>
        <span className="flex-1" />
        <select data-testid="activity-page-size" value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))} className={selectCls}>
          <option value={25}>25 / page</option>
          <option value={50}>50 / page</option>
          <option value={100}>100 / page</option>
        </select>
        <div className="flex items-center gap-1">
          <button data-testid="activity-prev" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={result.page <= 1} className="w-7 h-7 rounded-md border border-[#E2E8F0] text-[#475569] flex items-center justify-center hover:text-[#0052CC] disabled:opacity-40">
            <ChevronLeft size={13} />
          </button>
          <button data-testid="activity-next" onClick={() => setPage((p) => Math.min(result.pages, p + 1))} disabled={result.page >= result.pages} className="w-7 h-7 rounded-md border border-[#E2E8F0] text-[#475569] flex items-center justify-center hover:text-[#0052CC] disabled:opacity-40">
            <ChevronRight size={13} />
          </button>
        </div>
      </div>
    </div>
  );
}
