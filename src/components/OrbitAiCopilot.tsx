import { useEffect, useRef, useState } from 'react';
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
    summaryOp?: { text?: string; tighten?: boolean };
    reorderHighlights?: { experienceIndex: number; order: number[] };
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
  // Session state persists per profile across navigation — the original bug:
  // sessionId regenerated on every mount, orphaning the server-side revision
  // chain (every later request 409-resynced), and an in-flight request's
  // pending state died with the unmount so the UI looked idle while inference
  // was still running. localStorage continuity + the server execution journal
  // fix both: same session, honest pending state, revision-guarded recovery.
  const storageKey = `copilot-session:${profileId}`;
  const persisted = useRef<{ sessionId: string; revision: number | null; appliedRevision: number } | null>(null);
  if (persisted.current === null) {
    try {
      const raw = localStorage.getItem(storageKey);
      const parsed = raw ? JSON.parse(raw) : null;
      persisted.current = parsed && typeof parsed.sessionId === 'string'
        ? { sessionId: parsed.sessionId, revision: typeof parsed.revision === 'number' ? parsed.revision : null, appliedRevision: typeof parsed.appliedRevision === 'number' ? parsed.appliedRevision : 0 }
        : { sessionId: crypto.randomUUID(), revision: null, appliedRevision: 0 };
    } catch {
      persisted.current = { sessionId: crypto.randomUUID(), revision: null, appliedRevision: 0 };
    }
  }
  const sessionId = persisted.current.sessionId;
  const persistSession = () => {
    try { localStorage.setItem(storageKey, JSON.stringify(persisted.current)); } catch { /* storage full/blocked — continuity degrades, editing still works */ }
  };
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const [runs, setRuns] = useState<ToolRun[]>([]);
  const [error, setError] = useState<string | null>(null);
  const revisionRef = useRef<number | null>(persisted.current.revision);
  const runCounter = useRef(0);

  const pushRun = (summary: string, engine: string, ok: boolean) => {
    runCounter.current += 1;
    setRuns((prev) => [{ id: runCounter.current, summary, engine, ok }, ...prev.slice(0, 2)]);
  };

  // Revision-guarded application — the idempotency key. Both the live path
  // and the rehydration path funnel through here, so a patch can never be
  // applied twice even when the original closure AND the remount both see it.
  const applyResults = (results: Array<{ revision?: number; error?: string; noOp?: boolean; patch?: object; summary?: string; tool?: string }>, engine: string): boolean => {
    let anyError = false;
    for (const r of results) {
      if (typeof r.revision === 'number') revisionRef.current = r.revision;
      if (r.error) { setError(r.error); anyError = true; continue; }
      const alreadyApplied = typeof r.revision === 'number' && r.revision <= (persisted.current?.appliedRevision ?? 0);
      if (!r.noOp && r.patch && Object.keys(r.patch).length > 0 && !alreadyApplied) {
        applyPatch(r.patch as CopilotPatch);
        if (typeof r.revision === 'number' && persisted.current) {
          persisted.current.appliedRevision = Math.max(persisted.current.appliedRevision, r.revision);
        }
      }
      pushRun(r.summary ?? r.tool ?? 'done', engine, !r.error);
    }
    if (persisted.current) {
      persisted.current.revision = revisionRef.current;
      persistSession();
    }
    return anyError;
  };

  // Rehydration on mount: ask the server whether this session has work in
  // flight or results we never saw. Poll while in-flight; when terminal,
  // apply anything the navigation cost us.
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const rehydrate = async () => {
      try {
        const res = await fetch(`/api/ai/resume-copilot/status?sessionId=${encodeURIComponent(sessionId)}&profileId=${encodeURIComponent(profileId)}`);
        if (!res.ok) return;
        const status = await res.json();
        if (cancelled) return;
        if (status.inflight) {
          setThinking(true);
          timer = setTimeout(rehydrate, 2500);
          return;
        }
        if (status.lastRun && Array.isArray(status.lastRun.results)) {
          const unseen = status.lastRun.results.filter((r: { revision?: number }) =>
            typeof r.revision !== 'number' || r.revision > (persisted.current?.appliedRevision ?? 0));
          if (unseen.length > 0) {
            applyResults(unseen, status.lastRun.engine ?? 'unknown');
            pushRun('Session restored — edits made while you were away are applied', 'none', true);
          }
        }
        setThinking(false);
      } catch { /* status probe failed — editing still works live */ }
    };
    void rehydrate();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
        applyResults(out.json.results, out.json.engine);
      } else if (out.json.message) {
        pushRun(out.json.message, 'none', true);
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
