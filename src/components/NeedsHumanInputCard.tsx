import { useState } from 'react';
import { SendHorizonal, Database } from 'lucide-react';

export interface HumanInputQuestionItem {
  fieldId: string;
  label: string;
  kind?: string;
  confidence?: number | null;
  inputType?: string;
}

/**
 * Avira-styled pause card for genuinely novel screening questions (ONNX bank miss
 * below the 0.84 cosine threshold). Answers are submitted with labels so the
 * server can persist them into the screening memory bank for future applications.
 */
export function NeedsHumanInputCard({
  workflowId,
  company,
  jobTitle,
  questions,
  onSubmitted,
  notify,
}: {
  workflowId: string;
  company: string;
  jobTitle?: string;
  questions: HumanInputQuestionItem[];
  onSubmitted?: () => void;
  notify?: (msg: string) => void;
}) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [saveToBank, setSaveToBank] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const answeredCount = questions.filter((q) => (drafts[q.fieldId] ?? '').trim().length > 0).length;

  const submit = async () => {
    const answers = questions
      .map((q) => ({ fieldId: q.fieldId, label: q.label, answer: (drafts[q.fieldId] ?? '').trim() }))
      .filter((a) => a.answer.length > 0);
    if (answers.length === 0) {
      notify?.('Type at least one answer before submitting');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`/api/workflows/${encodeURIComponent(workflowId)}/human-input`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answers, saveToMemoryBank: saveToBank }),
      });
      const data = await res.json();
      if (!res.ok || data?.error) {
        notify?.(`Answer rejected: ${data?.error ?? res.status}`);
      } else {
        notify?.(saveToBank ? 'Answer saved to Memory Bank — future applications auto-fill' : 'Answer submitted — workflow resumed');
        onSubmitted?.();
      }
    } catch {
      notify?.('Failed to submit answer — API unreachable');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div data-testid={`human-input-card-${workflowId}`} className="rounded-lg bg-white border border-[#E2E8F0] shadow-sm overflow-hidden">
      {/* header */}
      <div className="flex items-center gap-2.5 px-4 py-3 border-b border-[#F1F3F5]">
        <span className="w-2.5 h-2.5 rounded-full bg-[#F59E0B] shrink-0" />
        <div className="flex-1 min-w-0">
          <div className="text-sm font-semibold text-[#0F172A] truncate">Action Needed: Answer Screening Question{questions.length > 1 ? 's' : ''} for {company}</div>
          {jobTitle && <div className="text-[11px] text-[#475569] truncate">{jobTitle}</div>}
        </div>
        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#FFFBEB] text-[#B45309] uppercase tracking-wide shrink-0">Paused</span>
      </div>

      {/* questions */}
      <div className="px-4 py-3 space-y-3">
        {questions.map((q) => (
          <div key={q.fieldId}>
            <label className="block text-xs font-medium text-[#0F172A] mb-1.5 leading-snug" data-testid={`human-input-question-${q.fieldId}`}>
              {q.label}
            </label>
            {q.inputType === 'textarea' ? (
              <textarea
                data-testid={`human-input-answer-${q.fieldId}`}
                rows={2}
                value={drafts[q.fieldId] ?? ''}
                onChange={(e) => setDrafts((d) => ({ ...d, [q.fieldId]: e.target.value }))}
                placeholder="Type your answer — it becomes verified evidence"
                className="w-full px-3 py-2 rounded-md border border-[#E2E8F0] text-sm text-[#0F172A] focus:outline-none focus:border-[#0052CC] focus:ring-1 focus:ring-[#0052CC]/30 resize-y"
              />
            ) : (
              <input
                data-testid={`human-input-answer-${q.fieldId}`}
                type="text"
                value={drafts[q.fieldId] ?? ''}
                onChange={(e) => setDrafts((d) => ({ ...d, [q.fieldId]: e.target.value }))}
                placeholder="Type your answer — it becomes verified evidence"
                className="w-full px-3 py-2 rounded-md border border-[#E2E8F0] text-sm text-[#0F172A] focus:outline-none focus:border-[#0052CC] focus:ring-1 focus:ring-[#0052CC]/30"
              />
            )}
          </div>
        ))}
        <div className="text-[11px] text-[#475569]">Questions below the ONNX similarity threshold (&lt; 0.84) always pause — genuinely new answers only.</div>
      </div>

      {/* footer */}
      <div className="flex items-center gap-3 px-4 py-3 border-t border-[#F1F3F5] bg-[#F8FAFC]">
        <label className="flex items-center gap-2 cursor-pointer select-none flex-1 min-w-0" data-testid="save-to-bank-label">
          <input
            data-testid="save-to-bank-checkbox"
            type="checkbox"
            checked={saveToBank}
            onChange={(e) => setSaveToBank(e.target.checked)}
            className="w-3.5 h-3.5 accent-[#0052CC]"
          />
          <span className="text-[11px] text-[#475569] flex items-center gap-1 truncate">
            <Database size={11} className="shrink-0" />
            Save answer to Memory Bank for future applications
          </span>
        </label>
        <button
          data-testid={`human-input-submit-${workflowId}`}
          onClick={() => void submit()}
          disabled={submitting || answeredCount === 0}
          className="flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#0052CC] text-white text-xs font-semibold hover:bg-[#0747A6] disabled:opacity-40 disabled:cursor-not-allowed transition-colors shrink-0"
        >
          <SendHorizonal size={12} />
          {submitting ? 'Submitting…' : 'Submit & Resume'}
        </button>
      </div>
    </div>
  );
}
