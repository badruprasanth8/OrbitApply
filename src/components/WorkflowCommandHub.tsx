import { cloneElement, useMemo, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Radar, FileSearch, ScanSearch, Rocket, Check, CopyPlus, ArrowRight, ClipboardPaste } from 'lucide-react';
import type { AccountItem, CuratedResumeResult, GuidedWorkflowId, JdAnalysisResult, ResumeProfile } from '../types';
import { buildProfileKnowledgeGraph } from '../lib/knowledgeGraph';
import { analyzeJd, curateResumeForJd, scanJobs, startDurableWorkflow, verifyWorkflowEmailOtp } from '../lib/api';
import { KnowledgeGraphPanel } from './KnowledgeGraphPanel';
import { ProcessIcon } from './ProcessIcon';
import { RotatingChevron } from './ProcessIcon';
import { CelebrationBurst } from './CelebrationBurst';

const SAMPLE_JDS: Array<{ id: string; label: string; portal: string; jdUrl: string; jdText: string }> = [
  {
    id: 'workday-datadog',
    label: 'Workday · Staff Cloud Engineer @ Datadog',
    portal: 'Workday',
    jdUrl: 'https://datadog.myworkdayjobs.com/en-US/Datadog/job/Staff-Cloud-Engineer',
    jdText: `Staff Cloud Engineer
Company: Datadog
Location: New York, NY (Hybrid)
Compensation: $175k–$220k

About the role:
Datadog is hiring a Staff Cloud Engineer to scale our cloud infrastructure platform.

Requirements:
- 7+ years of experience building distributed systems on aws or gcp
- Deep expertise with kubernetes, docker, and terraform
- Strong typescript, python or go skills
- Experience with ci/cd, observability and high availability systems
- Design and scale microservices processing millions of events

Nice to have: rust, kafka, grpc, mentoring experience`,
  },
  {
    id: 'servicenow-platform',
    label: 'ServiceNow · Staff Platform Architect @ ServiceNow',
    portal: 'ServiceNow',
    jdUrl: 'https://careers.servicenow.com/jobs/staff-platform-architect',
    jdText: `Staff Platform Architect
Company: ServiceNow
Location: Santa Clara, CA (Hybrid)
Compensation: $185k–$240k

ServiceNow is hiring a Staff Platform Architect for the HRSD platform engineering group.

Requirements:
- 8+ years of platform engineering experience on aws or gcp
- Deep expertise with kubernetes, terraform and distributed systems
- Strong typescript, node.js and api design skills
- Experience scaling microservices and event-driven architectures
- Lead architecture reviews and mentor senior engineers

Nice to have: servicenow platform experience, rust, kafka, grpc`,
  },
  {
    id: 'taleo-oracle',
    label: 'Taleo · Principal Cloud Engineer @ Oracle',
    portal: 'Taleo',
    jdUrl: 'https://oracle.taleo.net/careersection/jobdetail/principal-cloud-engineer',
    jdText: `Principal Cloud Engineer
Company: Oracle
Location: Austin, TX (On-site)
Salary: $170k–$225k

Oracle Cloud Infrastructure is hiring a Principal Cloud Engineer for core compute services.

Requirements:
- 9+ years of experience building cloud infrastructure on aws, gcp or oci
- Expert-level kubernetes, docker, terraform and ci/cd pipelines
- Strong python, go or typescript systems programming
- Design multi-region high availability distributed systems
- Drive observability, reliability and incident response excellence

Nice to have: rust, grpc, kafka, oracle cloud experience`,
  },
  {
    id: 'greenhouse-stripe',
    label: 'Custom / Greenhouse · Principal Frontend & AI @ Stripe',
    portal: 'Greenhouse',
    jdUrl: 'https://stripe.greenhouse.io/jobs/principal-frontend-ai',
    jdText: `Principal Frontend Engineer, AI Products
Company: Stripe
Location: San Francisco, CA (Hybrid)
Salary: $210k–$290k

Stripe is hiring a Principal Frontend Engineer for AI-powered payment experiences.

Requirements:
- 8+ years of frontend experience with react and typescript
- Expert css, accessibility and performance optimization skills
- Experience integrating llm or machine learning powered product features
- Track record of architecture leadership across teams
- Build delightful, animated, pixel-perfect interfaces with next.js

Nice to have: webgl, framer motion, graphql, fintech experience`,
  },
];

interface WorkflowDef {
  id: GuidedWorkflowId;
  title: string;
  blurb: string;
  icon: ReactNode;
  accent: string;
  steps: string[];
}

const WORKFLOWS: WorkflowDef[] = [
  {
    id: 'analyze-jd',
    title: 'Analyze JD & Get Insights',
    blurb: 'Paste any Job Description or URL — get portal detection, skill graph matches with evidence, and honest gap analysis',
    icon: <FileSearch size={15} />,
    accent: 'cyan',
    steps: ['Select or paste Job Description', 'Analyze against Profile Knowledge Graph', 'Review insights & evidence'],
  },
  {
    id: 'curate-resume',
    title: 'Generate Curated ATS Resume',
    blurb: 'Grounded resume tailoring — reorders verified skills, aligns headline & summary, never fabricates unverified skills',
    icon: <CopyPlus size={15} />,
    accent: 'violet',
    steps: ['Analyze target JD', 'Curate resume from graph evidence', 'Review transparent changes & match gain', 'Apply to profile or save as new tab'],
  },
  {
    id: 'market-scan',
    title: 'Scan Workday, Portals & LinkedIn',
    blurb: 'Multi-portal market scan across Workday, Greenhouse, Lever, LinkedIn Index, Direct ATS + live remote APIs',
    icon: <ScanSearch size={15} />,
    accent: 'emerald',
    steps: ['Confirm scan targets from profile', 'Run multi-portal scan', 'Local rank & match scoring', 'Review top matches'],
  },
  {
    id: 'full-autopilot',
    title: 'Smart Apply (JD → Scan → Curate → Apply)',
    blurb: 'End-to-end: analyze JD, scan market, curate ATS resume, launch durable auto-apply with Email OTP guard, confirmed receipt',
    icon: <Rocket size={15} />,
    accent: 'amber',
    steps: ['Analyze JD + Knowledge Graph', 'Multi-portal market scan', 'Curate ATS resume from graph', 'Launch parallel auto-apply (OTP-guarded)', 'Summary & confirmed applications'],
  },
];

// Lightweight export for the ⌘K command palette — full defs (with JSX icons) stay private.
export const WORKFLOW_SUMMARIES: Array<{ id: GuidedWorkflowId; title: string; blurb: string; icon: ReactNode }> = WORKFLOWS.map(
  ({ id, title, blurb, icon }) => ({ id, title, blurb, icon }),
);

function MatchRing({ before, after }: { before: number; after: number }) {
  const color = after >= 70 ? '#34d399' : after >= 45 ? '#fbbf24' : '#f87171';
  const r = 30;
  return (
    <div className="relative w-[72px] h-[72px] shrink-0">
      <svg width={72} height={72} className="-rotate-90">
        <circle cx={36} cy={36} r={r} stroke="rgba(148,163,184,0.12)" strokeWidth={6} fill="none" />
        <circle cx={36} cy={36} r={r} stroke={color} strokeWidth={6} fill="none" strokeLinecap="round" strokeDasharray={2 * Math.PI * r} strokeDashoffset={2 * Math.PI * r * (1 - after / 100)} className="transition-all duration-700" />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-mono text-[11px] text-[#475569] tabular-nums">{before}%→</span>
        <span className="font-display text-lg font-bold tabular-nums" style={{ color }}>{after}%</span>
      </div>
    </div>
  );
}

export function WorkflowCommandHub({
  profile,
  accounts,
  onChangeProfile,
  onSaveAsNewTab,
  onRunScan,
  notify,
  initialSelection,
}: {
  profile: ResumeProfile;
  accounts: AccountItem[];
  onChangeProfile: (p: ResumeProfile) => void;
  onSaveAsNewTab?: (tabName: string, profile: ResumeProfile) => void;
  onRunScan?: () => void;
  notify: (msg: string) => void;
  // ⌘K palette deep-link: mount with a workflow pre-selected instead of the picker list.
  initialSelection?: GuidedWorkflowId;
}) {
  const [celebrating, setCelebrating] = useState<string | null>(null);
  const [selected, setSelected] = useState<GuidedWorkflowId | null>(initialSelection ?? null);
  const [stepIdx, setStepIdx] = useState(0);
  const [stepState, setStepState] = useState<'idle' | 'running' | 'error'>('idle');
  const [doneSteps, setDoneSteps] = useState<number>(0);
  const [expandedStepInfo, setExpandedStepInfo] = useState(false);

  // JD state
  const [jdText, setJdText] = useState('');
  const [jdUrl, setJdUrl] = useState('');
  const [activeSample, setActiveSample] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<JdAnalysisResult | null>(null);
  const [curated, setCurated] = useState<CuratedResumeResult | null>(null);
  const [scanSummary, setScanSummary] = useState<{ total: number; portals: Array<{ name: string; count: number }>; topJobs: Array<{ id: string; title: string; company: string; source: string; url?: string; matchScore?: number }> } | null>(null);
  const [autopilotLog, setAutopilotLog] = useState<Array<{ step: number; message: string }>>([]);
  const [appliedResult, setAppliedResult] = useState<{ company: string; jobTitle: string; confirmationCode: string } | null>(null);

  const graph = useMemo(() => buildProfileKnowledgeGraph(profile, 'active', 'Active Profile'), [profile]);
  const def = WORKFLOWS.find((w) => w.id === selected) ?? null;

  const resetRun = (wfId: GuidedWorkflowId) => {
    setSelected(wfId);
    setStepIdx(0);
    setDoneSteps(0);
    setStepState('idle');
    setAnalysis(null);
    setCurated(null);
    setScanSummary(null);
    setAutopilotLog([]);
    setAppliedResult(null);
  };

  const completeStep = () => {
    setDoneSteps((d) => Math.max(d, stepIdx + 1));
    setStepState('idle');
  };

  const pickSample = (sample: (typeof SAMPLE_JDS)[number]) => {
    setActiveSample(sample.id);
    setJdText(sample.jdText);
    setJdUrl(sample.jdUrl);
  };

  const runAnalysis = async (): Promise<JdAnalysisResult | null> => {
    if (!jdText.trim() && !jdUrl.trim()) {
      notify('Paste a JD or pick a sample first');
      return null;
    }
    setStepState('running');
    const res = await analyzeJd({ jdText, jdUrl, profile });
    if (!res?.ok || !res.analysis) {
      setStepState('error');
      notify(res?.error ?? 'JD analysis failed — API offline?');
      return null;
    }
    setAnalysis(res.analysis);
    completeStep();
    notify(`JD analyzed — ${res.analysis.portalType} · ${res.analysis.matchedGraphSkills.length} graph-backed skill matches`);
    return res.analysis;
  };

  const runCurate = async (jdA?: JdAnalysisResult): Promise<CuratedResumeResult | null> => {
    const a = jdA ?? analysis;
    if (!a) {
      notify('Run JD analysis first');
      return null;
    }
    setStepState('running');
    const res = await curateResumeForJd({ profile, jdAnalysis: a });
    if (!res?.ok || !res.result) {
      setStepState('error');
      notify(res?.error ?? 'Resume curation failed');
      return null;
    }
    setCurated(res.result);
    completeStep();
    notify(`Resume curated — ATS match ${res.result.matchBefore}% → ${res.result.matchAfter}% (+${res.result.atsGainPct})`);
    return res.result;
  };

  const runMarketScan = async (): Promise<typeof scanSummary> => {
    setStepState('running');
    try {
      const scanProfile = curated?.curatedProfile ?? profile;
      const res = await scanJobs({
        targetRoles: scanProfile.targetRoles,
        skills: scanProfile.skills,
        workMode: scanProfile.workMode,
        preferredLocations: scanProfile.preferredLocations,
        minSalary: scanProfile.minSalary,
        country: profile.country && profile.country !== 'OTHER' ? profile.country : undefined,
        currency: profile.currency || undefined,
      });
      const portals = (res.sourcesScanned || []).map((s) => ({ name: s.name, count: s.count }));
      const topJobs = (res.jobs || []).slice(0, 6).map((j) => ({ id: j.id, title: j.title, company: j.company, source: j.source, url: (j as { url?: string }).url ?? '', matchScore: (j as { matchScore?: number }).matchScore }));
      const summary = { total: res.totalScanned ?? res.jobs.length, portals, topJobs };
      setScanSummary(summary);
      completeStep();
      onRunScan?.();
      notify(`Market scan complete — ${summary.total} jobs across ${portals.length} portals`);
      if (summary.total > 0) setCelebrating(`${summary.total} jobs found — the market answered`);
      return summary;
    } catch {
      setStepState('error');
      notify('Market scan failed — API offline?');
      return null;
    }
  };

  // values arrive as parameters from the chain — in a full-autopilot run the
  // state setters haven't landed when this executes (react batches), so state
  // reads here produced the production-observed 'Target Co — Target Role'
  // placeholder workflow. parameters first, state only as the manual rerun path.
  const runAutoApplyStep = async (chainAnalysis?: JdAnalysisResult | null, chainScan?: typeof scanSummary, chainCurated?: CuratedResumeResult | null): Promise<boolean> => {
    setStepState('running');
    try {
      const effAnalysis = chainAnalysis ?? analysis;
      const effScan = chainScan ?? scanSummary;
      const effCurated = chainCurated ?? curated;
      const jobs = effScan?.topJobs ?? [];
      // A pasted posting URL is the user's explicit intent — it must outrank
      // market-scan noise. Direct ATS postings (lever/greenhouse/workday/ashby…)
      // from the scan also outrank aggregator links.
      const DIRECT_ATS = /\b(jobs\.lever\.co|boards\.greenhouse\.io|ashbyhq\.com|myworkdayjobs\.com|smartrecruiters\.com|workable\.com)\b/i;
      const pastedUrl = jdUrl.trim();
      const pastedIsDirect = pastedUrl && DIRECT_ATS.test(pastedUrl);
      const scanDirectHit = jobs.find((j) => j.url && DIRECT_ATS.test(j.url));
      const target = pastedIsDirect
        ? {
            id: `pasted-${Date.now().toString(36)}`,
            title: effAnalysis?.title ?? 'Target Role',
            company: effAnalysis?.company ?? 'Target Co',
            source: effAnalysis?.portalType ?? 'Direct ATS',
            url: pastedUrl,
            matchScore: effCurated?.matchAfter ?? 80,
          }
        : scanDirectHit ?? jobs[0] ?? {
            id: `autopilot-${Date.now().toString(36)}`,
            title: effAnalysis?.title ?? 'Software Engineer',
            company: effAnalysis?.company ?? 'Target Co',
            source: effAnalysis?.portalType ?? 'Direct ATS',
            url: '',
            matchScore: effCurated?.matchAfter ?? 80,
          };
      const account = accounts.find((a) => a.status === 'connected') ?? accounts[0] ?? { id: 'acct-demo', label: 'Demo Account', email: 'demo@resume-scan.dev' };
      const startRes = await startDurableWorkflow({
        job: {
          id: target.id,
          title: target.title,
          company: target.company,
          source: target.source,
          url: target.url ?? '',
          matchScore: target.matchScore ?? 80,
        },
        profile: effCurated?.curatedProfile ?? profile,
        account: { id: account.id, label: account.label ?? account.id, email: account.email ?? 'demo@resume-scan.dev' },
        mode: 'smart-auto',
        tailoredCoverNote: curated?.tailoredCoverNote ?? '',
        emailOtpGuard: true,
      } as Parameters<typeof startDurableWorkflow>[0]);
      if (!startRes?.ok) {
        setStepState('error');
        notify('Auto-apply workflow failed to start');
        return false;
      }
      let application = startRes.application;
      if (!application && startRes.workflow?.status === 'awaiting_email_otp') {
        setAutopilotLog((l) => [...l, { step: 4, message: `OTP gate reached for ${target.company} — verifying via email…` }]);
        const verifyRes = await verifyWorkflowEmailOtp(startRes.workflow.workflowId, startRes.workflow.otpChallenge?.demoCode ?? '', account.label ?? account.id);
        if (verifyRes?.ok && verifyRes.application) application = verifyRes.application;
      }
      if (application) {
        setAppliedResult({ company: application.company, jobTitle: application.jobTitle, confirmationCode: application.confirmationCode });
        completeStep();
        notify(`Application confirmed — ${application.confirmationCode}`);
        return true;
      }
      setStepState('error');
      notify('Workflow did not produce a confirmed application');
      return false;
    } catch {
      setStepState('error');
      notify('Auto-apply failed — API offline?');
      return false;
    }
  };

  const runFullAutopilot = async () => {
    setAutopilotLog([]);
    // Step 1
    setStepIdx(0);
    setAutopilotLog((l) => [...l, { step: 1, message: 'Analyzing JD against profile knowledge graph…' }]);
    const a = await runAnalysis();
    if (!a) return;
    // Step 2
    setStepIdx(1);
    setAutopilotLog((l) => [...l, { step: 2, message: 'Scanning Workday, Greenhouse, Lever, LinkedIn + live APIs…' }]);
    const scan = await runMarketScan();
    if (!scan) return;
    // Step 3
    setStepIdx(2);
    setAutopilotLog((l) => [...l, { step: 3, message: 'Curating ATS resume grounded in verified graph evidence…' }]);
    const c = await runCurate(a);
    if (!c) return;
    // Step 4
    setStepIdx(3);
    setAutopilotLog((l) => [...l, { step: 4, message: 'Launching durable Stagehand + DBOS auto-apply with OTP guard…' }]);
    const applied = await runAutoApplyStep(a, scan, c);
    if (!applied) return;
    // Step 5
    setStepIdx(4);
    completeStep();
    setAutopilotLog((l) => [...l, { step: 5, message: 'Autopilot complete — review confirmed application & curated resume below' }]);
  };

  const applyCurated = () => {
    if (!curated) return;
    onChangeProfile({ ...curated.curatedProfile });
    notify('Curated resume applied to active profile');
  };

  const saveAsNewTab = () => {
    if (!curated || !analysis) return;
    if (!onSaveAsNewTab) {
      notify('Tab creation unavailable in this context');
      return;
    }
    const tabName = `${analysis.company} · ${analysis.title}`.slice(0, 34);
    onSaveAsNewTab(tabName, { ...curated.curatedProfile });
    notify(`Saved as new stacked profile tab — ${tabName}`);
  };

  const portalColor = (p: string) =>
    p === 'Workday' ? 'text-[#0284C7] border-sky-400/40 bg-sky-400/10' : p === 'Greenhouse' ? 'text-[#10B981] border-emerald-400/40 bg-emerald-400/10' : p === 'LinkedIn' ? 'text-blue-300 border-blue-400/40 bg-blue-400/10' : 'text-[#0F172A] border-[#E2E8F0] bg-[#F1F3F5]';

  return (
    <div className="space-y-4">
      {/* 4 goal cards — flat feature tiles */}
    {celebrating && <CelebrationBurst label={celebrating} onDone={() => setCelebrating(null)} />}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
        {WORKFLOWS.map((wf) => {
          const active = selected === wf.id;
          return (
            <button
              key={wf.id}
              onClick={() => resetRun(wf.id)}
              className={`flex flex-col items-center text-center rounded-md px-6 py-9 transition-colors duration-150 bg-[#F1F3F5] hover:bg-[#F1F5F9] ${
                active ? 'shadow-[0_0_0_2px_#0052CC]' : ''
              }`}
            >
              <span className="text-[#0052CC] mb-4">
                {cloneElement(wf.icon as ReactElement<{ size?: number; strokeWidth?: number }>, { size: 52, strokeWidth: 1.1 })}
              </span>
              <div className="text-[15px] font-bold text-[#0F172A] leading-snug">{wf.title}</div>
              <div className="text-xs text-[#475569] mt-1.5 leading-relaxed max-w-[300px]">{wf.blurb}</div>
              <span className="mt-4 min-w-[150px] px-5 py-2 rounded-md border border-[#0052CC] text-[#0052CC] bg-white text-xs font-medium">
                Open · {wf.steps.length} steps
              </span>
            </button>
          );
        })}
      </div>

      {/* numbered stepper */}
      <AnimatePresence>
        {def && (
          <motion.div
            key={def.id}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ type: 'spring', stiffness: 320, damping: 30 }}
            className="surface-card overflow-hidden"
          >
            <div className="px-4 pt-3.5 pb-3 border-b border-[#E2E8F0] bg-[#F8FAFC]">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <span className="text-[#0052CC]">{def.icon}</span>
                  <span className="font-display text-sm font-semibold text-[#0F172A]">{def.title}</span>
                </div>
                <button onClick={() => setSelected(null)} className="text-[#475569] hover:text-[#0F172A] text-xs px-1.5">× close</button>
              </div>
              {/* stepper rail */}
              <div className="flex items-start">
                {def.steps.map((title, i) => {
                  const st = i < doneSteps ? 'done' : i === stepIdx ? 'active' : 'pending';
                  return (
                    <div key={i} className="flex items-start flex-1 last:flex-none min-w-0">
                      <div className="flex flex-col items-center gap-1 shrink-0 w-full min-w-0">
                        <div className="flex items-center w-full">
                          {i > 0 && <div className={`flex-1 h-px mr-1 ${i <= doneSteps ? 'bg-emerald-400/60' : 'bg-[#E2E8F0]'}`} />}
                          <div
                            className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 border font-mono text-[11px] font-bold transition-all ${
                              st === 'done'
                                ? 'border-emerald-400/50 bg-emerald-400/15 text-[#10B981]'
                                : st === 'active'
                                  ? 'border-violet-400/60 bg-[#EBF4FF] text-[#0052CC] shadow-[0_0_12px_rgba(34,211,238,0.3)]'
                                  : 'border-[#E2E8F0] bg-white text-[#475569]'
                            }`}
                          >
                            {st === 'done' ? <Check size={12} /> : st === 'active' && stepState === 'running' ? <ProcessIcon state="active" size={13} /> : i + 1}
                          </div>
                          {i < def.steps.length - 1 && <div className={`flex-1 h-px ml-1 ${i < doneSteps ? 'bg-emerald-400/60' : 'bg-[#E2E8F0]'}`} />}
                        </div>
                        <div className="text-center px-1">
                          <div className={`text-[11px] font-medium leading-tight ${st === 'active' ? 'text-[#0052CC]' : st === 'done' ? 'text-[#10B981]' : 'text-[#475569]'}`}>
                            Step {i + 1}
                          </div>
                          <div className="text-[11px] text-[#475569] leading-tight">{title}</div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* active step workspace */}
            <div className="p-4 space-y-4">
              {/* STEP: JD input — shown for analyze-jd step1, curate step1, autopilot step1 */}
              {((selected === 'analyze-jd' && stepIdx === 0) || (selected === 'curate-resume' && stepIdx === 0 && !analysis) || (selected === 'full-autopilot' && stepIdx === 0 && !analysis)) && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                    {SAMPLE_JDS.map((s) => (
                      <button
                        key={s.id}
                        onClick={() => pickSample(s)}
                        className={`text-left rounded-md border p-2.5 transition-all ${
                          activeSample === s.id ? 'border-violet-400/60 bg-[#0052CC]/10' : 'border-[#E2E8F0] bg-[#F8FAFC] hover:border-[#D1D5DB]'
                        }`}
                      >
                        <span className={`inline-block px-1.5 py-0.5 rounded border font-mono text-[11px] mb-1 ${portalColor(s.portal)}`}>{s.portal}</span>
                        <div className="text-[11px] font-medium text-[#0F172A] leading-snug">{s.label}</div>
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <input
                      value={jdUrl}
                      onChange={(e) => { setJdUrl(e.target.value); setActiveSample(null); }}
                      placeholder="Paste Job URL (Workday / Greenhouse / Lever / LinkedIn)…"
                      className="flex-1 bg-[#F1F3F5] border-0 shadow-none rounded-md px-3 py-2 text-xs text-[#0F172A] outline-none transition-all duration-150 ease-out focus:bg-white focus:shadow-[0_0_0_2px_#0052CC]"
                    />
                  </div>
                  <textarea
                    value={jdText}
                    onChange={(e) => { setJdText(e.target.value); setActiveSample(null); }}
                    placeholder="…or paste the full Job Description text here"
                    className="w-full h-28 bg-[#F1F3F5] border-0 shadow-none rounded-md px-3 py-2 text-xs text-[#0F172A] outline-none transition-all duration-150 ease-out focus:bg-white focus:shadow-[0_0_0_2px_#0052CC] resize-none font-mono"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => {
                        if (selected === 'full-autopilot') {
                          void runFullAutopilot();
                        } else {
                          void runAnalysis().then((a) => {
                            if (a) setStepIdx((i) => i + 1);
                          });
                        }
                      }}
                      disabled={stepState === 'running'}
                      className={`flex items-center gap-1.5 px-4 py-2 rounded-full text-white text-xs font-bold hover:brightness-105 disabled:opacity-50 transition-all ${selected === 'full-autopilot' ? '' : 'bg-[#0F172A]'}`}
                      style={selected === 'full-autopilot' ? { background: 'linear-gradient(135deg,#0052CC,#0747A6)', boxShadow: '0 6px 18px -4px rgba(236,0,140,0.30)' } : undefined}
                    >
                      {stepState === 'running' ? <ProcessIcon state="active" size={13} /> : <Radar size={13} />}
                      {selected === 'full-autopilot' ? 'Run Smart Apply: Steps 1 → 5' : 'Analyze Against Profile Graph'}
                    </button>
                    <span className="text-[11px] text-[#475569] flex items-center gap-1"><ClipboardPaste size={11} /> Offline-safe: sample JDs need zero network</span>
                  </div>
                </div>
              )}

              {/* JD insights card — analyze-jd step2/3, curate step2, autopilot post-step1 */}
              {analysis && (
                <div className="rounded-md bg-[#F1F3F5] p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`px-2 py-0.5 rounded-full border font-mono text-[11px] ${portalColor(analysis.portalType)}`}>{analysis.portalType}</span>
                    <span className="text-sm font-semibold text-[#0F172A]">{analysis.title}</span>
                    <span className="text-xs text-[#475569]">@ {analysis.company}</span>
                    {analysis.salaryLabel && <span className="font-mono text-[11px] text-[#10B981] tabular-nums">{analysis.salaryLabel}</span>}
                    <span className="font-mono text-[11px] text-[#475569]">{analysis.seniority}</span>
                    <span className={`px-1.5 py-0.5 rounded border font-mono text-[11px] ${analysis.portalDifficulty === 'Easy Apply' ? 'text-[#10B981] border-emerald-400/30 bg-emerald-400/10' : analysis.portalDifficulty === 'Multi-Step + Email OTP' ? 'text-[#D97706] border-amber-400/30 bg-[#D97706]/10' : 'text-[#0F172A] border-[#E2E8F0] bg-[#F1F3F5]'}`}>
                      {analysis.portalDifficulty}
                    </span>
                    <span className="font-mono text-[11px] text-[#475569] tabular-nums ml-auto">Match before: {analysis.matchScoreBefore}%</span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <div className="font-mono text-[11px] tracking-widest text-[#10B981] mb-1.5">GRAPH-MATCHED SKILLS ({analysis.matchedGraphSkills.length})</div>
                      <div className="flex flex-wrap gap-1">
                        {analysis.matchedGraphSkills.map((m) => (
                          <span key={m.skill} title={m.evidence.join('\n') || 'Declared skill'} className="px-1.5 py-0.5 rounded bg-emerald-400/10 border border-emerald-400/30 text-[11px] text-[#10B981] cursor-help">
                            {m.skill}{m.evidence.length > 0 ? ' ✓' : ''}
                          </span>
                        ))}
                        {analysis.matchedGraphSkills.length === 0 && <span className="text-[11px] text-[#475569] italic">No verified overlaps — consider whether this role fits your profile</span>}
                      </div>
                    </div>
                    <div>
                      <div className="font-mono text-[11px] tracking-widest text-[#D97706] mb-1.5">MISSING GAPS ({analysis.missingSkills.length})</div>
                      <div className="flex flex-wrap gap-1">
                        {analysis.missingSkills.map((s) => (
                          <span key={s} className="px-1.5 py-0.5 rounded bg-[#D97706]/10 border border-amber-400/25 text-[11px] text-[#D97706]/90">{s}</span>
                        ))}
                        {analysis.missingSkills.length === 0 && <span className="text-[11px] text-[#10B981]">Zero gaps — full coverage</span>}
                      </div>
                    </div>
                  </div>
                  <div>
                    <button onClick={() => setExpandedStepInfo((v) => !v)} className="flex items-center gap-1 font-mono text-[11px] tracking-widest text-[#475569] hover:text-[#0052CC] transition-colors">
                      ACTIONABLE INSIGHTS <RotatingChevron open={expandedStepInfo} size={11} />
                    </button>
                    {expandedStepInfo && (
                      <div className="mt-1.5 space-y-1">
                        {analysis.actionableInsights.map((ins, i) => (
                          <div key={i} className="flex items-start gap-1.5 text-[11px] text-[#0F172A]">
                            <span className="text-[#0052CC] mt-px shrink-0">▸</span> {ins}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  {/* advance buttons */}
                  {selected === 'analyze-jd' && stepIdx === 1 && (
                    <button onClick={() => { completeStep(); setStepIdx(2); }} className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#0052CC]/40 bg-[#0052CC]/10 text-xs text-[#0052CC] hover:bg-[#5B21B6]/20 transition-colors">
                      Review Complete <ArrowRight size={11} />
                    </button>
                  )}
                  {selected === 'curate-resume' && stepIdx <= 1 && !curated && (
                    <button
                      onClick={() => { setStepIdx(1); void runCurate().then((r) => { if (r) setStepIdx(2); }); }}
                      disabled={stepState === 'running'}
                      className="flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#0F172A] text-white text-xs font-bold hover:brightness-110 disabled:opacity-50 transition-all"
                    >
                      {stepState === 'running' ? <ProcessIcon state="active" size={13} /> : <CopyPlus size={13} />} Curate ATS Resume from Graph
                    </button>
                  )}
                </div>
              )}

              {/* scan step — market-scan workflow */}
              {selected === 'market-scan' && stepIdx === 0 && !scanSummary && (
                <div className="space-y-2">
                  <p className="text-xs text-[#475569]">
                    Targets: <span className="text-[#0F172A]">{(profile.targetRoles ?? []).slice(0, 3).join(' · ') || 'Software Engineer'}</span> — scanning Workday, Greenhouse, Lever, LinkedIn Index, Direct ATS + live APIs.
                  </p>
                  <button
                    onClick={() => { setStepIdx(1); void runMarketScan().then((r) => { if (r) { setStepIdx(3); setDoneSteps(4); } }); }}
                    disabled={stepState === 'running'}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-full text-white text-xs font-bold hover:brightness-105 disabled:opacity-50 transition-all"
                    style={{ background: 'linear-gradient(135deg,#0052CC,#0747A6)', boxShadow: '0 6px 18px -4px rgba(236,0,140,0.30)' }}
                  >
                    {stepState === 'running' ? <ProcessIcon state="active" size={13} /> : <ScanSearch size={13} />} Run Multi-Portal Scan
                  </button>
                </div>
              )}

              {/* scan summary */}
              {scanSummary && (
                <div className="rounded-md bg-[#F1F3F5] p-3.5 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11px] tracking-widest text-[#475569]">SCAN RESULTS</span>
                    <span className="font-mono text-[11px] text-[#0F172A] tabular-nums">{scanSummary.total} jobs</span>
                    {scanSummary.portals.map((p) => (
                      <span key={p.name} className={`px-1.5 py-0.5 rounded border font-mono text-[11px] tabular-nums ${portalColor(p.name)}`}>
                        {p.name} · {p.count}
                      </span>
                    ))}
                  </div>
                  {scanSummary.topJobs.slice(0, 4).map((j) => (
                    <div key={j.id} className="flex items-center gap-2 text-[11px]">
                      <span className={`px-1.5 py-0.5 rounded border font-mono ${portalColor(j.source)}`}>{j.source}</span>
                      <span className="text-[#0F172A] font-medium">{j.title}</span>
                      <span className="text-[#475569]">@ {j.company}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* curated diff card */}
              {curated && (
                <div className="rounded-md border border-violet-400/25 bg-[#0052CC]/5 p-3.5 space-y-3">
                  <div className="flex items-center gap-4 flex-wrap">
                    <MatchRing before={curated.matchBefore} after={curated.matchAfter} />
                    <div>
                      <div className="text-sm font-semibold text-[#0F172A]">
                        ATS Match {curated.matchBefore}% → {curated.matchAfter}% <span className="text-[#10B981]">(+{curated.atsGainPct}%)</span>
                      </div>
                      <div className="text-[11px] text-[#475569] mt-0.5">
                        {curated.matchedKeywordsUsed.length} verified keywords used · grounded strictly in your real profile data
                      </div>
                      {curated.unverifiedGaps.length > 0 && (
                        <div className="mt-1.5 px-2 py-1 rounded-lg border border-amber-400/30 bg-[#D97706]/10 text-[11px] text-[#D97706]">
                          Unverified gaps kept OUT of resume (honesty guard): {curated.unverifiedGaps.slice(0, 5).join(', ')}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    {curated.changesLog.map((ch, i) => (
                      <div key={i} className="rounded-lg border border-[#E2E8F0] bg-[#F8F6F2] p-2">
                        <div className="flex items-center gap-2 mb-0.5">
                          <span className="px-1.5 py-0.5 rounded bg-[#EBF4FF] border border-[#0052CC]/30 font-mono text-[11px] text-[#0052CC]">{ch.section}</span>
                          <span className="text-[11px] text-[#475569] flex-1">{ch.reason}</span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-[11px]">
                          <div className="text-[#475569] line-clamp-2"><span className="font-mono text-[#BE123C]/80 mr-1">−</span>{ch.before.slice(0, 120)}</div>
                          <div className="text-[#10B981]/90 line-clamp-2"><span className="font-mono text-[#10B981] mr-1">+</span>{ch.after.slice(0, 120)}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button onClick={applyCurated} className="flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#0F172A] text-white text-xs font-bold hover:brightness-110 transition-all">
                      Apply Curated Resume to Active Profile
                    </button>
                    <button onClick={saveAsNewTab} className="flex items-center gap-1.5 px-4 py-2 rounded-md border border-[#0052CC]/40 bg-[#0052CC]/10 text-xs font-semibold text-[#0052CC] hover:bg-[#5B21B6]/20 transition-colors">
                      Save as New Stacked Profile Tab
                    </button>
                    {selected === 'curate-resume' && stepIdx < 3 && (
                      <button onClick={() => { completeStep(); setStepIdx(3); setDoneSteps(4); }} className="px-3 py-2 rounded-md border border-[#E2E8F0] text-xs text-[#0F172A] hover:bg-[#F1F3F5] transition-colors">
                        Done — Finish Workflow
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* autopilot log + result */}
              {selected === 'full-autopilot' && autopilotLog.length > 0 && (
                <div className="rounded-md bg-[#F1F3F5] p-3.5 space-y-1.5">
                  <div className="font-mono text-[11px] tracking-widest text-[#475569] mb-1">AUTOPILOT EXECUTION LOG</div>
                  {autopilotLog.map((entry, i) => (
                    <div key={i} className="flex items-start gap-2 text-[11px] text-[#0F172A]">
                      <span className="w-4 h-4 rounded-full bg-[#EBF4FF] border border-[#0052CC]/40 flex items-center justify-center font-mono text-[11px] text-[#0052CC] shrink-0">{entry.step}</span>
                      {entry.message}
                    </div>
                  ))}
                  {appliedResult && (
                    <div className="mt-2 flex items-center gap-2 rounded-lg border border-emerald-400/30 bg-emerald-400/10 px-3 py-2">
                      <ProcessIcon state="success" size={14} />
                      <span className="text-xs text-[#10B981]">
                        Application confirmed — {appliedResult.jobTitle} @ {appliedResult.company} · <span className="font-mono tabular-nums">{appliedResult.confirmationCode}</span> · see Applications drawer
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* live per-profile knowledge graph */}
      <KnowledgeGraphPanel
        graph={graph}
        matchedSkills={analysis?.matchedGraphSkills.map((m) => m.skill) ?? []}
        onSelectSkill={(skill) => notify(`${skill} — evidence shown in inspector`)}
      />
    </div>
  );
}
