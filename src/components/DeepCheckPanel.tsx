// deep-check panel — per-requirement verdicts for one job. the free counter
// to pay-per-check scanners: every verdict carries resume-line evidence that
// the server verified is actually in the resume. no line, no claim.
import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, AlertCircle, XCircle, Loader2, ShieldCheck } from 'lucide-react';
import type { JobListing, ResumeProfile } from '../types';

type RequirementVerdict = {
  requirement: string;
  importance: 'must-have' | 'nice-to-have';
  verdict: 'met' | 'partly-met' | 'missing';
  evidence: string;
  evidenceKind?: 'quote' | 'skills-list';
  note: string;
};

// progressive rows: extraction renders the skeleton immediately, verdicts
// fill in batch by batch (#245 — the timeout-wall fix). a row the judge
// never returned for is pending, never silently missing.
type ProgressiveRow = {
  requirement: string;
  importance: 'must-have' | 'nice-to-have';
  verdict: RequirementVerdict | null;
};

const VERDICT_STYLE = {
  met: { icon: CheckCircle2, cls: 'text-emerald-600', bg: 'bg-emerald-400/10', label: 'met' },
  'partly-met': { icon: AlertCircle, cls: 'text-amber-600', bg: 'bg-amber-400/10', label: 'partly' },
  missing: { icon: XCircle, cls: 'text-rose-500', bg: 'bg-rose-400/10', label: 'missing' },
} as const;

export function DeepCheckPanel({ job, profile }: { job: JobListing; profile: ResumeProfile }) {
  const [state, setState] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  // verdicts are judgments about one specific resume — a profile switch
  // leaves the panel mounted for the same job and would keep showing the
  // previous resume's verdicts. reset on identity change.
  const profileRef = useRef(profile);
  useEffect(() => {
    if (profileRef.current !== profile) {
      profileRef.current = profile;
      setState('idle');
      setErrorMsg('');
    }
  }, [profile]);
  const [rows, setRows] = useState<ProgressiveRow[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [batchWarning, setBatchWarning] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const run = async () => {
    setState('loading');
    setErrorMsg('');
    setRows([]);
    const payload = { title: job.title, company: job.company, description: job.description };
    try {
      // phase 1 — extraction: small inference over the JD alone. even on the
      // weakest local model this finishes fast, and the requirement skeleton
      // renders immediately instead of the user staring at a spinner wall.
      const extRes = await fetch('/api/jobs/deep-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ job: payload, profile, mode: 'extract' }),
      });
      const ext = await extRes.json();
      if (!extRes.ok || !ext?.ok || !Array.isArray(ext.requirements) || ext.requirements.length === 0) {
        setErrorMsg(ext?.error ?? `check failed (${extRes.status})`);
        setState('error');
        return;
      }
      const skeleton: ProgressiveRow[] = ext.requirements.map((r: { requirement: string; importance: string }) => ({
        requirement: r.requirement,
        importance: r.importance === 'must-have' ? 'must-have' : 'nice-to-have',
        verdict: null,
      }));
      setRows(skeleton);
      setTruncated(false);

      // phase 2 — judgment in batches of 3: each inference is small enough
      // to finish well inside the budget on CPU inference, and rows fill in
      // as they arrive. a failed batch marks its rows honestly — partial
      // truth beats a total timeout.
      let anyTruncated = false;
      let anyFailure = false;
      for (let i = 0; i < skeleton.length; i += 3) {
        const batch = skeleton.slice(i, i + 3).map((r) => ({ requirement: r.requirement, importance: r.importance }));
        try {
          const jres = await fetch('/api/jobs/deep-check', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ job: payload, profile, mode: 'judge', requirements: batch }),
          });
          const judged = await jres.json();
          if (!jres.ok || !judged?.ok || !Array.isArray(judged.requirements)) {
            anyFailure = true;
            continue;
          }
          if (judged.inputTruncated) anyTruncated = true;
          // rows pin back by requirement TEXT, never position — the server
          // aligns verdicts textually because small models skip and reorder.
          // rows the judge didn't return stay pending, honestly unchecked.
          setRows((prev) => {
            const next = [...prev];
            for (const v of judged.requirements as RequirementVerdict[]) {
              const idx = next.findIndex((row, k) => k >= i && k < i + 3 && row.requirement === v.requirement && row.verdict === null);
              if (idx >= 0) next[idx] = { ...next[idx], verdict: v };
            }
            return next;
          });
        } catch {
          anyFailure = true;
        }
      }
      setTruncated(anyTruncated);
      if (anyFailure) setBatchWarning('some batches failed — unchecked requirements are marked below, rerun to retry');
      setState('done');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'network error');
      setState('error');
    }
  };

  if (state === 'idle' || state === 'error') {
    return (
      <div className="mt-3 pt-3 border-t border-[#E2E8F0]">
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={run}
            data-testid="deep-check-run"
            className="flex items-center gap-1.5 px-3 py-3 md:py-1.5 rounded-lg bg-[#EEEDFE] hover:bg-[#EEEDFE]/70 text-[#0052CC] text-xs font-semibold transition-colors"
            title="AI checks each job requirement against your resume — every verdict must cite a real resume line"
          >
            <ShieldCheck size={13} /> Deep check requirements
          </button>
          <span className="text-[10px] font-mono text-[#94A3B8]">free, unlimited — evidence-verified</span>
        </div>
        {state === 'error' && <div className="mt-2 text-xs text-rose-500">{errorMsg}</div>}
      </div>
    );
  }

  if (state === 'loading' && rows.length === 0) {
    return (
      <div className="mt-3 pt-3 border-t border-[#E2E8F0] flex items-center gap-2 text-xs text-[#475569]">
        <Loader2 size={13} className="animate-spin" /> extracting the requirements…
      </div>
    );
  }

  if (rows.length === 0) return null;
  // counts aggregate only verdicted rows — pending rows are unchecked, never
  // silently counted as missing (the honest partial state)
  const verdicted = rows.filter((r) => r.verdict !== null).map((r) => r.verdict!);
  const pending = rows.length - verdicted.length;
  const counts = {
    met: verdicted.filter((v) => v.verdict === 'met').length,
    partly: verdicted.filter((v) => v.verdict === 'partly-met').length,
    missing: verdicted.filter((v) => v.verdict === 'missing').length,
    mustMissing: verdicted.filter((v) => v.verdict === 'missing' && v.importance === 'must-have').length,
    total: rows.length,
  };
  return (
    <div className="mt-3 pt-3 border-t border-[#E2E8F0]" data-testid="deep-check-results">
      <div className="flex items-center gap-2 mb-2 flex-wrap">
        <span className="font-mono text-[11px] tracking-widest text-[#475569]">REQUIREMENT CHECK</span>
        <span className="text-[11px] font-mono tabular-nums">
          <span className="text-emerald-600">{counts.met} met</span>
          <span className="text-[#94A3B8]"> · </span>
          <span className="text-amber-600">{counts.partly} partly</span>
          <span className="text-[#94A3B8]"> · </span>
          <span className="text-rose-500">{counts.missing} missing</span>
        </span>
        {truncated && (
          <span className="text-[10px] text-amber-600" title="Your resume or the job description exceeded the check's input budget — evidence past the cutoff was not visible, so some verdicts may be falsely missing">
            partial input — long resume truncated
          </span>
        )}
        {pending > 0 && state === 'done' && (
          <span className="text-[10px] text-[#94A3B8]">{pending} unchecked</span>
        )}
        {batchWarning && state === 'done' && (
          <span className="text-[10px] text-amber-600" title={batchWarning}>partial — some batches failed</span>
        )}
        {counts.mustMissing > 0 && (
          <span className="px-1.5 py-0.5 rounded bg-rose-400/15 text-rose-600 text-[10px] font-mono">
            {counts.mustMissing} must-have missing
          </span>
        )}
        <button onClick={() => setState('idle')} className="ml-auto text-[10px] font-mono text-[#94A3B8] hover:text-[#475569]">close</button>
      </div>
      <div className="space-y-1.5">
        {rows.map((row, i) => {
          if (!row.verdict) {
            // pending row — the skeleton the progressive path exists for
            return (
              <div key={i} className="rounded-lg px-2.5 py-2 bg-[#F1F5F9]" data-testid={`deep-check-req-${i}`}>
                <div className="flex items-start gap-2">
                  <Loader2 size={13} className="text-[#94A3B8] mt-0.5 shrink-0 animate-spin" />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs text-[#475569] font-medium">
                      {row.requirement}
                      {row.importance === 'must-have' && <span className="ml-1.5 text-[9px] font-mono text-rose-500 align-middle">MUST</span>}
                      <span className="ml-1.5 text-[9px] font-mono text-[#94A3B8] align-middle">checking…</span>
                    </div>
                  </div>
                </div>
              </div>
            );
          }
          const r = { ...row.verdict, requirement: row.requirement, importance: row.importance };
          const style = VERDICT_STYLE[r.verdict];
          const Icon = style.icon;
          return (
            <div key={i} className={`rounded-lg px-2.5 py-2 ${style.bg}`} data-testid={`deep-check-req-${i}`}>
              <div className="flex items-start gap-2">
                <Icon size={13} className={`${style.cls} mt-0.5 shrink-0`} />
                <div className="min-w-0 flex-1">
                  <div className="text-xs text-[#0F172A] font-medium">
                    {r.requirement}
                    {r.importance === 'must-have' && <span className="ml-1.5 text-[9px] font-mono text-rose-500 align-middle">MUST</span>}
                  </div>
                  {r.evidence && (r.evidenceKind === 'skills-list' ? (
                    // skills-rescue evidence is derived, not a resume quote —
                    // rendering it in quote styling would imply verbatim text
                    // the resume doesn't contain. the honesty layer extends to
                    // how evidence is presented, not just how it's verified.
                    <div className="text-[11px] text-[#475569] mt-0.5 pl-2 border-l-2 border-amber-400/40">{r.evidence}</div>
                  ) : (
                    <div className="text-[11px] text-[#475569] mt-0.5 border-l-2 border-[#0052CC]/30 pl-2 italic">“{r.evidence}”</div>
                  ))}
                  {r.note && <div className="text-[10px] text-[#94A3B8] mt-0.5">{r.note}</div>}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
