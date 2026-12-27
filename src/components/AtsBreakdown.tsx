import { useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, CheckCircle2, AlertTriangle, XCircle, Wand2, Columns2 } from 'lucide-react';
import type { ResumeProfile, ResumeDesignConfig } from '../types';
import { computeAtsBreakdown, type AtsCheckStatus } from '../lib/atsBreakdown';

/** soft status dot — green 80+, amber 60–79, red <60 */
const bandColor = (score: number) => (score >= 80 ? '#10B981' : score >= 60 ? '#D97706' : '#E11D48');
const bandBg = (score: number) => (score >= 80 ? 'bg-[#ECFDF5]' : score >= 60 ? 'bg-[#FFFBEB]' : 'bg-[#FEF2F2]');
const bandText = (score: number) => (score >= 80 ? 'text-[#047857]' : score >= 60 ? 'text-[#B45309]' : 'text-[#BE123C]');

const CHECK_ICON: Record<AtsCheckStatus, { Icon: typeof CheckCircle2; cls: string }> = {
  pass: { Icon: CheckCircle2, cls: 'text-[#10B981]' },
  warn: { Icon: AlertTriangle, cls: 'text-[#D97706]' },
  fail: { Icon: XCircle, cls: 'text-[#E11D48]' },
};

/** Compact score pill — the only ATS surface on cards & the preview bar. */
export function AtsScorePill({ score, onClick, testId }: { score: number; onClick?: () => void; testId?: string }) {
  const c = bandColor(score);
  return (
    <button
      data-testid={testId ?? 'ats-score-pill'}
      onClick={(e) => { e.stopPropagation(); onClick?.(); }}
      className={`flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold tabular-nums ${bandBg(score)} ${bandText(score)} ${onClick ? 'hover:brightness-[0.96] cursor-pointer' : 'cursor-default'} transition-all`}
      title="ATS readability — click for the check-by-check breakdown"
    >
      <span className="w-1.5 h-1.5 rounded-full" style={{ background: c }} />
      ATS {score}
    </button>
  );
}

/** Slide-over drawer: overall score, verdict, measured check-by-check
 *  breakdown, and one-click fixes where the app already has them. */
export function AtsBreakdownDrawer({
  open,
  onClose,
  profile,
  design,
  pageCount,
  onAutoFit,
  onSwitchToSingleColumn,
}: {
  open: boolean;
  onClose: () => void;
  profile: ResumeProfile;
  design: ResumeDesignConfig;
  /** real packed page count when the caller has one (preview) — else estimated */
  pageCount?: number;
  onAutoFit?: () => void;
  onSwitchToSingleColumn?: () => void;
}) {
  const data = useMemo(
    () => (open ? computeAtsBreakdown(profile, design, pageCount) : null),
    [open, profile, design, pageCount]
  );

  return (
    <AnimatePresence>
      {open && data && (
        <>
          <motion.button
            aria-label="Close ATS breakdown"
            className="fixed inset-0 z-[70] bg-[#0F172A]/30 cursor-default"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.aside
            data-testid="ats-breakdown-drawer"
            initial={{ x: 380 }}
            animate={{ x: 0 }}
            exit={{ x: 380 }}
            transition={{ type: 'spring', stiffness: 340, damping: 34 }}
            className="fixed right-0 top-0 bottom-0 z-[71] w-[min(380px,calc(100vw-32px))] bg-white shadow-2xl flex flex-col"
          >
            {/* header */}
            <div className="flex items-start gap-3 px-5 pt-5 pb-4 border-b border-[#E2E8F0]">
              <div className="flex-1 min-w-0">
                <div className="font-mono text-[10px] tracking-widest text-[#64748B] uppercase">ATS Readability</div>
                <div className="mt-1.5 flex items-baseline gap-2">
                  <span className="text-[34px] leading-none font-bold tabular-nums text-[#1E293B]">{data.score}</span>
                  <span className={`flex items-center gap-1.5 text-[11px] font-medium ${bandText(data.score)}`}>
                    <span className="w-1.5 h-1.5 rounded-full" style={{ background: bandColor(data.score) }} />
                    {data.score >= 80 ? 'Strong' : data.score >= 60 ? 'Fair' : 'At risk'}
                  </span>
                </div>
                <p className="mt-2 text-[12px] leading-snug text-[#64748B]">{data.verdict}</p>
              </div>
              <button onClick={onClose} className="w-8 h-8 rounded-md text-[#64748B] hover:bg-[#F1F3F5] flex items-center justify-center shrink-0">
                <X size={15} />
              </button>
            </div>

            {/* checks */}
            <div className="flex-1 overflow-y-auto px-5 py-4">
              <div className="font-mono text-[10px] tracking-widest text-[#64748B] uppercase mb-2.5">Checks</div>
              <ul className="divide-y divide-[#F1F3F5]">
                {data.checks.map((chk) => {
                  const { Icon, cls } = CHECK_ICON[chk.status];
                  return (
                    <li key={chk.id} data-testid={`ats-check-${chk.id}`} className="py-3 flex gap-2.5">
                      <Icon size={15} className={`${cls} shrink-0 mt-0.5`} strokeWidth={2} />
                      <div className="flex-1 min-w-0">
                        <div className="text-[12px] font-semibold text-[#1E293B]">{chk.label}</div>
                        <div className="mt-0.5 text-[11px] leading-snug text-[#64748B] tabular-nums">{chk.detail}</div>
                        {chk.fixId === 'auto-fit' && onAutoFit && (
                          <button
                            data-testid="ats-fix-auto-fit"
                            onClick={() => { onAutoFit(); }}
                            className="mt-2 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FFFBEB] text-[11px] font-medium text-[#B45309] hover:brightness-[0.96] transition-all"
                          >
                            <Wand2 size={11} /> Auto-Fit 1 Page
                          </button>
                        )}
                        {chk.fixId === 'single-column' && onSwitchToSingleColumn && (
                          <button
                            data-testid="ats-fix-single-column"
                            onClick={() => { onSwitchToSingleColumn(); }}
                            className="mt-2 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#EBF4FF] text-[11px] font-medium text-[#0052CC] hover:brightness-[0.96] transition-all"
                          >
                            <Columns2 size={11} /> Switch to Single Column
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>

              {/* prioritized improvement plan — evidence-bound actions */}
              {data.improvements.length > 0 && (
                <div className="mt-5" data-testid="ats-improvements">
                  <div className="flex items-center gap-2 mb-2.5">
                    <span className="font-mono text-[10px] tracking-widest text-[#64748B] uppercase">Improvement plan</span>
                    <span className="text-[10px] font-mono text-[#94A3B8]">{data.improvements.length} action{data.improvements.length === 1 ? '' : 's'} · highest impact first</span>
                  </div>
                  <ul className="space-y-2">
                    {data.improvements.map((imp) => (
                      <li
                        key={imp.id}
                        data-testid={`ats-improvement-${imp.id}`}
                        className={`rounded-md border px-3 py-2.5 ${
                          imp.priority === 'high'
                            ? 'border-[#FECDD3] bg-[#FFF7F7]'
                            : imp.priority === 'medium'
                              ? 'border-[#FDE68A]/60 bg-[#FFFDF5]'
                              : 'border-[#E2E8F0] bg-[#FAFBFC]'
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          <span className={`text-[9px] font-mono font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${
                            imp.priority === 'high'
                              ? 'bg-[#FEF2F2] text-[#BE123C]'
                              : imp.priority === 'medium'
                                ? 'bg-[#FFFBEB] text-[#B45309]'
                                : 'bg-[#F1F3F5] text-[#64748B]'
                          }`}>{imp.priority}</span>
                          <span className="text-[10px] font-mono text-[#94A3B8] truncate">{imp.evidence}</span>
                        </div>
                        <div className="mt-1 text-[11.5px] leading-snug text-[#1E293B] font-medium">{imp.action}</div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* keyword evidence detail */}
              {data.keywordCoverage && data.keywordCoverage.listed > 0 && (
                <div className="mt-5" data-testid="ats-keyword-coverage">
                  <div className="font-mono text-[10px] tracking-widest text-[#64748B] uppercase mb-2">Keyword evidence</div>
                  <div className="rounded-md border border-[#E2E8F0] px-3 py-2.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#475569]">Skills evidenced in bullets/summary</span>
                      <span className="font-mono font-semibold text-[#1E293B] tabular-nums">{data.keywordCoverage.evidenced}/{data.keywordCoverage.listed}</span>
                    </div>
                    <div className="mt-1.5 h-1.5 rounded-full bg-[#F1F3F5] overflow-hidden">
                      <div
                        className="h-full bg-[#0052CC] transition-all"
                        style={{ width: `${Math.round((data.keywordCoverage.evidenced / data.keywordCoverage.listed) * 100)}%` }}
                      />
                    </div>
                    {data.keywordCoverage.unevidenced.length > 0 && (
                      <div className="mt-2 text-[10.5px] leading-relaxed text-[#64748B]">
                        Not yet evidenced: <span className="text-[#B45309]">{data.keywordCoverage.unevidenced.slice(0, 6).join(', ')}{data.keywordCoverage.unevidenced.length > 6 ? ` +${data.keywordCoverage.unevidenced.length - 6} more` : ''}</span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* footer */}
            <div className="px-5 py-3 border-t border-[#E2E8F0]">
              <p className="text-[10px] leading-snug text-[#94A3B8]">
                Scores are computed from your real profile — no simulated results. Icons in the contact bar are decorative; all contact text stays selectable for parsers.
              </p>
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
