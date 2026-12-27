import { useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Sparkles, RotateCcw, RefreshCcw, Send, Check, AlertTriangle } from 'lucide-react';
import { FlockingDotsCanvas } from './FlockingDotsCanvas';

/**
 * AI Resume Editor — the conversational front-end of the session-scoped MCP
 * tool registry. The LLM never mutates the resume directly: every edit is a
 * validated tool execution returned by POST /api/ai/resume-copilot and applied
 * here through the profile history stack, so Undo/Redo stay coherent.
 */

export interface CopilotPatch {
  design?: Record<string, unknown>;
  profile?: {
    experienceOp?: { id: string | null; role: string; company?: string; duration?: string; highlights?: string[] };
    addSkill?: string;
    polishBullets?: { experienceId: string | null };
    rewriteBullets?: Record<string, string[]>;
    showPhoto?: boolean;
  };
}

interface ToolRun {
  id: number;
  summary: string;
  engine: string;
  ok: boolean;
}

const SUGGESTIONS = [
  'Switch to serif font',
  'Change accent color to Emerald',
  '2-column layout',
  'Polish bullets',
  'Tighten to 1 page',
];

export function OrbitAiCopilot({
  profileId,
  applyPatch,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
}: {
  profileId: string;
  applyPatch: (patch: CopilotPatch) => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
}) {
  // One session per mounted copilot instance per profile — server-side the
  // revision/undo state is keyed `${sessionId}:${profileId}`, so two open
  // profiles can never share mutation state.
  const sessionId = useMemo(() => crypto.randomUUID(), []);
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const [runs, setRuns] = useState<ToolRun[]>([]);
  const [error, setError] = useState<string | null>(null);
  const revisionRef = useRef<number | null>(null);
  const runCounter = useRef(0);

  const send = async (rawMessage: string) => {
    const message = rawMessage.trim();
    if (!message || thinking) return;
    setThinking(true);
    setError(null);
    setInput('');

    const fire = async (withRevision: boolean) => {
      const res = await fetch('/api/ai/resume-copilot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          profileId,
          message,
          ...(withRevision && revisionRef.current !== null ? { expectedRevision: revisionRef.current } : {}),
        }),
      });
      return { status: res.status, json: await res.json() };
    };

    try {
      let out = await fire(true);
      if (out.status === 409) out = await fire(false); // resync: session state moved on

      if (!out.json?.ok) {
        setError(out.json?.error ?? 'AI editor request failed');
        return;
      }

      if (Array.isArray(out.json.results) && out.json.results.length > 0) {
        for (const r of out.json.results) {
          if (typeof r.revision === 'number') revisionRef.current = r.revision;
          if (r.error) {
            setError(r.error);
            continue;
          }
          if (!r.noOp && r.patch && Object.keys(r.patch).length > 0) {
            applyPatch(r.patch as CopilotPatch);
          }
          runCounter.current += 1;
          setRuns((prev) => [
            { id: runCounter.current, summary: r.summary ?? r.tool, engine: out.json.engine, ok: !r.error },
            ...prev.slice(0, 2),
          ]);
        }
      } else if (out.json.message) {
        runCounter.current += 1;
        setRuns((prev) => [
          { id: runCounter.current, summary: out.json.message, engine: 'none', ok: true },
          ...prev.slice(0, 2),
        ]);
      }
    } catch {
      setError('AI editor unreachable — is the resume-scan server running?');
    } finally {
      setThinking(false);
    }
  };

  return (
    <div className="rounded-xl border border-[#E2E8F0] bg-white overflow-hidden" style={{ boxShadow: '0 1px 2px rgba(16,24,40,0.04), 0 8px 24px -4px rgba(16,24,40,0.05)' }}>
      {/* flocking dots header */}
      <div className="relative h-16 bg-[#F8FAFC] border-b border-[#E2E8F0]">
        <FlockingDotsCanvas thinking={thinking} />
        <div className="absolute inset-x-0 bottom-0 flex items-center justify-between px-3 pb-1.5 pointer-events-none">
          <div className="flex items-center gap-1.5">
            <Sparkles size={12} className="text-[#0052CC]" />
            <span className="font-mono text-[10px] tracking-widest uppercase text-[#475569]">AI Resume Editor</span>
          </div>
          <AnimatePresence>
            {thinking && (
              <motion.span
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="font-mono text-[10px] text-[#0052CC]"
              >
                applying via MCP tools…
              </motion.span>
            )}
          </AnimatePresence>
        </div>
      </div>

      <div className="p-3">
        {/* input row */}
        <div className="flex items-center gap-1.5">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') void send(input); }}
            placeholder="Restyle, tighten, polish — ask AI Editor"
            disabled={thinking}
            className="flex-1 min-w-0 bg-[#F1F3F5] border-0 rounded-md px-3 py-2 text-xs text-[#0F172A] outline-none transition-all focus:bg-white focus:shadow-[0_0_0_2px_#0052CC] placeholder:text-[#9AA3AF] disabled:opacity-60"
          />
          <button
            onClick={() => void send(input)}
            disabled={thinking || !input.trim()}
            className="p-2 rounded-md bg-[#0052CC] text-white hover:bg-[#0043A8] transition-colors disabled:opacity-40 shrink-0"
            aria-label="Send to AI editor"
          >
            <Send size={13} />
          </button>
          <button
            onClick={onUndo}
            disabled={!canUndo}
            className="p-2 rounded-md border border-[#E2E8F0] text-[#475569] hover:bg-[#F8FAFC] transition-colors disabled:opacity-30 shrink-0"
            aria-label="Undo"
            title="Undo last change"
          >
            <RotateCcw size={13} />
          </button>
          <button
            onClick={onRedo}
            disabled={!canRedo}
            className="p-2 rounded-md border border-[#E2E8F0] text-[#475569] hover:bg-[#F8FAFC] transition-colors disabled:opacity-30 shrink-0"
            aria-label="Redo"
            title="Redo"
          >
            <RefreshCcw size={13} />
          </button>
        </div>

        {/* suggestion chips */}
        <div className="flex flex-wrap gap-1.5 mt-2">
          {SUGGESTIONS.map((s) => (
            <button
              key={s}
              onClick={() => void send(s)}
              disabled={thinking}
              className="px-2.5 py-1 rounded-full border border-[#E2E8F0] text-[11px] text-[#475569] hover:border-[#0052CC] hover:text-[#0052CC] transition-colors disabled:opacity-40"
            >
              {s}
            </button>
          ))}
        </div>

        {/* tool-run badges */}
        <AnimatePresence>
          {runs.map((run) => (
            <motion.div
              key={run.id}
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="flex items-start gap-1.5 mt-2 text-[11px] text-[#0F172A]"
            >
              <Check size={12} className="text-[#10B981] mt-0.5 shrink-0" />
              <span className="min-w-0">
                {run.summary}
                {run.engine !== 'none' && (
                  <span className="ml-1.5 font-mono text-[9px] tracking-wider uppercase text-[#94A3B8]">
                    {run.engine === 'llm' ? 'LLM tool-call' : 'local router'}
                  </span>
                )}
              </span>
            </motion.div>
          ))}
        </AnimatePresence>

        {error && (
          <div className="flex items-start gap-1.5 mt-2 text-[11px] text-[#B45309]">
            <AlertTriangle size={12} className="mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </div>
    </div>
  );
}
