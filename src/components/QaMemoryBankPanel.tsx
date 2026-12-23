import { useCallback, useEffect, useState } from 'react';
import { FileCheck, Plus, Trash2, Check, X } from 'lucide-react';

interface QaEntry {
  id: string;
  questionText: string;
  answerText: string;
  category: string | null;
  usageCount: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * Saved Screening Answers — the Q&A memory bank editor. Answers saved here
 * auto-fill matching screening questions on future application forms
 * (semantic match, never guessed). Users can view, add, and delete entries.
 */
export function QaMemoryBankPanel({ notify }: { notify: (msg: string) => void }) {
  const [entries, setEntries] = useState<QaEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [adding, setAdding] = useState(false);
  const [showForm, setShowForm] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/qa-memory/bank');
      const data = await res.json();
      setEntries(Array.isArray(data?.entries) ? data.entries : []);
    } catch {
      /* server offline */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const add = async () => {
    if (!question.trim() || !answer.trim()) {
      notify('Both the question and your answer are required');
      return;
    }
    setAdding(true);
    try {
      const res = await fetch('/api/qa-memory/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: question.trim(), answer: answer.trim() }),
      });
      const data = await res.json();
      if (!res.ok || data?.error) {
        notify(`Could not save answer: ${data?.error ?? res.status}`);
      } else {
        notify('Answer saved — it will auto-fill matching questions on future forms');
        setQuestion('');
        setAnswer('');
        setShowForm(false);
        await refresh();
      }
    } catch {
      notify('Could not save answer — server unreachable');
    } finally {
      setAdding(false);
    }
  };

  const remove = async (entry: QaEntry) => {
    if (!window.confirm(`Delete the saved answer for "${entry.questionText}"?`)) return;
    try {
      const res = await fetch(`/api/qa-memory/bank/${entry.id}`, { method: 'DELETE' });
      if (!res.ok) {
        notify('Delete failed — server error');
        return;
      }
      notify('Saved answer deleted');
      await refresh();
    } catch {
      notify('Delete failed — server unreachable');
    }
  };

  return (
    <div data-testid="qa-memory-panel" className="surface-card p-5 space-y-4">
      <div className="flex items-center gap-2.5">
        <span className="w-8 h-8 rounded-lg bg-[#EBF4FF] text-[#0052CC] flex items-center justify-center shrink-0">
          <FileCheck size={15} />
        </span>
        <div className="flex-1 min-w-0">
          <div className="text-sm font-semibold text-[#0F172A]">Saved Screening Answers</div>
          <div className="text-[11px] text-[#475569]">
            Reused across application forms — semantically matched, never guessed. Examples: notice period, work authorization, salary expectations.
          </div>
        </div>
        <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-[#F1F3F5] text-[#475569]">{entries.length}</span>
      </div>

      {loading ? (
        <div className="text-xs text-[#475569] py-2">Loading saved answers…</div>
      ) : entries.length === 0 ? (
        <div className="text-xs text-[#475569] py-3 leading-relaxed rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] px-3">
          Nothing saved yet. Answers appear here automatically when you save them while filling forms — or add your own below.
        </div>
      ) : (
        <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
          {entries.map((entry) => (
            <div key={entry.id} data-testid={`qa-row-${entry.id}`} className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2.5">
              <div className="flex items-start gap-2">
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-semibold text-[#0F172A]">{entry.questionText}</div>
                  <div className="text-[13px] text-[#334155] mt-0.5">{entry.answerText}</div>
                  <div className="text-[10px] text-[#94A3B8] mt-1">
                    {entry.usageCount > 1 ? `used ${entry.usageCount}× · ` : ''}saved {new Date(entry.createdAt).toLocaleDateString()}
                    {entry.category ? ` · ${entry.category}` : ''}
                  </div>
                </div>
                <button
                  data-testid={`qa-delete-${entry.id}`}
                  onClick={() => void remove(entry)}
                  className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#991B1B] hover:bg-red-50 transition-colors shrink-0"
                  title="Delete this saved answer"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {showForm ? (
        <div className="rounded-lg border border-[#0052CC]/25 bg-[#F8FAFC] p-3 space-y-2.5" data-testid="qa-add-form">
          <div>
            <label className="block text-[11px] font-medium text-[#475569] mb-1">Screening question</label>
            <input
              className="w-full bg-white border border-[#E2E8F0] rounded-md px-3 py-2 text-sm text-[#0F172A] outline-none focus:border-[#0052CC]"
              placeholder="e.g. What is your notice period?"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              data-testid="qa-question-input"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#475569] mb-1">Your answer</label>
            <input
              className="w-full bg-white border border-[#E2E8F0] rounded-md px-3 py-2 text-sm text-[#0F172A] outline-none focus:border-[#0052CC]"
              placeholder="e.g. 30 days"
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              data-testid="qa-answer-input"
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => void add()}
              disabled={adding}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0052CC] text-white text-xs font-semibold hover:bg-[#0747A6] transition-colors disabled:opacity-40"
              data-testid="qa-save-btn"
            >
              <Check size={12} /> {adding ? 'Saving…' : 'Save answer'}
            </button>
            <button
              onClick={() => { setShowForm(false); setQuestion(''); setAnswer(''); }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#E2E8F0] text-[#334155] text-xs hover:bg-[#F1F5F9] transition-colors"
            >
              <X size={12} /> Cancel
            </button>
          </div>
        </div>
      ) : (
        <button
          onClick={() => setShowForm(true)}
          className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-dashed border-[#CBD5E1] text-[#0052CC] text-xs font-medium hover:border-[#0052CC] hover:bg-[#EFF6FF] transition-colors w-full justify-center"
          data-testid="qa-add-btn"
        >
          <Plus size={13} /> Add a screening answer
        </button>
      )}
    </div>
  );
}
