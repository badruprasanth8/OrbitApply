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
            {workflows.length} application{workflows.length > 1 ? 's' : ''} paused on questions the ONNX memory bank has never seen
          </div>
        </div>
      </div>

      {workflows.map((wf) => (
        <NeedsHumanInputCard
          key={wf.workflowId}
          workflowId={wf.workflowId}
          company={wf.company}
          jobTitle={wf.jobTitle}
          questions={wf.humanInputChallenge?.questions ?? []}
          onSubmitted={() => void refresh()}
          notify={notify}
        />
      ))}
    </div>
  );
}
