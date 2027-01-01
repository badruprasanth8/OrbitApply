import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { NeedsHumanInputCard } from './NeedsHumanInputCard';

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
  status?: string;
  jobUrl?: string;
  captchaDetected?: boolean;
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

/**
 * Polling container for workflows paused at genuinely novel screening questions.
 * Renders one NeedsHumanInputCard per paused workflow — answers optionally persist
 * into the ONNX screening memory bank so future applications auto-fill at >= 0.84.
 */
export function HumanInputBanner({ notify }: { notify?: (msg: string) => void }) {
  const [workflows, setWorkflows] = useState<AwaitingWorkflow[]>([]);

  async function resolveExternal(workflowId: string, outcome: 'submitted' | 'abandoned') {
    try {
      await fetch(`${API_BASE}/api/workflows/${workflowId}/resolve-external`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ outcome }),
      });
    } finally {
      await refresh();
    }
  }

  const refresh = useCallback(async () => {
    setWorkflows(await fetchAwaiting());
  }, []);

  useEffect(() => {
    void refresh();
    const t = window.setInterval(() => void refresh(), 5000);
    return () => window.clearInterval(t);
  }, [refresh]);

  if (workflows.length === 0) return null;

  return (
    <div className="mb-4 space-y-3" role="alert" aria-label="Workflows needing human input">
      <div className="flex items-center gap-2">
        <span className="w-7 h-7 rounded-full bg-[#F59E0B] flex items-center justify-center shrink-0">
          <AlertTriangle size={14} className="text-white" />
        </span>
        <div>
          <div className="text-sm font-semibold text-[#0F172A]">Needs Human Input</div>
          <div className="text-xs text-[#475569]">
            {workflows.length} application{workflows.length > 1 ? 's' : ''} paused on questions your saved answers have never covered
          </div>
        </div>
      </div>

      {workflows.map((wf) => {
        // Captcha / unverified-submission pauses are not question sets — the
        // human action is in the browser, not in this dashboard. Surface them
        // loudly with a direct link to the posting so the user can finish what
        // the automation honestly could not.
        if (wf.status === 'awaiting_human_captcha' || wf.status === 'awaiting_human_review') {
          return (
            <div key={wf.workflowId} className="rounded-xl border border-[#F59E0B]/40 bg-white px-4 py-3 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-[#0F172A]">
                    {wf.captchaDetected || wf.status === 'awaiting_human_captcha' ? 'Human verification wall — browser is waiting for you' : 'Application needs your review'}
                  </div>
                  <div className="text-xs text-[#475569] mt-1">
                    {wf.jobTitle} · {wf.company} — everything fillable was filled; the portal asked for a human before it would accept the submission. Nothing was booked as applied — the ledger stays honest.
                  </div>
                </div>
                <div className="flex shrink-0 flex-col gap-1.5">
                  {wf.jobUrl && /^https?:\/\//.test(wf.jobUrl) ? (
                    <a
                      href={wf.jobUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-lg bg-[#1D4ED8] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1E40AF] text-center"
                    >
                      Open posting →
                    </a>
                  ) : null}
                  {/* close-out affordances (#371): without these the workflow
                      surfaced here forever — the banner was a dead-end even
                      after the user finished in the browser. both are honest
                      attestations, recorded as such server-side. */}
                  <button
                    type="button"
                    onClick={() => void resolveExternal(wf.workflowId, 'submitted')}
                    className="rounded-lg bg-[#047857] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#065F46]"
                  >
                    I submitted it ✓
                  </button>
                  <button
                    type="button"
                    onClick={() => void resolveExternal(wf.workflowId, 'abandoned')}
                    className="rounded-lg border border-[#E2E8F0] px-3 py-1.5 text-xs font-medium text-[#64748B] hover:bg-[#F1F3F5]"
                  >
                    Abandoned
                  </button>
                </div>
              </div>
            </div>
          );
        }
        return (
          <NeedsHumanInputCard
            key={wf.workflowId}
            workflowId={wf.workflowId}
            company={wf.company}
            jobTitle={wf.jobTitle}
            questions={wf.humanInputChallenge?.questions ?? []}
            onSubmitted={() => void refresh()}
            notify={notify}
          />
        );
      })}
    </div>
  );
}
