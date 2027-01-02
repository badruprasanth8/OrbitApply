import { useEffect, useMemo, useState } from 'react';
import { Search, X, ShieldCheck, Zap, AlertTriangle } from 'lucide-react';

interface CapabilityManifest {
  id: string;
  lane: string;
  title: string;
  description: string;
  kind: string;
  maturity: 'prototype' | 'beta' | 'validated';
  enabled: boolean;
  trust: { validators: string[]; evidence: string; approval: string; offline: string };
  routing?: { examples?: string[] };
  ui?: { chipLabel?: string; prompt?: string };
}

function laneLabel(lane: string) {
  return lane.split('-').map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(' ');
}

export function CapabilityBrowser({ open, onClose, onPrompt }: {
  open: boolean;
  onClose: () => void;
  onPrompt: (prompt: string) => void;
}) {
  const [capabilities, setCapabilities] = useState<CapabilityManifest[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [lane, setLane] = useState('all');

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setError(null);
    fetch('/api/capabilities')
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok || !json.ok) throw new Error(json.error ?? 'capability registry unavailable');
        setCapabilities((json.capabilities ?? []).filter((c: CapabilityManifest) => c.enabled));
      })
      .catch((err) => setError(String(err?.message ?? err)))
      .finally(() => setLoading(false));
  }, [open]);

  const lanes = useMemo(() => [...new Set(capabilities.map((c) => c.lane))].sort(), [capabilities]);
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return capabilities.filter((c) => {
      if (lane !== 'all' && c.lane !== lane) return false;
      if (!q) return true;
      return [c.id, c.title, c.description, c.lane].join(' ').toLowerCase().includes(q);
    });
  }, [capabilities, lane, query]);
  const validated = capabilities.filter((c) => c.maturity === 'validated').length;

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 bg-[#0F172A]/35 flex items-end sm:items-center justify-center p-0 sm:p-4" data-testid="capability-browser" onClick={onClose}>
      <div className="w-full max-w-3xl max-h-[82vh] bg-white rounded-2xl border border-[#E2E8F0] shadow-2xl flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="px-4 py-3 border-b border-[#E2E8F0] flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#EFF6FF] text-[#0052CC] flex items-center justify-center shrink-0"><ShieldCheck size={18} /></div>
          <div className="flex-1 min-w-0">
            <div className="text-[14px] font-semibold text-[#0F172A]">Dynamic AI capability registry</div>
            <div className="text-[11px] text-[#64748B] mt-0.5">
              {capabilities.length} declarative capabilities · {validated} validated · routed and gated by Trust Shield manifests
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-[#64748B] hover:bg-[#F1F5F9]" aria-label="Close capability browser"><X size={16} /></button>
        </div>

        <div className="px-4 py-3 border-b border-[#E2E8F0] flex flex-col sm:flex-row gap-2">
          <label className="flex-1 flex items-center gap-2 px-3 py-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]">
            <Search size={14} className="text-[#64748B]" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search 120 capabilities…" className="w-full bg-transparent outline-none text-[12px] text-[#0F172A]" />
          </label>
          <select value={lane} onChange={(e) => setLane(e.target.value)} className="px-3 py-2 rounded-xl border border-[#E2E8F0] text-[12px] text-[#0F172A] bg-white">
            <option value="all">All lanes</option>
            {lanes.map((l) => <option key={l} value={l}>{laneLabel(l)}</option>)}
          </select>
        </div>

        <div className="flex-1 overflow-y-auto p-3">
          {loading && <div className="py-10 text-center text-[12px] text-[#64748B]">Loading capability registry…</div>}
          {error && (
            <div className="m-2 p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[12px] text-[#991B1B] flex gap-2">
              <AlertTriangle size={15} className="shrink-0 mt-0.5" /> {error}
            </div>
          )}
          {!loading && !error && visible.length === 0 && <div className="py-10 text-center text-[12px] text-[#64748B]">No capabilities match this filter.</div>}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {visible.map((capability) => (
              <button
                key={capability.id}
                onClick={() => { onPrompt(capability.ui?.prompt ?? capability.routing?.examples?.[0] ?? capability.title); onClose(); }}
                data-testid={`capability-${capability.id}`}
                className="text-left p-3 rounded-xl border border-[#E2E8F0] hover:border-[#0052CC] hover:shadow-sm transition-all bg-white"
              >
                <div className="flex items-center gap-2">
                  <Zap size={13} className="text-[#0052CC] shrink-0" />
                  <div className="text-[12px] font-semibold text-[#0F172A] truncate">{capability.title}</div>
                  <span className={`ml-auto text-[8.5px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded ${capability.maturity === 'validated' ? 'bg-[#ECFDF5] text-[#047857]' : capability.maturity === 'beta' ? 'bg-[#EFF6FF] text-[#0052CC]' : 'bg-[#FFFBEB] text-[#B45309]'}`}>{capability.maturity}</span>
                </div>
                <div className="text-[10px] text-[#64748B] mt-1 leading-relaxed line-clamp-2">{capability.description}</div>
                <div className="mt-2 flex flex-wrap gap-1">
                  <span className="text-[8.5px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#F1F5F9] text-[#475569]">{laneLabel(capability.lane)}</span>
                  <span className="text-[8.5px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#F1F5F9] text-[#475569]">{capability.trust.offline} offline</span>
                  {capability.trust.approval !== 'never' && <span className="text-[8.5px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#FFFBEB] text-[#B45309]">approval</span>}
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
