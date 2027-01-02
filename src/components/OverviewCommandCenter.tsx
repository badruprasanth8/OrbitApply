import { useEffect, useMemo, useState } from 'react';
import { ShieldCheck, Target, Send, CalendarClock, Clock, ChevronRight, Check, Sparkles, X, AlertTriangle } from 'lucide-react';
import type { ApplicationRecord, ResumeProfile } from '../types';
import { computeFollowUpNudges, draftFollowUpNote, type FollowUpNudge } from '../lib/followUpNudges';
import { useHostedMode } from './HostedAccountMenu';
import { StatusDonut } from './AnalyticsDashboard';
import { classifyApplication, readStageOverrides } from '../lib/journey';

type WorkflowRow = {
  id: string;
  company?: string;
  jobTitle?: string;
  status?: string;
  archived?: boolean;
  jobUrl?: string;
};

type Props = {
  profile: ResumeProfile;
  profileName: string;
  applications: ApplicationRecord[];
  matchedJobCount: number;
  highFitCount: number;
  readinessPct: number;
  onFindRoles: () => void;
  onOpenApply: () => void;
  onOpenProfiles: () => void;
  onOpenActivity: () => void;
  emailConnected?: boolean;
  extensionConnected?: boolean;
  onConnectEmail?: () => void;
  onGetPlugin?: () => void;
  notify: (msg: string) => void;
};

/** Plain-English resume readiness tips — strictly derived from missing/weak slots. */
export function readinessTips(profile: ResumeProfile): string[] {
  const tips: string[] = [];
  const bullets = profile.experience.flatMap((e) => e.highlights ?? []);
  if (!profile.linkedInUrl?.trim()) tips.push('Add your LinkedIn URL — many recruiters cross-check it before replying.');
  const unquantified = bullets.filter((b) => !/\d/.test(b));
  if (unquantified.length > 0) tips.push(`${unquantified.length} of your experience bullets have no numbers — adding even one measurable result per role (team size, volume, %) typically lifts ATS alignment by 5-10 points.`);
  if (!profile.phone?.trim()) tips.push('Add a phone number with country code — several portals require it before submission.');
  if (!profile.summary?.trim()) tips.push('Write a 2-3 sentence professional summary naming your target role and years of experience.');
  if ((profile.skills?.length ?? 0) < 8) tips.push('List at least 8-10 concrete skills — ATS keyword matching depends on them.');
  if (!profile.location?.trim()) tips.push('Add your city/location so location filters rank you correctly.');
  if (tips.length === 0) tips.push('Your profile is in strong shape — keep metrics fresh as you complete new projects.');
  return tips.slice(0, 5);
}

function timeSavedMinutes(applications: ApplicationRecord[]): number {
  // conservative: tailored resume+cover (25min) + form fill (15min) per real application
  return applications.length * 40;
}

export function OverviewCommandCenter({
  profile,
  profileName,
  applications,
  matchedJobCount,
  highFitCount,
  readinessPct,
  onFindRoles,
  onOpenApply,
  onOpenProfiles,
  onOpenActivity,
  emailConnected,
  extensionConnected,
  onConnectEmail,
  onGetPlugin,
  notify,
}: Props) {
  const hosted = useHostedMode();
  const [tipsOpen, setTipsOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [workflows, setWorkflows] = useState<WorkflowRow[]>([]);
  const [draftingNudge, setDraftingNudge] = useState<FollowUpNudge | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/workflows')
      .then((r) => r.json())
      .then((json) => {
        if (!cancelled && Array.isArray(json?.workflows)) setWorkflows(json.workflows);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const nudges = useMemo(
    () =>
      computeFollowUpNudges(
        applications.map((a) => ({
          id: a.id,
          company: a.company,
          role: a.jobTitle,
          status: a.status,
          submittedAt: a.appliedAt,
        })),
      ),
    [applications],
  );

  const otpWaiting = workflows.filter((w) => (w.status ?? '') === 'waiting_for_otp' && !w.archived);
  const interviews = applications.filter((a) => (a.status as string) === 'interviewing').length;
  // stage truth lives in classifyApplication + the user's saved overrides —
  // the tracker records interviews/offers/rejections there, not on the
  // application record. rolling our own classification counted submitted
  // applications as applied forever and in-progress ones as already applied.
  const pulseMix = useMemo(() => {
    const overrides = readStageOverrides();
    const mix = { applied: 0, awaiting: 0, interviewing: 0, failed: 0 };
    for (const a of applications) {
      mix[classifyApplication(a, overrides)] += 1;
    }
    return mix;
  }, [applications]);
  const readinessBand = readinessPct >= 80 ? 'Strong' : readinessPct >= 60 ? 'Getting there' : 'Needs work';
  const tips = readinessTips(profile);

  const checklist = [
    { label: 'Career Profile', done: Boolean(profile.fullName && profile.email) },
    { label: 'Resume Template', done: Boolean((profile as { templateId?: string }).templateId) },
    { label: 'Target Market', done: matchedJobCount > 0 },
    { label: 'Review & Submit', done: applications.length > 0 },
  ];

  // Avira-style single-verdict hero: one status, one next step. Precedence mirrors
  // the funnel — nothing works before the profile exists; OTPs are the most urgent
  // live blocker; then readiness; then the calm "covered" state.
  const hero = !profile.fullName?.trim() || !profile.email?.trim()
    ? {
        tone: 'border-[#FDA4AF]/50 bg-[#FFF1F2]',
        dot: 'bg-[#F43F5E]',
        verdict: 'Finish your profile to unlock Jobs & Apply',
        sub: 'Add your name and email — everything else builds on it',
        cta: 'Complete Profile',
        act: onOpenProfiles,
        testid: 'hero-complete-profile',
      }
    : otpWaiting.length > 0
      ? {
          tone: 'border-[#F59E0B]/40 bg-[#FFFBEB]',
          dot: 'bg-[#F59E0B]',
          verdict: `${otpWaiting.length} application${otpWaiting.length === 1 ? ' is' : 's are'} waiting on your OTP`,
          sub: 'Auto-apply paused for your verification — nothing submits without you',
          cta: 'Review Queue',
          act: onOpenApply,
          testid: 'hero-review-otp',
        }
      : matchedJobCount === 0
        ? {
            tone: 'border-[#BFDBFE] bg-[#EFF6FF]',
            dot: 'bg-[#0052CC]',
            verdict: `Profile ready — resume scores ${Math.round(readinessPct)}/100`,
            sub: 'Run a market scan to find roles matched to your verified skills',
            cta: 'Scan Market',
            act: onFindRoles,
            testid: 'hero-scan-market',
          }
        : highFitCount === 0
          ? {
              // #364: 'you're covered' while every match is weak is the product
              // lying about the funnel — production-verified: 60/60 weak matches
              // under a green covered banner. presence of rows is not coverage;
              // coverage means at least one role actually worth applying to.
              tone: 'border-[#F59E0B]/40 bg-[#FFFBEB]',
              dot: 'bg-[#F59E0B]',
              verdict: `${matchedJobCount} roles found — but none are a strong fit yet`,
              sub: 'Weak matches mostly produce rejections. Target the right segments, deep-check the best rows, and tailor — or sharpen target roles.',
              cta: 'Review Matches',
              act: onFindRoles,
              testid: 'hero-weak-matches',
            }
          : readinessPct < 80
          ? {
              tone: 'border-[#F59E0B]/40 bg-[#FFFBEB]',
              dot: 'bg-[#F59E0B]',
              verdict: `Good progress — ${highFitCount} strong-fit role${highFitCount === 1 ? '' : 's'}, resume at ${Math.round(readinessPct)}/100`,
              sub: 'Strengthen your resume to lift match quality',
              cta: 'Review Matches',
              act: onFindRoles,
              testid: 'hero-review-matches',
            }
          : {
              tone: 'border-[#6EE7B7]/60 bg-[#ECFDF5]',
              dot: 'bg-[#10B981]',
              verdict: `You're covered — ${highFitCount} strong-fit role${highFitCount === 1 ? '' : 's'}, readiness ${Math.round(readinessPct)}/100`,
              sub: 'Review matches, tailor per role, and track the pipeline below',
              cta: 'Review Matches',
              act: onFindRoles,
              testid: 'hero-covered',
            };

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-[1100px] mx-auto px-6 py-6 space-y-5" data-testid="overview-command-center">
        {/* 0. Status hero — Avira-style single verdict + one primary CTA */}
        <div
          className={`rounded-xl border px-5 py-4 flex flex-wrap items-center gap-3 ${hero.tone}`}
          data-testid="status-hero"
        >
          <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${hero.dot}`} aria-hidden="true" />
          <div className="flex-1 min-w-[240px]">
            <div className="text-[14px] font-semibold text-[#0F172A] leading-snug">{hero.verdict}</div>
            <div className="text-[12px] text-[#64748B] leading-snug mt-0.5">{hero.sub}</div>
          </div>
          <button
            data-testid={hero.testid}
            onClick={hero.act}
            className="px-4 py-2 rounded-md bg-[#0F172A] text-white text-[13px] font-semibold hover:bg-[#1E293B] transition-colors"
          >
            {hero.cta}
          </button>
        </div>
        {/* 0a. Pipeline pulse — status donut + key counts at a glance (#504) */}
        {applications.length > 0 && (
          <div className="surface-card px-5 py-4 flex flex-wrap items-center gap-5" data-testid="overview-pulse">
            <StatusDonut byStatus={pulseMix} />
            <div className="flex items-center gap-5 flex-wrap">
              <div>
                <div className="text-lg font-bold text-[#0F172A] tabular-nums leading-tight" data-testid="pulse-applied">{applications.length}</div>
                <div className="text-[10.5px] text-[#475569]">applications</div>
              </div>
              <div>
                <div className="text-lg font-bold text-[#0F172A] tabular-nums leading-tight" data-testid="pulse-matched">{matchedJobCount}</div>
                <div className="text-[10.5px] text-[#475569]">matches in inventory</div>
              </div>
              <div>
                <div className="text-lg font-bold text-[#10B981] tabular-nums leading-tight" data-testid="pulse-highfit">{highFitCount}</div>
                <div className="text-[10.5px] text-[#475569]">high-fit 75%+</div>
              </div>
            </div>
          </div>
        )}
        {/* 0b. Connection warning strip — only when something the workflow depends on is missing */}
        {(emailConnected === false || extensionConnected === false) && (
          <div
            className="rounded-xl border border-[#F59E0B]/40 bg-[#FFFBEB] px-5 py-3.5 flex flex-wrap items-center gap-3"
            data-testid="connection-warning-strip"
          >
            <div className="flex items-center gap-2 flex-1 min-w-[260px]">
              <AlertTriangle size={15} className="text-[#B45309] shrink-0" />
              <span className="text-[13px] text-[#92400E] leading-snug">
                <span className="font-semibold">Action needed:</span> Connect your email for OTPs and install the Chrome Plugin to fill applications in 1 click
              </span>
            </div>
            <div className="flex items-center gap-2">
              {emailConnected === false && onConnectEmail && (
                <button
                  onClick={onConnectEmail}
                  data-testid="strip-connect-email"
                  className="px-3 py-1.5 rounded-md border border-[#F59E0B]/50 bg-white text-[#B45309] text-xs font-semibold hover:bg-amber-50 transition-colors"
                >
                  Connect Email
                </button>
              )}
              {extensionConnected === false && onGetPlugin && (
                <button
                  onClick={onGetPlugin}
                  data-testid="strip-get-plugin"
                  className="px-3 py-1.5 rounded-md bg-[#0052CC] text-white text-xs font-semibold hover:bg-[#0747A6] transition-colors"
                >
                  Get Plugin
                </button>
              )}
            </div>
          </div>
        )}
        {/* 1. Top action & privacy governance bar */}
        <div className="surface-card px-5 py-4 flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2.5">
            <span className="text-sm font-semibold text-[#0F172A] tabular-nums" data-testid="readiness-score">
              Resume Readiness: {Math.round(readinessPct)}/100 · {readinessBand}
            </span>
            <div className="relative">
              <button
                data-testid="readiness-tips-trigger"
                onClick={() => setTipsOpen((v) => !v)}
                className="text-xs font-medium text-[#0052CC] hover:underline"
              >
                {tips.length === 1 ? '1 tip' : `${tips.length} tips`} to reach 95+
              </button>
              {tipsOpen && (
                <div className="absolute left-0 top-full mt-2 w-[340px] max-w-[calc(100vw-32px)] rounded-lg border border-[#E2E8F0] bg-white shadow-lg z-40 p-3.5" data-testid="readiness-tips-popover">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-[#0F172A]">How to strengthen your resume</span>
                    <button onClick={() => setTipsOpen(false)} className="text-[#64748B] hover:text-[#0F172A]"><X size={13} /></button>
                  </div>
                  <ul className="space-y-2">
                    {tips.map((tip, i) => (
                      <li key={i} className="flex items-start gap-2 text-xs text-[#334155] leading-relaxed">
                        <Sparkles size={11} className="text-[#0052CC] shrink-0 mt-0.5" />
                        {tip}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>

          <div className="flex-1" />

          <div className="relative">
            <button
              data-testid="privacy-pill"
              onClick={() => setPrivacyOpen((v) => !v)}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#ECFDF5] text-[#065F46] text-xs font-medium border border-emerald-200/60 hover:bg-emerald-50 transition-colors"
            >
              <ShieldCheck size={12} /> {hosted ? 'Private Workspace · 100% Fact-Verified' : 'Local-First · 100% Fact-Verified'}
            </button>
            {privacyOpen && (
              <div className="absolute right-0 top-full mt-2 w-[360px] max-w-[calc(100vw-16px)] rounded-lg border border-[#E2E8F0] bg-white shadow-lg z-40 p-4" data-testid="privacy-popover">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-[#0F172A]">{hosted ? 'What leaves your workspace' : 'What leaves your machine'}</span>
                  <button onClick={() => setPrivacyOpen(false)} className="text-[#64748B] hover:text-[#0F172A]"><X size={13} /></button>
                </div>
                {hosted ? (
                  <ul className="space-y-1.5 text-xs text-[#334155] leading-relaxed">
                    <li className="flex gap-2"><Check size={11} className="text-emerald-600 shrink-0 mt-0.5" /> Your resume, answers, and credentials live in your own isolated workspace container on resume-scan servers — never shared with other users.</li>
                    <li className="flex gap-2"><Check size={11} className="text-emerald-600 shrink-0 mt-0.5" /> Portal passwords are stored encrypted (AES-256) in your workspace database.</li>
                    <li className="flex gap-2"><Check size={11} className="text-emerald-600 shrink-0 mt-0.5" /> Free-tier AI runs on a small shared model on our servers; connect your own provider key and inference never touches our hardware.</li>
                    <li className="flex gap-2"><Check size={11} className="text-emerald-600 shrink-0 mt-0.5" /> Every resume bullet is strictly grounded in your verified career evidence — nothing is ever invented.</li>
                  </ul>
                ) : (
                  <ul className="space-y-1.5 text-xs text-[#334155] leading-relaxed">
                    <li className="flex gap-2"><Check size={11} className="text-emerald-600 shrink-0 mt-0.5" /> Your resume, answers, and credentials stay in a local database on this computer; portal passwords are AES-256-encrypted inside it.</li>
                    <li className="flex gap-2"><Check size={11} className="text-emerald-600 shrink-0 mt-0.5" /> Nothing is uploaded to any cloud you have not chosen yourself.</li>
                    <li className="flex gap-2"><Check size={11} className="text-emerald-600 shrink-0 mt-0.5" /> The only outbound traffic is the job application forms you review and approve, plus the AI provider you configure.</li>
                    <li className="flex gap-2"><Check size={11} className="text-emerald-600 shrink-0 mt-0.5" /> Every resume bullet is strictly grounded in your verified career evidence — nothing is ever invented.</li>
                  </ul>
                )}
              </div>
            )}
          </div>

          <button
            data-testid="find-matching-roles"
            onClick={onFindRoles}
            className="px-5 py-2 rounded-md bg-[#0052CC] text-white text-sm font-semibold hover:bg-[#0747A6] transition-colors"
          >
            Find Matching Roles
          </button>
          <button
            data-testid="practice-run"
            onClick={onOpenApply}
            className="px-4 py-2 rounded-md border border-[#E2E8F0] bg-white text-sm font-medium text-[#334155] hover:bg-[#F8FAFC] transition-colors"
            title="Run a completely safe practice application against our built-in test portals — nothing real is touched"
          >
            Try a Practice Run
          </button>
        </div>

        {/* 2. 4-card executive KPI strip */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5" data-testid="kpi-strip">
          {[
            { icon: Target, label: 'Targeted Pipeline', value: highFitCount, sub: `high-fit roles ≥ 75% ready for review`, tone: 'text-[#0052CC] bg-[#0052CC]/8' },
            { icon: Send, label: 'Applications Sent', value: applications.length, sub: 'real submissions — practice runs excluded', tone: 'text-emerald-700 bg-emerald-500/10' },
            { icon: CalendarClock, label: 'Active Interviews', value: interviews, sub: nudges.length ? `${nudges.length} follow-up${nudges.length === 1 ? '' : 's'} due` : 'no follow-ups due', tone: 'text-[#1E40AF] bg-blue-500/10' },
            { icon: Clock, label: 'Estimated Time Saved', value: `${Math.floor(timeSavedMinutes(applications) / 60)}h ${timeSavedMinutes(applications) % 60}m`, sub: 'tailored resumes + auto-filled forms', tone: 'text-[#92400E] bg-amber-500/10' },
          ].map((kpi) => (
            <div key={kpi.label} className="surface-card px-4 py-3.5" data-testid={`kpi-${kpi.label.toLowerCase().replace(/\s+/g, '-')}`}>
              <div className="flex items-center gap-2 mb-2">
                <span className={`w-7 h-7 rounded-md flex items-center justify-center ${kpi.tone}`}>
                  <kpi.icon size={14} />
                </span>
                <span className="text-[11px] font-medium text-[#64748B] uppercase tracking-wide">{kpi.label}</span>
              </div>
              <div className="text-2xl font-semibold text-[#0F172A] tabular-nums leading-none">{kpi.value}</div>
              <div className="text-[11px] text-[#64748B] mt-1.5 leading-snug">{kpi.sub}</div>
            </div>
          ))}
        </div>

        {/* 3. Guided checklist */}
        <div className="surface-card px-5 py-4">
          <div className="flex items-center gap-1 overflow-x-auto" data-testid="readiness-checklist">
            {checklist.map((step, i) => (
              <div key={step.label} className="flex items-center shrink-0">
                <button
                  onClick={() => (i === 0 ? onOpenProfiles() : i === 1 ? onOpenProfiles() : i === 2 ? onFindRoles() : onOpenApply())}
                  className="flex items-center gap-2 px-3 py-1.5 rounded-full hover:bg-[#F8FAFC] transition-colors"
                >
                  <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${step.done ? 'bg-emerald-500 text-white' : 'bg-[#F1F5F9] text-[#64748B] border border-[#E2E8F0]'}`}>
                    {step.done ? <Check size={11} /> : i + 1}
                  </span>
                  <span className={`text-xs font-medium whitespace-nowrap ${step.done ? 'text-[#0F172A]' : 'text-[#64748B]'}`}>{step.label}</span>
                </button>
                {i < checklist.length - 1 && <ChevronRight size={13} className="text-[#CBD5E1] mx-1" />}
              </div>
            ))}
          </div>
        </div>

        {/* 4. Action required + follow-up nudges */}
        <div className="surface-card" data-testid="action-required-table">
          <div className="px-5 py-3 border-b border-[#F1F5F9] flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#0F172A]">Action Required &amp; Recent Pipeline</h3>
            <button onClick={onOpenActivity} className="text-xs font-medium text-[#0052CC] hover:underline">View full activity</button>
          </div>
          <div className="divide-y divide-[#F8FAFC]">
            {otpWaiting.map((w) => (
              <button key={w.id} onClick={onOpenApply} className="w-full flex items-center gap-3 px-5 py-3 text-left hover:bg-[#F8FAFC] transition-colors" data-testid="action-otp-row">
                <span className="badge badge-amber">Verification needed</span>
                <span className="flex-1 text-xs text-[#334155] truncate">
                  {w.company ?? 'A company'} sent a verification code to your email — enter it to continue your {w.jobTitle ?? 'application'} application.
                </span>
                <ChevronRight size={13} className="text-[#CBD5E1] shrink-0" />
              </button>
            ))}
            {nudges.map((n) => (
              <div key={n.id} className="flex items-center gap-3 px-5 py-3 hover:bg-[#F8FAFC] transition-colors" data-testid="action-nudge-row">
                <span className="badge badge-blue">Follow-up due</span>
                <span className="flex-1 text-xs text-[#334155] truncate">
                  {n.company} — {n.role}: no reply in <span className="font-semibold tabular-nums">{n.daysWaiting} days</span>. A polite follow-up roughly doubles response rates.
                </span>
                <button
                  data-testid={`draft-followup-${n.id}`}
                  onClick={() => setDraftingNudge(n)}
                  className="px-2.5 py-1 rounded-md bg-[#0052CC] text-white text-[11px] font-semibold hover:bg-[#0747A6] shrink-0"
                >
                  Draft Follow-Up Note
                </button>
              </div>
            ))}
            {otpWaiting.length === 0 && nudges.length === 0 && (
              <div className="px-5 py-8 text-center">
                <Check size={18} className="mx-auto text-emerald-500 mb-2" />
                <p className="text-xs text-[#64748B]">Nothing needs your attention right now — {matchedJobCount > 0 ? 'review your matched roles when ready.' : 'find matching roles to build your pipeline.'}</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Follow-up note modal */}
      {draftingNudge && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[#0F172A]/30" onClick={() => setDraftingNudge(null)}>
          <div className="w-[520px] max-w-[calc(100vw-16px)] rounded-xl border border-[#E2E8F0] bg-white shadow-xl p-5" onClick={(e) => e.stopPropagation()} data-testid="followup-modal">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-[#0F172A]">Follow-up note — {draftingNudge.company}</h3>
              <button onClick={() => setDraftingNudge(null)} className="text-[#64748B] hover:text-[#0F172A]"><X size={15} /></button>
            </div>
            <textarea
              readOnly
              className="w-full h-44 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs text-[#334155] leading-relaxed resize-none"
              value={draftFollowUpNote(draftingNudge, profile.fullName || profileName)}
            />
            <div className="flex justify-end gap-2 mt-3">
              <button
                onClick={() => {
                  void navigator.clipboard?.writeText(draftFollowUpNote(draftingNudge, profile.fullName || profileName));
                  notify('Follow-up note copied — paste it into your email');
                  setDraftingNudge(null);
                }}
                className="px-4 py-2 rounded-md bg-[#0052CC] text-white text-xs font-semibold hover:bg-[#0747A6]"
              >
                Copy to Clipboard
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
