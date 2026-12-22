import { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, ExternalLink, Wand2, Plus, RotateCw } from 'lucide-react';
import type { JobListing, ResumeProfile } from '../../types';
import { generateTailoredCoverNote } from '../../wasm/engine';
import { formatRelativeDate, formatSalaryRange } from '../../lib/format';
import { generateCoverLetter, generateRecruiterNote } from './marketTypes';

function MatchRing({ score, size = 64 }: { score: number; size?: number }) {
  const color = score >= 75 ? '#10B981' : score >= 55 ? '#0052CC' : score >= 40 ? '#D97706' : '#475569';
  const r = 17;
  const circ = 2 * Math.PI * r;
  const scale = size / 48;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r * scale} stroke="#F0EDE7" strokeWidth={4 * scale} fill="none" />
        <circle cx={size / 2} cy={size / 2} r={r * scale} stroke={color} strokeWidth={4 * scale} fill="none" strokeLinecap="round" strokeDasharray={circ * scale} strokeDashoffset={circ * scale * (1 - score / 100)} className="transition-all duration-500" />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">
        <span className="font-mono text-sm font-bold tabular-nums" style={{ color }}>{Math.round(score)}</span>
      </div>
    </div>
  );
}

export function JobInspectorDrawer({
  job,
  profile,
  onClose,
  onUpdateJob,
  onAddToQueue,
  onTailorResume,
  notify,
}: {
  job: JobListing | null;
  profile: ResumeProfile;
  onClose: () => void;
  onUpdateJob: (job: JobListing) => void;
  onAddToQueue: (job: JobListing) => void;
  onTailorResume: (job: JobListing) => void;
  notify: (msg: string) => void;
}) {
  const [tab, setTab] = useState<'cover' | 'recruiter'>('cover');
  const [coverDraft, setCoverDraft] = useState('');
  const [noteDraft, setNoteDraft] = useState('');

  useEffect(() => {
    if (job) {
      setCoverDraft(job.tailoredCoverNote?.trim() || generateTailoredCoverNote(profile, job));
      setNoteDraft(generateRecruiterNote(profile, job));
      setTab('cover');
    }
  }, [job?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const rel = useMemo(() => (job ? formatRelativeDate(job.postedAt) : null), [job]);

  const persistCover = (value: string) => {
    setCoverDraft(value);
    if (job) onUpdateJob({ ...job, tailoredCoverNote: value });
  };

  return (
    <AnimatePresence>
      {job && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-40 bg-[#0F172A]/20 backdrop-blur-[2px]"
            onClick={onClose}
          />
          <motion.aside
            initial={{ x: 440, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 440, opacity: 0 }}
            transition={{ type: 'spring', damping: 30, stiffness: 300 }}
            className="fixed right-0 top-0 bottom-0 z-50 w-[420px] max-w-[94vw] bg-white rounded-l-2xl shadow-[0_24px_64px_-16px_rgba(16,24,40,0.25)] flex flex-col overflow-hidden"
          >
            {/* header */}
            <div className="px-5 pt-5 pb-4 border-b border-[#EAE6DF]">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-1.5 py-0.5 rounded bg-[#F1F3F5] text-[11px] font-mono text-[#475569]">{job.source}</span>
                    {job.dataOrigin === 'live-api' && (
                      <span className="px-1.5 py-0.5 rounded bg-[#EBF4FF] text-[11px] font-mono text-[#0052CC]">LIVE API</span>
                    )}
                    {rel && <span className="text-[11px] font-mono text-[#475569] tabular-nums" title={rel.exact}>{rel.label}</span>}
                  </div>
                  <h2 className="font-display text-lg font-bold text-[#0F172A] mt-2 leading-snug">{job.title}</h2>
                  <div className="text-xs text-[#475569] mt-1">
                    {job.company} · {job.location} {job.remote && <span className="text-[#10B981]">· Remote</span>}
                  </div>
                  <div className="font-mono text-xs text-[#D97706] tabular-nums mt-1">
                    {formatSalaryRange(job.salaryMin, job.salaryMax, job.salaryLabel)}
                  </div>
                </div>
                <div className="flex flex-col items-center gap-1">
                  <MatchRing score={job.matchScore} />
                  <button onClick={onClose} className="p-1.5 rounded-lg text-[#475569] hover:bg-[#F1F3F5] hover:text-[#0F172A]" title="Close">
                    <X size={14} />
                  </button>
                </div>
              </div>
            </div>

            {/* scrollable body */}
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              {/* skills */}
              <div>
                <div className="font-mono text-[11px] tracking-widest text-[#475569] mb-2">VERIFIED SKILL MATCHES</div>
                <div className="flex flex-wrap gap-1.5">
                  {job.matchedSkills.map((s) => (
                    <span key={s} className="px-2 py-1 rounded-full bg-[#ECFDF5] text-[#10B981] text-[11px] font-medium">{s}</span>
                  ))}
                  {job.matchedSkills.length === 0 && <span className="text-[11px] text-[#475569]">No direct matches detected.</span>}
                </div>
                {job.missingSkills.length > 0 && (
                  <>
                    <div className="font-mono text-[11px] tracking-widest text-[#475569] mt-3 mb-2">GAP SKILLS</div>
                    <div className="flex flex-wrap gap-1.5">
                      {job.missingSkills.map((s) => (
                        <span key={s} className="px-2 py-1 rounded-full bg-[#FFF1F2] text-[#BE123C] text-[11px] font-medium">{s}</span>
                      ))}
                    </div>
                  </>
                )}
              </div>

              {/* description */}
              <div className="rounded-md bg-[#F1F3F5] p-3">
                <div className="font-mono text-[11px] tracking-widest text-[#475569] mb-1.5">ROLE DESCRIPTION</div>
                <p className="text-xs text-[#475569] leading-relaxed max-h-32 overflow-y-auto whitespace-pre-wrap">{job.description || 'No description available.'}</p>
              </div>

              {/* tabs */}
              <div>
                <div className="flex rounded-full bg-[#F1F3F5] p-1 w-fit">
                  {(['cover', 'recruiter'] as const).map((t) => (
                    <button
                      key={t}
                      onClick={() => setTab(t)}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-all ${
                        tab === t ? 'bg-white text-[#0F172A] shadow-[0_1px_3px_rgba(16,24,40,0.10)]' : 'text-[#475569] hover:text-[#0F172A]'
                      }`}
                    >
                      {t === 'cover' ? 'Cover Letter' : 'Recruiter Note'}
                    </button>
                  ))}
                </div>

                {tab === 'cover' && (
                  <div className="mt-3">
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="font-mono text-[11px] text-[#475569] tabular-nums">{coverDraft.length} chars</span>
                      <button
                        onClick={() => { persistCover(generateCoverLetter(profile, job)); notify('Cover letter regenerated from profile data'); }}
                        className="flex items-center gap-1 text-[11px] text-[#0052CC] hover:text-[#5B21B6]"
                      >
                        <RotateCw size={10} /> Regenerate full letter
                      </button>
                    </div>
                    <textarea
                      className="w-full bg-[#F1F3F5] rounded-md px-3.5 py-3 text-xs text-[#0F172A] leading-relaxed outline-none transition-all duration-150 focus:bg-white focus:shadow-[0_0_0_2px_#0052CC] h-64 resize-none border-0"
                      value={coverDraft}
                      onChange={(e) => persistCover(e.target.value)}
                    />
                  </div>
                )}

                {tab === 'recruiter' && (
                  <div className="mt-3">
                    <div className="flex items-center justify-between mb-1.5">
                      <span className={`font-mono text-[11px] tabular-nums ${noteDraft.length > 300 ? 'text-[#BE123C]' : 'text-[#475569]'}`}>
                        {noteDraft.length}/300 chars
                      </span>
                      <button
                        onClick={() => { setNoteDraft(generateRecruiterNote(profile, job)); notify('Recruiter note regenerated'); }}
                        className="flex items-center gap-1 text-[11px] text-[#0052CC] hover:text-[#5B21B6]"
                      >
                        <RotateCw size={10} /> Regenerate
                      </button>
                    </div>
                    <textarea
                      className="w-full bg-[#F1F3F5] rounded-md px-3.5 py-3 text-xs text-[#0F172A] leading-relaxed outline-none transition-all duration-150 focus:bg-white focus:shadow-[0_0_0_2px_#0052CC] h-32 resize-none border-0"
                      value={noteDraft}
                      maxLength={320}
                      onChange={(e) => setNoteDraft(e.target.value)}
                    />
                  </div>
                )}
              </div>
            </div>

            {/* footer actions */}
            <div className="px-5 py-4 border-t border-[#EAE6DF] space-y-2">
              <div className="flex gap-2">
                <button
                  onClick={() => { onTailorResume(job); }}
                  className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-full bg-[#0F172A] text-white text-xs font-semibold hover:bg-[#0F172A]/90 transition-colors"
                >
                  <Wand2 size={13} /> Tailor Resume for this Job
                </button>
                <button
                  onClick={() => { onAddToQueue(job); onClose(); }}
                  disabled={job.status === 'queued' || job.status === 'applied'}
                  className="flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full bg-[#EBF4FF] text-[#0052CC] text-xs font-semibold hover:bg-[#D8EBFF] transition-colors disabled:opacity-40"
                >
                  <Plus size={13} /> {job.status === 'queued' ? 'In Queue' : job.status === 'applied' ? 'Applied' : 'Add to Queue'}
                </button>
              </div>
              <button
                onClick={() => window.open(job.url, '_blank', 'noopener')}
                className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-full text-xs text-[#475569] hover:bg-[#F1F3F5] transition-colors"
              >
                <ExternalLink size={12} /> Open original posting
              </button>
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
