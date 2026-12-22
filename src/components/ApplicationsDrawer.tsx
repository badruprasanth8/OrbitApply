import { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Download, Search, Inbox } from 'lucide-react';
import type { ApplicationRecord } from '../types';
import { formatRelativeDate } from '../lib/format';
import { RotatingChevron } from './ProcessIcon';

function download(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function ApplicationsDrawer({
  applications,
  open,
  onClose,
}: {
  applications: ApplicationRecord[];
  open: boolean;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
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
    if (!query) return applications;
    const q = query.toLowerCase();
    return applications.filter((a) => `${a.jobTitle} ${a.company} ${a.confirmationCode}`.toLowerCase().includes(q));
  }, [applications, query]);

  const autoCount = applications.filter((a) => a.mode === 'auto').length;
  const avgMatch = applications.length > 0 ? Math.round(applications.reduce((n, a) => n + a.matchScore, 0) / applications.length) : 0;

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
          className="fixed inset-0 z-50 flex justify-end bg-[#1F2937]/20 backdrop-blur-[1px]"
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
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#E2E6EA]">
              <h2 className="font-display text-lg font-semibold text-[#1F2937]">Applications</h2>
              <div className="flex items-center gap-2">
                <button onClick={exportJson} className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E2E6EA] text-xs text-[#1F2937] hover:bg-[#F1F3F5]">
                  <Download size={11} /> JSON
                </button>
                <button onClick={exportCsv} className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E2E6EA] text-xs text-[#1F2937] hover:bg-[#F1F3F5]">
                  <Download size={11} /> CSV
                </button>
                <button onClick={onClose} className="p-1.5 text-[#5B6470] hover:text-[#1F2937]" title="Close (Esc)">
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 px-5 py-3 border-b border-[#E2E6EA]">
              {[
                { label: 'TOTAL APPLIED', value: applications.length, color: 'text-[#1F2937]' },
                { label: 'AUTO-APPLIED', value: autoCount, color: 'text-[#0066CC]' },
                { label: 'AVG MATCH', value: `${avgMatch}%`, color: 'text-[#10B981]' },
              ].map((s) => (
                <div key={s.label} className="text-center py-1">
                  <div className={`font-display text-lg font-bold tabular-nums ${s.color}`}>{s.value}</div>
                  <div className="font-mono text-[11px] tracking-widest text-[#5B6470]">{s.label}</div>
                </div>
              ))}
            </div>

            <div className="px-5 py-3 border-b border-[#E2E6EA]">
              <div className="relative">
                <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#5B6470]" />
                <input
                  className="w-full bg-[#F1F3F5] rounded-lg pl-8 pr-3 py-2 text-xs text-[#1F2937] outline-none focus:shadow-[0_0_0_2px_#0066CC]"
                  placeholder="Search applications…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-3 space-y-2">
              {filtered.length === 0 && (
                <div className="flex flex-col items-center gap-3 py-14 text-center">
                  <Inbox size={28} className="text-[#5B6470]" strokeWidth={1.5} />
                  <div className="text-sm text-[#5B6470]">
                    {applications.length === 0 ? 'No applications yet — run a market scan and apply to see them here.' : 'No applications match your search.'}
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
                        <div className="text-sm font-medium text-[#1F2937] truncate">{app.jobTitle}</div>
                        <div className="text-xs text-[#5B6470]">{app.company} · {app.source}</div>
                        <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                          <span className="px-1.5 py-0.5 rounded bg-emerald-400/15 text-[#10B981] text-[11px] font-mono">{app.confirmationCode}</span>
                          <span className={`px-1.5 py-0.5 rounded text-[11px] font-mono ${app.mode === 'auto' ? 'bg-[#EBF4FF] text-[#0066CC]' : 'bg-[#EBF4FF] text-[#0066CC]'}`}>
                            {app.mode.toUpperCase()}
                          </span>
                          <span className="text-[11px] font-mono text-[#5B6470] tabular-nums" title={rel.exact}>{rel.label}</span>
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span className="font-mono text-xs text-[#10B981] font-bold tabular-nums">{Math.round(app.matchScore)}%</span>
                        <button onClick={() => setExpandedId(expanded ? null : app.id)} className="text-[#5B6470] hover:text-[#1F2937]">
                          <RotatingChevron open={expanded} />
                        </button>
                      </div>
                    </div>
                    {expanded && (
                      <div className="mt-2 pt-2 border-t border-[#E2E6EA]">
                        <div className="font-mono text-[11px] tracking-widest text-[#5B6470] mb-1">TAILORED COVER NOTE</div>
                        <p className="text-xs text-[#5B6470] leading-relaxed whitespace-pre-wrap">{app.tailoredCoverNote || '—'}</p>
                        {app.applyUrl && (
                          <a href={app.applyUrl} target="_blank" rel="noreferrer" className="inline-block mt-2 text-[11px] text-[#0066CC] hover:text-[#0066CC]">
                            Open original posting ↗
                          </a>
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
