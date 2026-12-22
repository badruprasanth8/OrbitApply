import { motion } from 'framer-motion';
import { X, ShieldQuestion, CheckCircle2, Mail, HelpCircle } from 'lucide-react';
import type { InterviewPrepBrief } from '../lib/interviewPrep';

export function InterviewPrepModal({ brief, onClose }: { brief: InterviewPrepBrief; onClose: () => void }) {
  return (
    <>
      <motion.button
        aria-label="Close interview prep"
        className="fixed inset-0 z-[60] bg-[#0F172A]/40 cursor-default"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
      />
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 12 }}
        transition={{ type: 'spring', stiffness: 320, damping: 30 }}
        className="fixed z-[61] inset-x-0 top-[5vh] mx-auto w-[min(720px,calc(100vw-48px))] max-h-[88vh] overflow-y-auto rounded-lg bg-white shadow-2xl"
        data-testid="interview-prep-modal"
      >
        <div className="sticky top-0 z-10 flex items-center gap-2 px-5 py-3.5 bg-white border-b border-[#E2E8F0]">
          <div className="flex-1 min-w-0">
            <div className="text-sm font-bold text-[#0F172A]">Interview Prep — {brief.jobTitle}</div>
            <div className="text-[11px] text-[#475569]">{brief.company} · built from your verified Knowledge Graph · zero fabrication</div>
          </div>
          <button onClick={onClose} className="w-8 h-8 rounded-md text-[#475569] hover:bg-[#F1F3F5] flex items-center justify-center">
            <X size={15} />
          </button>
        </div>

        <div className="px-5 py-4 space-y-5">
          {/* Honest gap defense */}
          <section>
            <div className="flex items-center gap-1.5 mb-2">
              <ShieldQuestion size={13} className="text-[#EF4444]" />
              <span className="text-xs font-semibold text-[#0F172A]">Defending your honest gaps</span>
              <span className="text-[10px] text-[#475569]">skills the role requires that your graph does not verify</span>
            </div>
            {brief.gapDefense.length === 0 ? (
              <div className="text-[11px] text-[#047857] bg-[#ECFDF5] rounded-md px-3 py-2">No gaps for this role — your verified skills cover every requirement. Lead with confidence.</div>
            ) : (
              <div className="space-y-2">
                {brief.gapDefense.map((g) => (
                  <div key={g.gapSkill} className="rounded-md border border-[#EF4444]/25 bg-[#FEF2F2]/40 px-3 py-2.5" data-testid={`gap-defense-${g.gapSkill.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-[#FEF2F2] text-[#BE123C]">{g.gapSkill} gap</span>
                    </div>
                    <div className="text-[11px] text-[#0F172A] mt-1.5 leading-snug">{g.defense}</div>
                    {g.adjacentMetric && (
                      <div className="text-[10px] text-[#047857] mt-1 leading-snug">
                        <span className="font-semibold">Adjacent verified metric:</span> {g.adjacentMetric}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Verified strengths */}
          <section>
            <div className="flex items-center gap-1.5 mb-2">
              <CheckCircle2 size={13} className="text-[#10B981]" />
              <span className="text-xs font-semibold text-[#0F172A]">Lead with verified strengths</span>
            </div>
            <div className="space-y-1.5">
              {brief.verifiedStrengths.length === 0 && <div className="text-[11px] text-[#475569]">No direct skill overlap detected — prepare with your general project metrics.</div>}
              {brief.verifiedStrengths.map((s) => (
                <div key={s.skill} className="flex items-start gap-2 text-[11px]">
                  <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-[#ECFDF5] text-[#047857] shrink-0 mt-px">{s.skill} ✓</span>
                  <span className="text-[#475569] leading-snug">{s.evidence ?? 'Verified in your knowledge graph — pair it with a concrete project story'}</span>
                </div>
              ))}
            </div>
          </section>

          {/* Questions to expect */}
          <section>
            <div className="flex items-center gap-1.5 mb-2">
              <HelpCircle size={13} className="text-[#0052CC]" />
              <span className="text-xs font-semibold text-[#0F172A]">Questions to expect</span>
            </div>
            <ul className="space-y-1.5">
              {brief.questionsToExpect.map((q, i) => (
                <li key={i} className="text-[11px] text-[#0F172A] leading-snug flex gap-2">
                  <span className="text-[#0052CC] font-mono shrink-0">{i + 1}.</span> {q}
                </li>
              ))}
            </ul>
          </section>

          {/* Recruiter outreach note */}
          <section>
            <div className="flex items-center gap-1.5 mb-2">
              <Mail size={13} className="text-[#0052CC]" />
              <span className="text-xs font-semibold text-[#0F172A]">Recruiter outreach note</span>
              <span className="text-[10px] text-[#475569]">referral brief — ready to paste</span>
            </div>
            <div className="rounded-md bg-[#F1F3F5] px-3 py-2.5 text-[11px] text-[#0F172A] leading-relaxed whitespace-pre-wrap" data-testid="recruiter-note">{brief.recruiterNote}</div>
          </section>
        </div>
      </motion.div>
    </>
  );
}
