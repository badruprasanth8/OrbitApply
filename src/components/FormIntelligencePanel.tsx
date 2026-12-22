import { useCallback, useEffect, useState } from 'react';
import {
  Brain, Cpu, Mail, RefreshCcw, FlaskConical, ExternalLink, Play, KeyRound,
} from 'lucide-react';
import type { ResumeProfile } from '../types';
import {
  fetchAiStatus,
  warmupFormMapper,
  analyzeForm,
  createTempEmail,
  fetchTempMessages,
  fetchAtsCatalog,
  fetchPortalHtml,
  runE2eSuite,
  type AiStatusResponse,
  type TempInbox,
  type TempMessage,
  type AtsPortalMeta,
  type FormAnalysisResult,
  type E2eSuiteResult,
} from '../lib/api';
import { DEMO_PROFILE } from '../data/defaults';
import { ProcessIcon } from './ProcessIcon';
import { formatCurrency } from '../lib/format';

const METHOD_BADGE: Record<string, string> = {
  'hf-onnx-embedding': 'border-[#0066CC]/40 bg-[#0066CC]/10 text-[#0066CC]',
  'hybrid-hf+dom': 'border-[#0066CC]/40 bg-[#0066CC]/10 text-[#0066CC]',
  'dom-heuristic': 'border-slate-400/40 bg-slate-400/10 text-[#1F2937]',
};

const METHOD_LABEL: Record<string, string> = {
  'hf-onnx-embedding': 'HF-ONNX',
  'hybrid-hf+dom': 'Hybrid',
  'dom-heuristic': 'DOM',
};

export function FormIntelligencePanel({
  profile,
  accelerators,
  onUseTempEmailInProfile,
  notify,
}: {
  profile: ResumeProfile;
  accelerators?: { npuDetected: boolean; npuName: string; gpuName: string; recommendedHfDevice: string };
  onUseTempEmailInProfile: (email: string) => void;
  notify: (msg: string) => void;
}) {
  const [aiStatus, setAiStatus] = useState<AiStatusResponse | null>(null);
  const [warming, setWarming] = useState(false);
  const [inbox, setInbox] = useState<TempInbox | null>(null);
  const [messages, setMessages] = useState<TempMessage[]>([]);
  const [creatingInbox, setCreatingInbox] = useState(false);
  const [catalog, setCatalog] = useState<AtsPortalMeta[]>([]);
  const [selectedPortal, setSelectedPortal] = useState('greenhouse');
  const [analysis, setAnalysis] = useState<FormAnalysisResult | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [e2e, setE2e] = useState<E2eSuiteResult | null>(null);
  const [runningE2e, setRunningE2e] = useState(false);
  const [confFilter, setConfFilter] = useState<'all' | 'high' | 'review' | 'otp'>('all');
  const [valueOverrides, setValueOverrides] = useState<Record<string, string>>({});

  const refreshStatus = useCallback(async () => {
    setAiStatus(await fetchAiStatus());
  }, []);

  useEffect(() => {
    void refreshStatus();
    void fetchAtsCatalog().then(setCatalog);
    const t = window.setInterval(() => void refreshStatus(), 8000);
    return () => window.clearInterval(t);
  }, [refreshStatus]);

  const warmup = async () => {
    setWarming(true);
    notify('Warming up HF ONNX model — first run downloads ~23MB of quantized weights…');
    await warmupFormMapper();
    await refreshStatus();
    setWarming(false);
  };

  const effectiveProfile = profile.fullName.trim() ? profile : { ...DEMO_PROFILE };

  const generateInbox = async () => {
    setCreatingInbox(true);
    const created = await createTempEmail();
    if (created) {
      setInbox(created);
      setMessages([]);
      notify(`Temp inbox ready: ${created.address} (${created.provider === 'mail.tm-live' ? 'mail.tm LIVE' : 'local test'})`);
    } else {
      notify('Could not create temp inbox — is the API running?');
    }
    setCreatingInbox(false);
  };

  const refreshInbox = useCallback(async () => {
    if (!inbox) return;
    const res = await fetchTempMessages(inbox.id);
    if (res) setMessages(res.messages);
  }, [inbox]);

  useEffect(() => {
    if (!inbox) return;
    void refreshInbox();
    const t = window.setInterval(() => void refreshInbox(), 5000);
    return () => window.clearInterval(t);
  }, [inbox, refreshInbox]);

  const analyzePortal = async () => {
    setAnalyzing(true);
    setAnalysis(null);
    const html = await fetchPortalHtml(selectedPortal);
    if (!html) {
      notify('Could not load portal HTML — is the API running?');
      setAnalyzing(false);
      return;
    }
    const meta = catalog.find((c) => c.portal === selectedPortal);
    const result = await analyzeForm({
      html,
      profile: effectiveProfile,
      job: meta ? { title: meta.role, company: meta.company } : undefined,
    });
    setAnalysis(result);
    setAnalyzing(false);
    if (result) {
      notify(`Form mapped: ${result.coveragePct}% coverage · ${result.avgConfidence}% avg confidence · ${result.inferenceMs}ms`);
    }
  };

  const runSuite = async () => {
    setRunningE2e(true);
    setE2e(null);
    notify('E2E suite running — temp email + HF mapping + Stagehand + DBOS across 3 portals…');
    const result = await runE2eSuite({
      profile: effectiveProfile,
      tempEmailId: inbox?.id,
      warmupHf: false,
    });
    setE2e(result);
    setRunningE2e(false);
    void refreshStatus();
    if (result) {
      notify(`E2E suite complete: ${result.summary.passed}/${result.summary.total} portals passed`);
    } else {
      notify('E2E suite failed to execute — is the API running?');
    }
  };

  const hf = aiStatus?.formAi;
  const sh = aiStatus?.stagehandStatus;
  const selectedMeta = catalog.find((c) => c.portal === selectedPortal);

  return (
    <div className="space-y-4">
      {/* Engine status cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        {/* Stagehand */}
        <div className="rounded-md bg-[#F1F3F5] p-4">
          <div className="flex items-center gap-2 mb-3">
            <ProcessIcon state={sh?.state && sh.state !== 'idle' ? 'active' : 'idle'} size={14} />
            <h3 className="font-display text-sm font-semibold text-[#1F2937]">Stagehand Engine</h3>
            <span className={`ml-auto px-2 py-0.5 rounded-full border font-mono text-[11px] tracking-widest ${
              sh?.state === 'idle' ? 'border-emerald-400/40 bg-emerald-400/10 text-[#10B981]' : 'border-[#0066CC]/40 bg-[#0066CC]/10 text-[#0066CC] animate-pulse-soft'
            }`}>
              {(sh?.state ?? 'unknown').toUpperCase()}
            </span>
          </div>
          <div className="space-y-1.5 font-mono text-[11px] text-[#5B6470]">
            <div className="flex justify-between"><span>SDK</span><span className="text-[#1F2937]">3.7.5</span></div>
            <div className="flex justify-between"><span>TOTAL RUNS</span><span className="text-[#0066CC]">{sh?.totalRuns ?? 0}</span></div>
            <div className="flex justify-between"><span>OTPS VERIFIED</span><span className="text-[#10B981]">{sh?.totalOtpVerified ?? 0}</span></div>
            <div className="flex justify-between gap-2"><span className="shrink-0">LAST ACTION</span><span className="text-[#1F2937] truncate">{sh?.lastAction ?? '—'}</span></div>
          </div>
        </div>

        {/* HF ONNX + NPU */}
        <div className="rounded-md bg-[#F1F3F5] p-4">
          <div className="flex items-center gap-2 mb-3">
            <Brain size={14} className="text-[#0066CC]" />
            <h3 className="font-display text-sm font-semibold text-[#1F2937]">HF ONNX + Accelerators</h3>
            <span className={`ml-auto px-2 py-0.5 rounded-full border font-mono text-[11px] tracking-widest ${
              hf?.hfStatus === 'ready' ? 'border-emerald-400/40 bg-emerald-400/10 text-[#10B981]'
                : hf?.hfStatus === 'loading' ? 'border-[#0066CC]/40 bg-[#0066CC]/10 text-[#0066CC] animate-pulse-soft'
                : 'border-[#E2E6EA] bg-[#F8F6F2] text-[#5B6470]'
            }`}>
              {(hf?.hfStatus ?? 'cold').toUpperCase()}
            </span>
          </div>
          <div className="space-y-1.5 font-mono text-[11px] text-[#5B6470] mb-3">
            <div className="flex justify-between gap-2"><span>MODEL</span><span className="text-[#1F2937]">all-MiniLM-L6-v2 q8</span></div>
            <div className="flex justify-between gap-2"><span>NPU</span><span className={accelerators?.npuDetected ? 'text-[#10B981]' : 'text-[#5B6470]'}>
              {accelerators?.npuDetected ? accelerators.npuName || 'Detected' : 'not detected'}
            </span></div>
            <div className="flex justify-between gap-2"><span>GPU</span><span className="text-[#1F2937] truncate">{accelerators?.gpuName || '—'}</span></div>
            <div className="flex justify-between gap-2"><span>DEVICE</span><span className="text-[#0066CC]">{accelerators?.recommendedHfDevice ?? 'cpu'} · onnxruntime-node</span></div>
          </div>
          <button
            onClick={() => void warmup()}
            disabled={warming || hf?.hfStatus === 'ready' || hf?.hfStatus === 'loading'}
            className="w-full py-2 rounded-lg bg-violet-500/80 hover:bg-[#0066CC] text-white text-xs font-bold transition-colors disabled:opacity-40"
          >
            <span className="inline-flex items-center gap-1.5 justify-center">{(warming || hf?.hfStatus === 'loading') && <ProcessIcon state="active" size={12} />}{hf?.hfStatus === 'ready' ? `✓ Model Warm (${aiStatus?.formAi.embeddingSlots ?? 19} slot embeddings)` : warming || hf?.hfStatus === 'loading' ? 'Loading ONNX weights…' : 'Warm Up HF Model'}</span>
          </button>
          {hf?.hfError && <div className="mt-2 font-mono text-[11px] text-[#D97706]/80 leading-snug">{hf.hfError} — DOM-heuristic fallback active</div>}
        </div>

        {/* Temp email */}
        <div className="rounded-md bg-[#F1F3F5] p-4">
          <div className="flex items-center gap-2 mb-3">
            <Mail size={14} className="text-[#0066CC]" />
            <h3 className="font-display text-sm font-semibold text-[#1F2937]">Temp Email Testing</h3>
            {inbox && (
              <span className={`ml-auto px-2 py-0.5 rounded-full border font-mono text-[11px] tracking-widest ${
                inbox.provider === 'mail.tm-live' ? 'border-emerald-400/40 bg-emerald-400/10 text-[#10B981]' : 'border-[#0066CC]/40 bg-[#0066CC]/10 text-[#0066CC]'
              }`}>
                {inbox.provider === 'mail.tm-live' ? 'mail.tm LIVE' : 'LOCAL TEST'}
              </span>
            )}
          </div>
          {inbox ? (
            <>
              <div className="font-mono text-[11px] text-[#0066CC] truncate mb-2">{inbox.address}</div>
              <div className="flex flex-wrap gap-1.5 mb-2">
                <button
                  onClick={() => { onUseTempEmailInProfile(inbox.address); notify('Temp email set as active profile email'); }}
                  className="flex-1 px-2 py-1.5 rounded-lg border border-[#0066CC]/40 bg-[#0066CC]/10 text-[#0066CC] text-[11px] font-medium hover:bg-[#5B21B6]/20"
                >
                  Use in Active Profile
                </button>
                <button onClick={() => void refreshInbox()} className="p-1.5 rounded-lg border border-[#E2E6EA] text-[#5B6470] hover:text-[#0066CC]" title="Refresh inbox">
                  <RefreshCcw size={12} />
                </button>
              </div>
              <div className="space-y-1 max-h-24 overflow-y-auto">
                {messages.length === 0 && <div className="font-mono text-[11px] text-[#5B6470] py-1">inbox empty — OTP mails appear here instantly</div>}
                {messages.slice(0, 4).map((m) => (
                  <div key={m.id} className="flex items-center gap-1.5 text-[11px] font-mono">
                    <span className="text-[#5B6470] truncate flex-1">{m.subject}</span>
                    {m.otpCode && (
                      <span className="flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#D97706]/15 border border-amber-400/30 text-[#D97706] shrink-0">
                        <KeyRound size={8} />{m.otpCode}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </>
          ) : (
            <button
              onClick={() => void generateInbox()}
              disabled={creatingInbox}
              className="w-full py-2 rounded-lg bg-[#0066CC] hover:bg-[#5B21B6] text-white text-xs font-bold transition-colors disabled:opacity-40"
            >
              {creatingInbox ? 'Creating inbox…' : 'Generate Temp Email (mail.tm)'}
            </button>
          )}
        </div>
      </div>

      {/* Interactive form analyzer */}
      <div className="rounded-md bg-[#F1F3F5] p-5">
        <div className="flex flex-wrap items-center gap-3 mb-4">
          <FlaskConical size={15} className="text-[#10B981]" />
          <h3 className="font-display text-sm font-semibold text-[#1F2937]">Interactive Unique Form Analyzer</h3>
          <div className="flex gap-1.5">
            {catalog.map((c) => (
              <button
                key={c.portal}
                onClick={() => { setSelectedPortal(c.portal); setAnalysis(null); }}
                className={`px-2.5 py-1.5 rounded-lg border text-xs transition-colors ${
                  selectedPortal === c.portal ? 'border-emerald-400/50 bg-emerald-400/10 text-[#10B981]' : 'border-[#E2E6EA] text-[#5B6470] hover:bg-[#F1F3F5]'
                }`}
              >
                {c.brand} ({c.company})
              </button>
            ))}
          </div>
          <div className="flex-1" />
          {selectedMeta && (
            <a
              href={selectedMeta.url}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E2E6EA] text-xs text-[#1F2937] hover:bg-[#F1F3F5]"
            >
              <ExternalLink size={11} /> Open Live Portal
            </a>
          )}
          <button
            onClick={() => void analyzePortal()}
            disabled={analyzing}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1F2937] hover:bg-[#1F2937] text-white text-xs font-bold transition-colors disabled:opacity-40"
          >
            <Brain size={12} /> {analyzing ? 'Analyzing…' : 'Analyze & Map Form with HF AI'}
          </button>
        </div>

        {analysis && (
          <>
            <div className="flex flex-wrap items-center gap-4 mb-3 font-mono text-[11px] text-[#5B6470]">
              <span>COVERAGE <span className="text-[#10B981] tabular-nums">{analysis.coveragePct}%</span></span>
              <span>AVG CONFIDENCE <span className="text-[#0066CC] tabular-nums">{analysis.avgConfidence}%</span></span>
              <span>INFERENCE <span className="text-[#0066CC] tabular-nums">{analysis.inferenceMs}ms</span></span>
              <span>ENGINE <span className="text-[#1F2937]">{analysis.modelStatus}</span></span>
              <span className="flex-1" />
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'high', label: 'High ≥70%' },
                  { id: 'review', label: 'Review <70%' },
                  { id: 'otp', label: 'OTP Gate' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  onClick={() => setConfFilter(f.id)}
                  className={`px-2 py-1 rounded-lg border text-[11px] transition-colors ${
                    confFilter === f.id ? 'border-[#0066CC]/50 bg-[#EBF4FF] text-[#0066CC]' : 'border-[#E2E6EA] text-[#5B6470] hover:bg-[#F1F3F5]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
              <button
                onClick={() => {
                  void navigator.clipboard.writeText(JSON.stringify(analysis.mappings, null, 2));
                  notify('Field mappings copied as JSON');
                }}
                className="px-2 py-1 rounded-lg border border-[#E2E6EA] text-[11px] text-[#1F2937] hover:bg-[#F1F3F5] transition-colors"
              >
                Copy JSON
              </button>
            </div>
            <div className="overflow-x-auto max-h-[420px] overflow-y-auto rounded-md border border-[#E2E6EA]">
              <table className="w-full text-left">
                <thead className="sticky top-0 z-10 bg-[#FFFFFF]/95 backdrop-blur-xl">
                  <tr className="font-mono text-[11px] tracking-widest text-[#5B6470] border-b border-[#E2E6EA]">
                    <th className="pb-2 pr-3">DOM FIELD</th>
                    <th className="pb-2 pr-3">LABEL</th>
                    <th className="pb-2 pr-3">MAPPED SLOT</th>
                    <th className="pb-2 pr-3">CONFIDENCE</th>
                    <th className="pb-2 pr-3">METHOD</th>
                    <th className="pb-2">VALUE FROM PROFILE</th>
                  </tr>
                </thead>
                <tbody>
                  {analysis.mappings
                    .filter((m) => {
                      if (confFilter === 'high') return m.confidence >= 70;
                      if (confFilter === 'review') return m.confidence < 70;
                      if (confFilter === 'otp') return /otp|verification/i.test(m.fieldId + ' ' + m.domLabel + ' ' + (m.matchedSlot ?? ''));
                      return true;
                    })
                    .map((m) => (
                    <tr key={m.fieldId} className="border-b border-[#E2E6EA] text-xs">
                      <td className="py-2 pr-3 font-mono text-[11px] text-[#5B6470]">{m.fieldId}</td>
                      <td className="py-2 pr-3 text-[#1F2937] max-w-[180px] truncate" title={m.domLabel}>{m.domLabel || '—'}</td>
                      <td className="py-2 pr-3">
                        {m.matchedSlot ? (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-400/15 border border-emerald-400/30 text-[#10B981] font-mono text-[11px]">{m.matchedSlot}</span>
                        ) : (
                          <span className="text-[#5B6470] font-mono text-[11px]">unmapped</span>
                        )}
                      </td>
                      <td className="py-2 pr-3 w-28">
                        <div className="flex items-center gap-1.5">
                          <div className="flex-1 h-1.5 rounded-full bg-[#F1F3F5] overflow-hidden">
                            <div
                              className={`h-full rounded-full ${m.confidence >= 70 ? 'bg-emerald-400' : m.confidence >= 45 ? 'bg-[#0066CC]' : 'bg-[#D97706]'}`}
                              style={{ width: `${m.confidence}%` }}
                            />
                          </div>
                          <span className="font-mono text-[11px] text-[#5B6470] w-8 text-right tabular-nums">{m.confidence}%</span>
                        </div>
                      </td>
                      <td className="py-2 pr-3">
                        <span className={`px-1.5 py-0.5 rounded border font-mono text-[11px] ${METHOD_BADGE[m.method] ?? METHOD_BADGE['dom-heuristic']}`}>
                          {METHOD_LABEL[m.method] ?? 'DOM'}
                        </span>
                      </td>
                      <td className="py-2 pr-2 w-[240px]">
                        <input
                          className="w-full bg-[#F8F6F2] border border-[#E2E6EA] rounded px-2 py-1 font-mono text-[11px] text-[#1F2937] outline-none focus:shadow-[0_0_0_2px_#0066CC]"
                          value={valueOverrides[m.fieldId] ?? (m.matchedSlot === 'desiredSalary' && /^\d+$/.test(m.valueToFill) ? formatCurrency(Number(m.valueToFill)) : m.valueToFill)}
                          onChange={(e) => setValueOverrides((v) => ({ ...v, [m.fieldId]: e.target.value }))}
                          title={m.reasoning}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        {!analysis && !analyzing && (
          <div className="text-xs text-[#5B6470] py-6 text-center">
            Pick a portal and run the analyzer — cryptic unseen fields get semantically mapped to your profile slots
          </div>
        )}
        {analyzing && (
          <div className="text-center py-6 font-mono text-xs text-[#0066CC] animate-pulse-soft">EMBEDDING FIELDS · COMPUTING COSINE SIMILARITY · FUSING DOM PRIORS…</div>
        )}
      </div>

      {/* E2E suite */}
      <div className="rounded-md bg-[#F1F3F5] p-5">
        <div className="flex flex-wrap items-center gap-3 mb-4">
          <Cpu size={15} className="text-[#0066CC]" />
          <h3 className="font-display text-sm font-semibold text-[#1F2937]">End-to-End Validation Test Suite</h3>
          <div className="flex-1" />
          <button
            onClick={() => void runSuite()}
            disabled={runningE2e}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1F2937] text-white text-xs font-bold hover:brightness-105 transition-all disabled:opacity-40 glow-violet"
          >
            <Play size={12} /> {runningE2e ? 'Suite Running…' : 'Run Full E2E Suite (Temp Email + HF + Stagehand + DBOS)'}
          </button>
        </div>

        {!profile.fullName.trim() && (
          <div className="text-[11px] text-[#D97706]/80 font-mono mb-3">ⓘ active profile is blank — suite will auto-use the sample demo profile</div>
        )}

        {runningE2e && (
          <div className="text-center py-6 font-mono text-xs text-[#0066CC] animate-pulse-soft">
            CREATING TEMP INBOX · MAPPING 3 UNIQUE PORTALS · PAUSING DBOS AT OTP GATES · EXTRACTING 6-DIGIT CODES · RESUMING WORKFLOWS…
          </div>
        )}

        {e2e && (
          <div className="space-y-3">
            <div className={`flex items-center gap-3 rounded-md border p-3 ${e2e.ok ? 'border-emerald-400/30 bg-emerald-400/5' : 'border-red-400/30 bg-red-400/5'}`}>
              <ProcessIcon state={e2e.ok ? 'success' : 'error'} size={16} />
              <span className="text-sm font-medium text-[#1F2937]">
                {e2e.summary.passed}/{e2e.summary.total} portals passed
              </span>
              <span className="font-mono text-[11px] text-[#5B6470]">
                {e2e.summary.durationMs}ms · inbox {e2e.summary.tempEmailUsed} ({e2e.summary.inboxProvider})
              </span>
            </div>
            {e2e.testCases.map((tc) => (
              <div key={tc.id} className={`rounded-md border p-4 ${tc.status === 'passed' ? 'border-emerald-400/25 bg-[#F8F9FA]' : 'border-red-400/30 bg-red-400/5'}`}>
                <div className="flex flex-wrap items-center gap-2 mb-2">
                  <span className={`px-2 py-0.5 rounded-full border font-mono text-[11px] tracking-widest ${
                    tc.status === 'passed' ? 'border-emerald-400/40 bg-emerald-400/10 text-[#10B981]' : 'border-red-400/40 bg-red-400/10 text-[#BE123C]'
                  }`}>
                    {tc.status.toUpperCase()}
                  </span>
                  <span className="text-sm font-medium text-[#1F2937]">{tc.title}</span>
                  <span className="font-mono text-[11px] text-[#5B6470]">{tc.durationMs}ms</span>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-[#5B6470] mb-2">
                  <span>coverage <span className="text-[#10B981]">{tc.coveragePct}%</span></span>
                  <span>confidence <span className="text-[#0066CC]">{tc.avgConfidence}%</span></span>
                  <span>otp <span className="text-[#D97706]">{tc.otpExtracted ?? '—'}</span></span>
                  <span>confirmation <span className="text-[#10B981]">{tc.confirmationCode ?? '—'}</span></span>
                  <span className="text-[#5B6470]">{tc.workflowId}</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4">
                  {tc.assertions.map((a, i) => (
                    <div key={i} className="flex items-start gap-1.5 text-[11px] py-0.5">
                      <span className="mt-0.5 shrink-0"><ProcessIcon state={a.pass ? 'success' : 'error'} size={11} /></span>
                      <span className={a.pass ? 'text-[#5B6470]' : 'text-[#BE123C]'}>{a.check}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
