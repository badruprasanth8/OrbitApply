import { useCallback, useEffect, useMemo, useState } from 'react';
import { Building2, Search, ChevronLeft, ChevronRight, ListPlus, RotateCw } from 'lucide-react';

interface CompanyRow {
  id: string;
  name: string;
  city: string;
  country: string;
  industry: string;
  size: string;
  atsPortal: string;
  careersUrl: string;
  affinity?: number;
}

interface QueryResult {
  rows: CompanyRow[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
}

function affinityTone(score: number) {
  if (score >= 75) return 'bg-[#ECFDF5] text-[#047857]';
  if (score >= 55) return 'bg-[#EBF4FF] text-[#0066CC]';
  return 'bg-[#F1F3F5] text-[#5B6470]';
}

/**
 * Company-Targeted discovery — filterable Top-companies directory with ONNX
 * semantic resume-affinity badges, instant search, faceted filters, server
 * pagination and batch queueing.
 */
export function CompanyDirectoryTable({
  focusLocations,
  notify,
  onQueued,
}: {
  focusLocations: string[];
  notify?: (msg: string) => void;
  onQueued?: (companies: Array<{ company: string; careersUrl: string }>) => void;
}) {
  const [result, setResult] = useState<QueryResult>({ rows: [], total: 0, page: 1, pageSize: 25, pages: 1 });
  const [facets, setFacets] = useState<{ cities: string[]; industries: string[]; portals: string[]; count: number }>({ cities: [], industries: [], portals: [], count: 0 });
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [city, setCity] = useState('');
  const [industry, setIndustry] = useState('');
  const [portal, setPortal] = useState('');
  const [minAffinity, setMinAffinity] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [queueing, setQueueing] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(search), 260);
    return () => window.clearTimeout(t);
  }, [search]);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch('/api/companies/facets');
        const data = await res.json();
        if (data?.ok) setFacets({ cities: data.cities ?? [], industries: data.industries ?? [], portals: data.portals ?? [], count: data.count ?? 0 });
      } catch { /* server offline */ }
    })();
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        search: debouncedSearch,
        city,
        industry,
        atsPortal: portal,
        page: String(page),
        pageSize: String(pageSize),
        minAffinity: String(minAffinity),
        locations: focusLocations.filter((l) => !l.startsWith('Remote')).join(','),
      });
      const res = await fetch(`/api/companies?${params}`);
      const data = await res.json();
      if (data?.ok) {
        setResult({ rows: data.rows ?? [], total: data.total ?? 0, page: data.page ?? 1, pageSize: data.pageSize ?? pageSize, pages: data.pages ?? 1 });
      }
    } catch { /* keep last good result */ } finally {
      setLoading(false);
    }
  }, [debouncedSearch, city, industry, portal, page, pageSize, minAffinity, focusLocations]);

  useEffect(() => { void load(); }, [load]);

  // reset to page 1 when filters change
  useEffect(() => { setPage(1); }, [debouncedSearch, city, industry, portal, minAffinity, pageSize]);

  const toggle = (id: string) => {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const pageIds = useMemo(() => result.rows.map((r) => r.id), [result.rows]);
  const allPageSelected = pageIds.length > 0 && pageIds.every((id) => selected.has(id));

  const togglePage = () => {
    setSelected((s) => {
      const next = new Set(s);
      if (allPageSelected) pageIds.forEach((id) => next.delete(id));
      else pageIds.forEach((id) => next.add(id));
      return next;
    });
  };

  const queueSelected = async () => {
    if (selected.size === 0 || queueing) return;
    setQueueing(true);
    try {
      const res = await fetch('/api/companies/queue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: [...selected] }),
      });
      const data = await res.json();
      if (!res.ok || data?.error) {
        notify?.(`Queue failed: ${data?.error ?? res.status}`);
      } else {
        notify?.(`${data.queued} companies queued — career-page crawl will scan them for matching roles`);
        onQueued?.(data.companies ?? []);
        setSelected(new Set());
      }
    } catch {
      notify?.('Queue failed — server unreachable');
    } finally {
      setQueueing(false);
    }
  };

  const selectCls = 'bg-white border border-[#E2E6EA] rounded-md px-2 py-1.5 text-[11px] text-[#1F2937] focus:outline-none focus:border-[#0066CC]';

  return (
    <div data-testid="company-directory" className="surface-card p-5 space-y-3">
      <div className="flex items-center gap-2.5 flex-wrap">
        <span className="w-8 h-8 rounded-lg bg-[#EBF4FF] text-[#0066CC] flex items-center justify-center shrink-0">
          <Building2 size={15} />
        </span>
        <div className="flex-1 min-w-0">
          <div className="text-sm font-semibold text-[#1F2937]">Company Directory</div>
          <div className="text-[11px] text-[#5B6470]">{facets.count} companies · ONNX semantic affinity vs your verified graph</div>
        </div>
        <button
          data-testid="queue-selected-companies"
          onClick={() => void queueSelected()}
          disabled={selected.size === 0 || queueing}
          className="flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#0066CC] text-white text-xs font-semibold hover:bg-[#0052A3] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          {queueing ? <RotateCw size={12} className="animate-spin" /> : <ListPlus size={12} />}
          Target Selected Companies ({selected.size})
        </button>
      </div>

      {/* search + filters */}
      <div className="flex items-center gap-2 flex-wrap">
        <div className="relative flex-1 min-w-[180px]">
          <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#5B6470]" />
          <input
            data-testid="company-search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search companies — Razorpay, fintech, Bengaluru…"
            className="w-full bg-[#F1F3F5] rounded-md pl-8 pr-3 py-1.5 text-[12px] text-[#1F2937] outline-none focus:bg-white focus:shadow-[0_0_0_2px_#0066CC] transition-all"
          />
        </div>
        <select data-testid="filter-city" value={city} onChange={(e) => setCity(e.target.value)} className={selectCls}>
          <option value="">All locations</option>
          {facets.cities.map((ct) => <option key={ct} value={ct}>{ct}</option>)}
        </select>
        <select data-testid="filter-industry" value={industry} onChange={(e) => setIndustry(e.target.value)} className={selectCls}>
          <option value="">All industries</option>
          {facets.industries.map((ind) => <option key={ind} value={ind}>{ind}</option>)}
        </select>
        <select data-testid="filter-portal" value={portal} onChange={(e) => setPortal(e.target.value)} className={selectCls}>
          <option value="">All ATS portals</option>
          {facets.portals.map((pt) => <option key={pt} value={pt}>{pt}</option>)}
        </select>
        <select data-testid="filter-min-affinity" value={minAffinity} onChange={(e) => setMinAffinity(Number(e.target.value))} className={selectCls}>
          <option value={0}>Any affinity</option>
          <option value={55}>Affinity ≥ 55%</option>
          <option value={70}>Affinity ≥ 70%</option>
          <option value={85}>Affinity ≥ 85%</option>
        </select>
      </div>

      {/* table */}
      <div className="rounded-md border border-[#E2E6EA] overflow-hidden bg-white">
        <div className="max-h-[380px] overflow-y-auto">
          <table className="w-full text-left">
            <thead className="sticky top-0 bg-[#F8F9FA] z-10">
              <tr className="text-[10px] uppercase tracking-wide text-[#5B6470] font-semibold">
                <th className="px-3 py-2 w-8">
                  <input data-testid="select-page-checkbox" type="checkbox" checked={allPageSelected} onChange={togglePage} className="w-3.5 h-3.5 accent-[#0066CC]" />
                </th>
                <th className="px-3 py-2">Company</th>
                <th className="px-3 py-2">Location</th>
                <th className="px-3 py-2">Industry</th>
                <th className="px-3 py-2">ATS</th>
                <th className="px-3 py-2 text-right">Affinity</th>
              </tr>
            </thead>
            <tbody>
              {result.rows.map((co) => (
                <tr key={co.id} data-testid={`company-row-${co.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`} className="border-t border-[#F1F3F5] hover:bg-[#F8F9FA] transition-colors">
                  <td className="px-3 py-2">
                    <input data-testid={`select-${co.id}`} type="checkbox" checked={selected.has(co.id)} onChange={() => toggle(co.id)} className="w-3.5 h-3.5 accent-[#0066CC]" />
                  </td>
                  <td className="px-3 py-2">
                    <div className="text-[12px] font-semibold text-[#1F2937]">{co.name}</div>
                    <div className="text-[10px] text-[#5B6470]">{co.size}</div>
                  </td>
                  <td className="px-3 py-2 text-[11px] text-[#1F2937]">{co.city}<span className="text-[#5B6470]"> · {co.country}</span></td>
                  <td className="px-3 py-2 text-[11px] text-[#5B6470]">{co.industry}</td>
                  <td className="px-3 py-2">
                    <span className="text-[9px] font-mono font-semibold px-1.5 py-0.5 rounded-full bg-[#F1F3F5] text-[#5B6470] uppercase">{co.atsPortal}</span>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <span data-testid={`affinity-${co.id}`} className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-full ${affinityTone(co.affinity ?? 0)}`}>
                      {co.affinity ?? '—'}%
                    </span>
                  </td>
                </tr>
              ))}
              {!loading && result.rows.length === 0 && (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-xs text-[#5B6470]">No companies match these filters</td></tr>
              )}
              {loading && result.rows.length === 0 && (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-xs text-[#5B6470]">
                  <RotateCw size={14} className="animate-spin inline-block mr-2 text-[#0066CC]" />Scoring semantic affinity…
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* pagination */}
      <div className="flex items-center gap-3 flex-wrap">
        <span className="text-[11px] text-[#5B6470]" data-testid="directory-total">
          {result.total} companies · page {result.page} of {result.pages}
        </span>
        <span className="flex-1" />
        <select data-testid="page-size" value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))} className={selectCls}>
          <option value={25}>25 / page</option>
          <option value={50}>50 / page</option>
          <option value={100}>100 / page</option>
        </select>
        <div className="flex items-center gap-1">
          <button
            data-testid="page-prev"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={result.page <= 1}
            className="w-7 h-7 rounded-md border border-[#E2E6EA] text-[#5B6470] flex items-center justify-center hover:text-[#0066CC] disabled:opacity-40"
          >
            <ChevronLeft size={13} />
          </button>
          <button
            data-testid="page-next"
            onClick={() => setPage((p) => Math.min(result.pages, p + 1))}
            disabled={result.page >= result.pages}
            className="w-7 h-7 rounded-md border border-[#E2E6EA] text-[#5B6470] flex items-center justify-center hover:text-[#0066CC] disabled:opacity-40"
          >
            <ChevronRight size={13} />
          </button>
        </div>
      </div>
    </div>
  );
}
