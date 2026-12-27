/**
 * Structured interactive insight card — rendered in the AI Editor chat pane
 * when read-only subagents (Interview & Offer, Job Tailor) generate STAR
 * stories, honest-gap defense scripts or skill-gap diffs. Gives immediate,
 * tangible UI output: section headers, verified metric badges, and a
 * copy-ready talking-points serialization.
 */
import { useState } from 'react';
import { Copy, Check, ShieldCheck, AlertTriangle, Sparkles } from 'lucide-react';

export interface InsightStory {
  title: string;
  situation: string;
  action: string;
  result: string;
  evidence: string;
  metrics: string[];
}

export interface InsightPayload {
  kind: 'interview-prep' | 'skill-gap';
  title: string;
  stories?: InsightStory[];
  gapDefense?: { gaps: string[]; script: string } | null;
  emphasized?: string[];
  missing?: string[];
  script?: string;
}

function serialize(i: InsightPayload): string {
  const lines: string[] = [i.title, ''];
  if (i.kind === 'interview-prep') {
    for (const s of i.stories ?? []) {
      lines.push(`STAR — ${s.title}`);
      lines.push(`  Situation/Task: ${s.situation}`);
      lines.push(`  Action: ${s.action}`);
      lines.push(`  Result: ${s.result}`);
      lines.push('');
    }
    if (i.gapDefense) {
      lines.push(`Honest gap defense (${i.gapDefense.gaps.join(', ')}): ${i.gapDefense.script}`);
    }
  } else {
    if (i.emphasized?.length) lines.push(`Verified matches: ${i.emphasized.join(', ')}`);
    if (i.missing?.length) lines.push(`Honest gaps: ${i.missing.join(', ')}`);
    if (i.script) lines.push('', i.script);
  }
  return lines.join('\n').trim();
}

export function InsightCard({ insight }: { insight: InsightPayload }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(serialize(insight));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch { /* clipboard permission — button state stays honest */ }
  };

  return (
    <div className="mt-2 rounded-xl border border-[#DBEAFE] bg-gradient-to-b from-[#F8FBFF] to-white overflow-hidden" data-testid="insight-card">
      <div className="flex items-center gap-2 px-3 py-2 bg-[#EFF6FF] border-b border-[#DBEAFE]">
        <Sparkles size={12} className="text-[#0052CC] shrink-0" />
        <span className="flex-1 min-w-0 text-[11.5px] font-semibold text-[#0F172A] truncate">{insight.title}</span>
        <button
          onClick={() => void copy()}
          data-testid="copy-talking-points"
          className="flex items-center gap-1 px-2 py-1 rounded-lg bg-[#0052CC] text-white text-[10px] font-medium hover:bg-[#0043A6] transition-colors shrink-0"
        >
          {copied ? <Check size={10} /> : <Copy size={10} />}
          {copied ? 'Copied' : 'Copy Talking Points'}
        </button>
      </div>

      <div className="px-3 py-2.5 space-y-2.5">
        {insight.kind === 'interview-prep' && (
          <>
            {(insight.stories ?? []).map((story, idx) => (
              <div key={idx} className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-2" data-testid="star-story-card">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[11px] font-bold text-[#0F172A]">{story.title}</span>
                  {story.metrics.map((m) => (
                    <span key={m} className="px-1.5 py-0.5 rounded-md bg-[#ECFDF5] text-[#059669] text-[9px] font-mono font-bold" title="Verified metric from your resume">
                      {m} ✓
                    </span>
                  ))}
                </div>
                <div className="mt-1.5 space-y-1 text-[10.5px] leading-relaxed">
                  <div><span className="font-semibold text-[#0052CC]">Situation/Task — </span><span className="text-[#334155]">{story.situation}</span></div>
                  <div><span className="font-semibold text-[#0052CC]">Action — </span><span className="text-[#334155]">{story.action}</span></div>
                  <div><span className="font-semibold text-[#0052CC]">Result — </span><span className="text-[#334155]">{story.result}</span></div>
                </div>
              </div>
            ))}
            {insight.gapDefense && (
              <div className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-2" data-testid="gap-defense-card">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#92400E]">
                  <AlertTriangle size={11} /> Honest gap defense — {insight.gapDefense.gaps.join(', ')}
                </div>
                <p className="mt-1 text-[10.5px] text-[#78350F] leading-relaxed">{insight.gapDefense.script}</p>
              </div>
            )}
          </>
        )}

        {insight.kind === 'skill-gap' && (
          <>
            {(insight.emphasized?.length ?? 0) > 0 && (
              <div>
                <div className="flex items-center gap-1 text-[10px] font-semibold text-[#059669] mb-1"><ShieldCheck size={10} /> Verified matches — moved forward</div>
                <div className="flex flex-wrap gap-1">
                  {insight.emphasized!.map((sk) => (
                    <span key={sk} className="px-1.5 py-0.5 rounded-md bg-[#ECFDF5] text-[#059669] text-[9.5px] font-medium">{sk}</span>
                  ))}
                </div>
              </div>
            )}
            {(insight.missing?.length ?? 0) > 0 && (
              <div>
                <div className="flex items-center gap-1 text-[10px] font-semibold text-[#B45309] mb-1"><AlertTriangle size={10} /> Honest gaps — never claim these</div>
                <div className="flex flex-wrap gap-1">
                  {insight.missing!.map((k) => (
                    <span key={k} className="px-1.5 py-0.5 rounded-md bg-[#FFFBEB] text-[#B45309] text-[9.5px] font-medium border border-[#FDE68A]">{k}</span>
                  ))}
                </div>
                <GapQuestions gaps={insight.missing!} />
              </div>
            )}
            {insight.script && <p className="text-[10.5px] text-[#475569] leading-relaxed border-t border-[#F1F5F9] pt-1.5">{insight.script}</p>}
          </>
        )}
      </div>
    </div>
  );
}

/**
 * Question-first enrichment: instead of silently accepting a gap, ask the
 * user whether they actually have the experience — real careers rarely fit in
 * one resume, and a genuine answer both closes the tailoring loop and gets
 * banked for future application forms. Never claims anything the user did
 * not type themselves.
 */
function GapQuestions({ gaps }: { gaps: string[] }) {
  const [open, setOpen] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<Record<string, boolean>>({});
  const shown = gaps.slice(0, 3);

  const save = async (skill: string) => {
    const answer = (answers[skill] ?? '').trim();
    if (!answer) return;
    try {
      const res = await fetch('/api/qa-memory/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: `Do you have experience with ${skill}?`, answer }),
      });
      if (res.ok) setSaved((cur) => ({ ...cur, [skill]: true }));
    } catch { /* best-effort — the input stays so nothing is lost */ }
  };

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-1.5 text-[10px] font-medium text-[#0052CC] hover:underline">
        Have experience with any of these? Answer once — reused in future applications
      </button>
    );
  }
  return (
    <div className="mt-1.5 space-y-1.5">
      {shown.map((skill) => (
        <div key={skill}>
          {saved[skill] ? (
            <p className="text-[10px] text-[#059669] flex items-center gap-1"><Check size={10} /> {skill} — answer saved to your memory bank</p>
          ) : (
            <div className="flex gap-1">
              <input
                aria-label={`Your experience with ${skill}`}
                value={answers[skill] ?? ''}
                onChange={(e) => setAnswers((cur) => ({ ...cur, [skill]: e.target.value }))}
                onKeyDown={(e) => { if (e.key === 'Enter') void save(skill); }}
                placeholder={`Your real experience with ${skill} (or leave empty)`}
                className="flex-1 rounded-md border border-[#E2E8F0] px-2 py-1 text-[10.5px] focus:outline-none focus:border-[#0052CC]"
              />
              <button type="button" onClick={() => void save(skill)} className="rounded-md bg-[#0052CC] px-2 py-1 text-[10px] font-medium text-white disabled:opacity-40" disabled={!(answers[skill] ?? '').trim()}>Save</button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
