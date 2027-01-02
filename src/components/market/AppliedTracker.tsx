import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Clock, GraduationCap } from 'lucide-react';
import type { ApplicationRecord, JobListing, ResumeProfile } from '../../types';
import { buildInterviewPrep, type InterviewPrepBrief } from '../../lib/interviewPrep';
import { InterviewPrepModal } from '../InterviewPrepModal';
import { AnimatePresence } from 'framer-motion';
import { isLikelyDelisted } from '../../lib/delisting';
import { TrackScene } from '../EmptyStateScene';
import { CelebrationBurst } from '../CelebrationBurst';
import {
  PIPELINE_STAGES,
  loadStageOverrides,
  persistStageOverrides,
  persistScoreSnapshot,
  type PipelineCard,
  type PipelineStage,
} from './marketTypes';

function stageIndex(stage: PipelineStage): number {
  return PIPELINE_STAGES.findIndex((s) => s.key === stage);
}

export function AppliedTracker({
  applications,
  jobs,
  activeProfileName,
  notify,
  profile,
}: {
  applications: ApplicationRecord[];
  jobs: JobListing[];
  activeProfileName: string;
  notify: (msg: string) => void;
  profile?: ResumeProfile;
}) {
  const [overrides, setOverrides] = useState<Record<string, PipelineStage>>(() => loadStageOverrides());
  const [prepBrief, setPrepBrief] = useState<InterviewPrepBrief | null>(null);

  // ghost flags (#436): postings proven dead at the source during scan-time
  // revalidation. durable in localStorage because the fact outlives the
  // toast; refreshed live via the custom event so a scan mid-session flags
  // cards without a reload.
  const [deadPostings, setDeadPostings] = useState<Record<string, number>>(() => {
    try { return JSON.parse(localStorage.getItem('orbit-dead-postings') ?? '{}'); } catch { return {}; }
  });
  useEffect(() => {
    const refresh = () => {
      try { setDeadPostings(JSON.parse(localStorage.getItem('orbit-dead-postings') ?? '{}')); } catch { /* corrupted — ignore */ }
    };
    window.addEventListener('orbit-dead-postings-updated', refresh);
    return () => window.removeEventListener('orbit-dead-postings-updated', refresh);
  }, []);

  const openPrep = (card: PipelineCard) => {
    if (!profile) {
      notify('Profile unavailable — interview prep needs your Knowledge Graph');
      return;
    }
    const linked = card.job ?? jobs.find((j) => j.id === card.jobId);
    const synth: JobListing =
      linked ??
      ({
        id: card.jobId,
        title: card.title,
        company: card.company,
        location: '',
        remote: false,
        salaryLabel: '',
        source: card.source as JobListing['source'],
        dataOrigin: 'market-index',
        url: card.application?.applyUrl ?? '',
        postedAt: card.timestamp,
        description: '',
        requiredSkills: [],
        matchScore: card.matchScore,
        matchedSkills: [],
        missingSkills: [],
        status: 'applied',
      } as JobListing);
    setPrepBrief(buildInterviewPrep(profile, synth));
  };

  const cards = useMemo<PipelineCard[]>(() => {
    const out: PipelineCard[] = [];
    const appJobIds = new Set(applications.map((a) => a.jobId));

    // Queued jobs that have not yet been applied to
    for (const job of jobs) {
      if (job.status === 'queued' && !appJobIds.has(job.id)) {
        out.push({
          id: `job-${job.id}`,
          jobId: job.id,
          title: job.title,
          company: job.company,
          source: job.source,
          matchScore: job.matchScore,
          timestamp: job.postedAt,
          profileVersion: activeProfileName,
          stage: 'queued',
          job,
        });
      }
    }

    for (const app of applications) {
      const base: PipelineStage = app.status === 'queued' ? 'queued' : 'applied';
      out.push({
        id: app.id,
        jobId: app.jobId,
        title: app.jobTitle,
        company: app.company,
        source: app.source,
        matchScore: app.matchScore,
        timestamp: app.appliedAt,
        profileVersion: activeProfileName,
        stage: base,
        application: app,
      });
    }

    return out.map((c) => ({ ...c, stage: overrides[c.application?.id ?? c.id] ?? c.stage }));
  }, [applications, jobs, overrides, activeProfileName]);

  // Warmth beat (#511): the FIRST time a card reaches interviewing or offer
  // in this browser, celebrate — these are the moments the whole product
  // exists for. localStorage-gated so it fires once ever, not per move.
  const [celebrating, setCelebrating] = useState<string | null>(null);
  const celebrateOnce = (key: string, label: string) => {
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, '1');
    } catch { /* storage unavailable — celebrate anyway */ }
    setCelebrating(label);
  };

  const advance = (card: PipelineCard) => {
    const idx = stageIndex(card.stage);
    if (idx >= PIPELINE_STAGES.length - 1) return;
    const next = PIPELINE_STAGES[idx + 1].key;
    const key = card.application?.id ?? card.id;
    persistScoreSnapshot(key, card.matchScore);
    const updated = { ...loadStageOverrides(), [key]: next };
    if (!persistStageOverrides(updated)) {
      notify('Browser storage rejected the write — this move is not saved.');
      return;
    }
    setOverrides(updated);
    notify(`${card.title} @ ${card.company} → ${PIPELINE_STAGES[idx + 1].label}`);
    if (next === 'interviewing') celebrateOnce('rs-celebrated-first-interview', `First interview — ${card.company} wants to talk`);
    if (next === 'offer') celebrateOnce('rs-celebrated-first-offer', `Offer from ${card.company} — this is what it was all for`);
  };

  const retreat = (card: PipelineCard) => {
    const idx = stageIndex(card.stage);
    if (idx <= 0) return;
    const prev = PIPELINE_STAGES[idx - 1].key;
    const key = card.application?.id ?? card.id;
    persistScoreSnapshot(key, card.matchScore);
    const updated = { ...loadStageOverrides(), [key]: prev };
    if (!persistStageOverrides(updated)) {
      notify('Browser storage rejected the write — this move is not saved.');
      return;
    }
    setOverrides(updated);
    notify(`${card.title} @ ${card.company} → ${PIPELINE_STAGES[idx - 1].label}`);
  };

  // outcomes are recorded, not advanced into — rejection and ghosting data
  // is the raw material pattern learning (#214) mines. capture first.
  const recordOutcome = (card: PipelineCard, outcome: 'rejected' | 'ghosted') => {
    // key stability: a job-card id is scan-ephemeral — a rescan that drops the
    // listing orphans the outcome. the application record id survives because
    // the application itself is the durable truth the outcome belongs to.
    const key = card.application?.id ?? card.id;
    // merge against live storage, not the render-time snapshot — a second
    // tab's outcomes must survive this write.
    const snapshotSaved = persistScoreSnapshot(key, card.matchScore);
    const updated = { ...loadStageOverrides(), [key]: outcome };
    const persisted = persistStageOverrides(updated);
    if (!persisted) {
      notify('Browser storage rejected the write — this outcome is not saved. Free up storage or export your data first.');
      return;
    }
    setOverrides(updated);
    notify((outcome === 'rejected'
      ? `Recorded — ${card.title} @ ${card.company} rejected. Outcome data is how the pattern learning layer will warn you earlier next time.`
      : `Recorded — ${card.title} @ ${card.company} went silent. Honest data beats false hope.`)
      + (snapshotSaved ? '' : ' Warning: the fit-score snapshot failed to save — pattern evidence for this outcome may degrade.'));
  };

  return (
    <>
      <AnimatePresence>{prepBrief && <InterviewPrepModal brief={prepBrief} onClose={() => setPrepBrief(null)} />}</AnimatePresence>
      {celebrating && <CelebrationBurst label={celebrating} onDone={() => setCelebrating(null)} />}
      <div className="grid grid-cols-1 md:grid-cols-2 min-[1400px]:grid-cols-4 gap-4">
      {PIPELINE_STAGES.map((stage) => {
        const stageCards = cards.filter((c) => c.stage === stage.key && c.stage !== 'rejected' && c.stage !== 'ghosted');
        return (
          <div key={stage.key} className="min-w-0">
            <div className="flex items-center justify-between px-1 mb-3">
              <h3 className="font-display text-sm font-semibold text-[#0F172A]">{stage.label}</h3>
              <span className="font-mono text-[11px] text-[#475569] tabular-nums">{stageCards.length}</span>
            </div>
            <div className="space-y-2.5">
              {stageCards.length === 0 && (
                <div className="rounded-md border border-dashed border-[#EAE6DF] bg-[#F1F3F5]/50 px-4 py-6 text-center">
                  <TrackScene />
                  <div className="text-xs font-medium text-[#0F172A] mt-1">Nothing here yet</div>
                  <div className="text-[11px] text-[#475569] mt-0.5">Applications land in this stage as your pipeline moves</div>
                </div>
              )}
              {stageCards.map((card, i) => {
                const canAdvance = stageIndex(card.stage) < PIPELINE_STAGES.length - 1;
                return (
                  <motion.div
                    key={card.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: Math.min(i * 0.04, 0.3), duration: 0.22 }}
                    className="rounded-lg bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04),0_8px_24px_-4px_rgba(16,24,40,0.05)]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-[#0F172A] leading-snug">{card.title}</div>
                        <div className="text-[11px] text-[#475569] mt-0.5 truncate">{card.company}</div>
                      </div>
                      <span className="flex items-center shrink-0">
                        {stageIndex(card.stage) > 0 && (
                          <button
                            onClick={() => retreat(card)}
                            className="p-1.5 rounded-full bg-[#F1F3F5] text-[#475569] hover:bg-[#E2E8F0] transition-colors"
                            title={`Move back to ${PIPELINE_STAGES[stageIndex(card.stage) - 1].label}`}
                          >
                            <ChevronLeft size={12} />
                          </button>
                        )}
                        {canAdvance && (
                          <button
                            onClick={() => advance(card)}
                            className="p-1.5 rounded-full bg-[#EBF4FF] text-[#0052CC] hover:bg-[#D8EBFF] transition-colors"
                            title={`Move to ${PIPELINE_STAGES[stageIndex(card.stage) + 1].label}`}
                          >
                            <ChevronRight size={12} />
                          </button>
                        )}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 mt-2.5 flex-wrap">
                      <span className="px-1.5 py-0.5 rounded bg-[#F1F3F5] text-[11px] font-mono text-[#475569]">{card.source}</span>
                      {(() => {
                        const url = card.application?.applyUrl ?? card.job?.url ?? '';
                        return url && deadPostings[url] ? (
                          <span
                            data-testid="closed-at-source-chip"
                            className="px-1.5 py-0.5 rounded bg-[#FEE2E2] text-[10px] font-medium text-[#B91C1C]"
                            title="Confirmed closed at the source — the employer's own ATS returned a definitive not-found for this requisition. Employers often repost the same role under a new id: check the careers page before writing this off."
                          >
                            closed at source
                          </span>
                        ) : null;
                      })()}
                      {isLikelyDelisted(card.jobId) && (
                        <span
                          className="px-1.5 py-0.5 rounded bg-[#FEF3C7] text-[10px] font-medium text-[#B45309]"
                          title="This posting has not appeared in 2+ consecutive scans whose sources still return inventory — most likely filled or closed. Honest closure beats false hope: record the outcome and redirect the energy."
                        >
                          no longer listed
                        </span>
                      )}
                      {typeof card.matchScore === 'number' && !Number.isNaN(card.matchScore) && card.matchScore > 0 ? (
                        <span className="font-mono text-[11px] font-bold tabular-nums text-[#0052CC]">{Math.round(card.matchScore)}%</span>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-1.5 mt-2 text-[11px] text-[#475569]">
                      <Clock size={10} className="shrink-0" />
                      <span className="font-mono tabular-nums truncate">
                        {Number.isNaN(Date.parse(card.timestamp)) ? 'date unknown' : new Date(card.timestamp).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                      </span>
                      <span className="truncate">· {card.profileVersion}</span>
                    </div>
                    {card.application && (
                      <div className="mt-2 font-mono text-[11px] text-[#10B981] truncate" title={card.application.confirmationCode}>
                        {card.application.confirmationCode}
                      </div>
                    )}
                    {(card.stage === 'applied' || card.stage === 'interviewing') && (
                      <div className="mt-1.5 flex items-center gap-2">
                        <button
                          onClick={() => recordOutcome(card, 'rejected')}
                          className="text-[10px] text-[#94A3B8] hover:text-[#B91C1C] font-medium"
                          title="Record a rejection — honest outcome data is what pattern learning mines"
                        >
                          mark rejected
                        </button>
                        <button
                          onClick={() => recordOutcome(card, 'ghosted')}
                          className="text-[10px] text-[#94A3B8] hover:text-[#B45309] font-medium"
                          title="Record ghosting — silence is data too"
                        >
                          mark ghosted
                        </button>
                      </div>
                    )}
                    {card.application && profile && (
                      <button
                        data-testid={`prep-interview-${card.id}`}
                        onClick={() => openPrep(card)}
                        className={card.stage === 'interviewing'
                          ? 'mt-2 flex items-center gap-1 px-2 py-1 rounded-md bg-[#0052CC] text-white text-[10px] font-semibold shadow-[0_1px_3px_rgba(0,102,204,0.35)] hover:bg-[#0747A6] transition-colors'
                          : 'mt-2 flex items-center gap-1 px-2 py-1 rounded-md border border-[#0052CC] text-[#0052CC] bg-white text-[10px] font-medium hover:bg-[#EBF4FF] transition-colors'}
                        title="Generate interview prep brief — honest gap defense + recruiter note"
                      >
                        <GraduationCap size={10} /> Prepare Interview
                      </button>
                    )}
                  </motion.div>
                );
              })}
            </div>
          </div>
        );
      })}
      </div>
      {(() => {
        const outcomes = cards.filter((c) => c.stage === 'rejected' || c.stage === 'ghosted');
        if (outcomes.length === 0) return null;
        const rejected = outcomes.filter((c) => c.stage === 'rejected').length;
        const ghosted = outcomes.length - rejected;
        // rejection-pattern learning (#214): the recurring scan-time gaps in
        // what died. honest arithmetic on the user's own outcomes — disclosed
        // as correlation, never causation, and only once the sample is more
        // than noise (3+ outcomes and a gap recurring at least twice).
        const gapCount = new Map<string, number>();
        let withGaps = 0;
        for (const c of outcomes) {
          // tracked applications don't carry the listing inline — join back
          // by jobId, or their gaps never reach the pattern report. and gaps
          // are counted in full: truncation before ranking silently drops
          // exactly the shared recurring skills the report exists to find.
          const missing = c.job?.missingSkills ?? jobs.find((j) => j.id === c.jobId)?.missingSkills ?? [];
          if (missing.length > 0) withGaps += 1;
          for (const s of missing) gapCount.set(s, (gapCount.get(s) ?? 0) + 1);
        }
        const topGaps = [...gapCount.entries()].sort((a, b) => b[1] - a[1]).filter(([, n]) => n >= 2).slice(0, 3);
        return (
          <div className="mt-4 rounded-md bg-[#F1F3F5] px-4 py-3">
            <div className="font-mono text-[11px] tracking-widest text-[#475569] mb-1.5">RECORDED OUTCOMES</div>
            <div className="text-xs text-[#475569]">
              {rejected > 0 && <span className="text-[#B91C1C] font-medium">{rejected} rejected</span>}
              {rejected > 0 && ghosted > 0 && ' · '}
              {ghosted > 0 && <span className="text-[#B45309] font-medium">{ghosted} ghosted</span>}
              {' — '}{outcomes.map((c) => c.company).filter((v, i, a) => a.indexOf(v) === i).slice(0, 5).join(', ')}
              {outcomes.length > 5 ? '…' : ''}
            </div>
            {outcomes.length >= 3 && topGaps.length > 0 ? (
              <div className="text-[11px] text-[#0F172A] mt-1.5">
                <span className="font-medium">Pattern in your outcomes:</span> {topGaps.map(([s, n]) => `${s} (${n}×)`).join(', ')} recurred as scan-time gaps in what died.
                Closing these — or filtering jobs that require them before applying — is the highest-leverage anti-rejection move.
                <span className="text-[#94A3B8]"> Correlation, not causation — small samples lie; this sharpens as outcomes accumulate.</span>
              </div>
            ) : (
              <div className="text-[11px] text-[#94A3B8] mt-1">
                honest outcome data is the raw material — as it accumulates, the pattern layer surfaces which scan-time gaps correlate with rejection for your profile.
              </div>
            )}
            {withGaps === 0 && outcomes.length >= 3 && (
              <div className="text-[11px] text-[#94A3B8] mt-1">no scan-time gap data on these outcomes — deep-checked applications feed this layer.</div>
            )}
          </div>
        );
      })()}
    </>
  );
}
