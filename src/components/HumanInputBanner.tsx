import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, SendHorizonal } from 'lucide-react';

interface HumanInputQuestion {
  fieldId: string;
  label: string;
  kind: string;
  confidence: number | null;
  inputType: string;
}

interface AwaitingWorkflow {
  workflowId: string;
  jobTitle: string;
  company: string;
  humanInputChallenge: {
    questions: HumanInputQuestion[];
    hint: string;
  } | null;
}

const API_BASE = '';

async function fetchAwaiting(): Promise<AwaitingWorkflow[]> {
  try {
    const res = await fetch(`${API_BASE}/api/workflows/awaiting-input`);
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.workflows) ? data.workflows : [];
  } catch {
    return [];
  }
}

export function HumanInputBanner({ notify }: { notify?: (msg: string) => void }) {
  const [workflows, setWorkflows] = useState<AwaitingWorkflow[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setWorkflows(await fetchAwaiting());
  }, []);

  useEffect(() => {
    void refresh();
    const t = window.setInterval(() => void refresh(), 5000);
    return () => window.clearInterval(t);
  }, [refresh]);

  if (workflows.length === 0) return null;

  const submit = async (wf: AwaitingWorkflow) => {
    const questions = wf.humanInputChallenge?.questions ?? [];
    const answers = questions
      .map((q) => ({ fieldId: q.fieldId, answer: (drafts[`${wf.workflowId}:${q.fieldId}`] ?? '').trim() }))
      .filter((a) => a.answer.length > 0);
    if (answers.length === 0) {
      notify?.('Type at least one answer before submitting');
      return;
    }
    setSubmitting(wf.workflowId);
    try {
      const res = await fetch(`${API_BASE}/api/workflows/${encodeURIComponent(wf.workflowId)}/human-input`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answers }),
      });
      const data = await res.json();
      if (!res.ok || data?.error) {
        notify?.(`Human input rejected: ${data?.error ?? res.status}`);
      } else {
        notify?.('Answers saved to Knowledge Graph — workflow resumed');
        await refresh();
      }
    } catch {
      notify?.('Failed to submit answers — API unreachable');
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <div className="rounded-lg bg-[#FFFBEB] p-4 mb-4 space-y-4" role="alert" aria-label="Workflows needing human input">
      <div className="flex items-center gap-2">
        <span className="w-7 h-7 rounded-full bg-[#F59E0B] flex items-center justify-center shrink-0">
          <AlertTriangle size={14} className="text-white" />
        </span>
        <div>
          <div className="text-sm font-semibold text-[#1F2937]">Needs Human Input</div>
          <div className="text-xs text-[#5B6470]">
            {workflows.length} application{workflows.length > 1 ? 's' : ''} paused — answers are remembered as verified evidence for future applications
          </div>
        </div>
      </div>

      {workflows.map((wf) => {
        const questions = wf.humanInputChallenge?.questions ?? [];
        return (
          <div key={wf.workflowId} className="rounded-md bg-white border border-[#F59E0B]/30 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[13px] font-medium text-[#1F2937] truncate">
                {wf.jobTitle} <span className="text-[#5B6470] font-normal">— {wf.company}</span>
              </div>
              <span className="font-mono text-[11px] text-[#D97706] shrink-0">awaiting_human_input</span>
            </div>
            {wf.humanInputChallenge?.hint && (
              <div className="text-xs text-[#5B6470]">{wf.humanInputChallenge.hint}</div>
            )}
            {questions.map((q) => {
              const key = `${wf.workflowId}:${q.fieldId}`;
              return (
                <label key={q.fieldId} className="block">
                  <span className="block text-[12px] font-medium text-[#5B6470] mb-1">
                    {q.label}
                    {q.confidence != null && (
                      <span className="font-mono text-[11px] text-[#D97706] ml-1.5">conf {Math.round(q.confidence * 100)}%</span>
                    )}
                  </span>
                  {q.inputType === 'textarea' || q.kind.includes('free-text') ? (
                    <textarea
                      value={drafts[key] ?? ''}
                      onChange={(e) => setDrafts((d) => ({ ...d, [key]: e.target.value }))}
                      rows={2}
                      className="w-full bg-[#F1F3F5] border-0 shadow-none rounded-md px-3 py-2 text-sm text-[#1F2937] outline-none transition-all duration-150 focus:bg-white focus:shadow-[0_0_0_2px_#0066CC] resize-none"
                      placeholder="Your answer — saved as reusable evidence"
                    />
                  ) : (
                    <input
                      value={drafts[key] ?? ''}
                      onChange={(e) => setDrafts((d) => ({ ...d, [key]: e.target.value }))}
                      className="w-full bg-[#F1F3F5] border-0 shadow-none rounded-md px-3 py-2 text-sm text-[#1F2937] outline-none transition-all duration-150 focus:bg-white focus:shadow-[0_0_0_2px_#0066CC]"
                      placeholder="Your answer — saved as reusable evidence"
                    />
                  )}
                </label>
              );
            })}
            <div className="flex justify-end pt-1">
              <button
                onClick={() => void submit(wf)}
                disabled={submitting === wf.workflowId}
                className="flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#0066CC] text-white text-xs font-semibold hover:bg-[#0052A3] disabled:opacity-50 transition-colors duration-150"
              >
                <SendHorizonal size={12} />
                {submitting === wf.workflowId ? 'Resuming…' : 'Submit Answers & Resume'}
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
