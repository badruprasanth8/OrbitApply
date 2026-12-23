import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Sparkles, Send, Mic, RotateCcw, RefreshCcw, Check, AlertTriangle, Square } from 'lucide-react';
import type { ResumeProfile } from '../types';
import { clampDesignConfig, createHistoryStack, DEFAULT_RESUME_DESIGN } from '../lib/resumeDesign';
import { applyCopilotPatchToProfile } from '../lib/copilotPatch';
import { LiveA4ResumePreview } from './LiveA4ResumePreview';
import { SwarmCanvas, type SwarmTarget } from './SwarmCanvas';
import { LocalVoiceEngine, type VoiceProgress } from '../services/localVoiceEngine';
import type { CopilotPatch } from './OrbitAiCopilot';

/**
 * Orbit AI — dedicated conversational resume-editing workspace.
 * Left: Avira-style chat thread. Right: live A4 preview with the Napkin
 * flocking-dots swarm while tools apply. Every edit executes through the
 * session-scoped MCP registry (POST /api/ai/resume-copilot) and lands in a
 * local undo/redo history — 1-click Undo pill on every edit message.
 */

interface ChatMessage {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  toolSummary?: string;
  engine?: string;
  /** profile snapshot before this edit — powers the per-message Undo pill */
  undoSnapshot?: ResumeProfile;
  failed?: boolean;
  /** render the 3-variant AI suggestions strip */
  showVariants?: boolean;
}

const STARTER_PROMPTS = [
  'Make my resume look more modern with a serif font',
  'Polish my Teva HR bullets with stronger verbs',
  'Tailor my summary for a Senior HRBP role',
  'Tighten spacing to fit 1 page',
];

const AI_VARIANTS = [
  {
    id: 'A',
    name: 'Classic Executive',
    hint: 'Serif · Navy · Single column',
    accent: '#1E3A8A',
    columns: 1,
    design: { fontFamily: 'Source Serif 4', headingFontFamily: 'Playfair Display', accentColor: '#1E3A8A', columns: 'one' },
  },
  {
    id: 'B',
    name: 'Modern Two-Column',
    hint: 'Sans · Cobalt · Two columns',
    accent: '#0052CC',
    columns: 2,
    design: { fontFamily: 'DM Sans', headingFontFamily: 'DM Sans', accentColor: '#0052CC', columns: 'two' },
  },
  {
    id: 'C',
    name: 'Concise Impact',
    hint: 'Emerald · Tightened to fit',
    accent: '#047857',
    columns: 1,
    design: { accentColor: '#047857', lineHeight: 1.3, marginXMm: 10, marginYMm: 10 },
  },
] as const;

let msgId = 0;

export function OrbitAiChatTab({
  profile,
  profileId,
  onProfileChange,
  notify,
}: {
  profile: ResumeProfile;
  profileId: string;
  onProfileChange: (p: ResumeProfile) => void;
  notify?: (msg: string) => void;
}) {
  /* ---- session + history (isolated per sessionId:profileId server-side) ---- */
  const sessionId = useMemo(() => crypto.randomUUID(), []);
  const [history, setHistory] = useState(() => createHistoryStack(profile));
  const activeRef = useRef(profileId);
  useEffect(() => {
    if (activeRef.current !== profileId) {
      activeRef.current = profileId;
      setHistory(createHistoryStack(profile));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileId]);

  const present = history.present;
  const design = clampDesignConfig(present.design ?? DEFAULT_RESUME_DESIGN);

  const set = (patch: Partial<ResumeProfile>) => {
    const next = { ...present, ...patch, approved: false };
    setHistory((h) => h.push(next));
    onProfileChange(next);
  };

  const undo = () => {
    setHistory((h) => {
      if (!h.canUndo) return h;
      const nh = h.undo();
      onProfileChange(nh.present);
      return nh;
    });
  };
  const redo = () => {
    setHistory((h) => {
      if (!h.canRedo) return h;
      const nh = h.redo();
      onProfileChange(nh.present);
      return nh;
    });
  };

  /* ---- chat state ---- */
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const revisionRef = useRef<number | null>(null);
  const threadRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, thinking]);

  const send = async (rawMessage: string) => {
    const message = rawMessage.trim();
    if (!message || thinking) return;
    setInput('');
    msgId += 1;
    setMessages((m) => [...m, { id: msgId, role: 'user', text: message }]);
    setThinking(true);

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
      if (out.status === 409) out = await fire(false);

      if (!out.json?.ok) {
        msgId += 1;
        setMessages((m) => [...m, { id: msgId, role: 'assistant', text: out.json?.error ?? 'Copilot request failed — is the server running?', failed: true }]);
        return;
      }

      const results = Array.isArray(out.json.results) ? out.json.results : [];
      if (results.length === 0) {
        msgId += 1;
        setMessages((m) => [...m, { id: msgId, role: 'assistant', text: out.json.message ?? 'No edit needed.' }]);
        return;
      }

      // Apply every tool patch as ONE history entry so a single undo restores
      // the exact pre-command state.
      const snapshot = present;
      let merged: Partial<ResumeProfile> = {};
      const summaries: string[] = [];
      let latestRevision: number | null = null;
      for (const r of results) {
        if (typeof r.revision === 'number') latestRevision = r.revision;
        if (r.error) continue;
        if (!r.noOp && r.patch && Object.keys(r.patch).length > 0) {
          const step = applyCopilotPatchToProfile({ ...present, ...merged } as ResumeProfile, r.patch as CopilotPatch);
          merged = { ...merged, ...step };
        }
        if (r.summary) summaries.push(r.summary);
      }
      if (latestRevision !== null) revisionRef.current = latestRevision;

      if (Object.keys(merged).length > 0) set(merged);

      msgId += 1;
      const stylingRan = results.some((r: { tool?: string }) =>
        r.tool === 'set_resume_theme' || r.tool === 'update_layout' || r.tool === 'autofit_single_page' || r.tool === 'polish_bullets_grounded',
      );
      setMessages((m) => [
        ...m,
        {
          id: msgId,
          role: 'assistant',
          text: summaries.join(' · ') || 'Done',
          toolSummary: results.map((r: { tool?: string }) => r.tool).filter(Boolean).join(', '),
          engine: out.json.engine,
          undoSnapshot: Object.keys(merged).length > 0 ? snapshot : undefined,
          showVariants: stylingRan,
        },
      ]);
    } catch {
      msgId += 1;
      setMessages((m) => [...m, { id: msgId, role: 'assistant', text: 'Copilot unreachable — is the OrbitApply server running?', failed: true }]);
    } finally {
      setThinking(false);
    }
  };

  const applyVariant = (variant: (typeof AI_VARIANTS)[number]) => {
    const partial = applyCopilotPatchToProfile(present, { design: variant.design });
    if (Object.keys(partial).length > 0) {
      set(partial);
      notify?.(`Applied ${variant.name} — undo restores the previous look`);
    }
  };

  const undoMessage = (msg: ChatMessage) => {
    if (!msg.undoSnapshot) return;
    set(msg.undoSnapshot);
    notify?.('Reverted that edit');
  };

  /* ---- swarm targeting (spark) ---- */
  const [sparkTarget, setSparkTarget] = useState<SwarmTarget | null>(null);
  const [sparkActive, setSparkActive] = useState(false);
  const rightPaneRef = useRef<HTMLDivElement>(null);

  const onSectionSpark = (sectionKey: string) => {
    const pane = rightPaneRef.current;
    if (!pane) return;
    const el = pane.querySelector(`[data-section="${sectionKey}"]`);
    if (el) {
      const paneRect = pane.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      setSparkTarget({
        cx: r.left - paneRect.left + r.width / 2,
        cy: r.top - paneRect.top + r.height / 2,
        rx: Math.max(r.width / 2 + 30, 120),
        ry: Math.max(r.height / 2 + 24, 80),
      });
    }
    setSparkActive(true);
    window.setTimeout(() => setSparkActive(false), 2600);
    const label = sectionKey.charAt(0).toUpperCase() + sectionKey.slice(1);
    setInput(`Polish the ${label} section`);
    notify?.(`⚡ Targeting ${label} — adjust the prompt and hit send`);
  };

  /* ---- voice engine ---- */
  const voiceRef = useRef<LocalVoiceEngine | null>(null);
  if (!voiceRef.current) voiceRef.current = new LocalVoiceEngine();
  const [voice, setVoice] = useState<VoiceProgress>(voiceRef.current.getState());
  useEffect(() => voiceRef.current!.subscribe(setVoice), []);

  const micBusy = voice.state === 'downloading' || voice.state === 'transcribing';

  const onMicClick = async () => {
    const engine = voiceRef.current!;
    if (voice.state === 'recording') {
      const text = await engine.stopAndTranscribe();
      if (text) {
        setInput(text);
        void send(text);
      } else if (engine.getState().error) {
        notify?.(engine.getState().error!);
      }
      return;
    }
    if (micBusy) return;
    try {
      await engine.ensureReady();
      await engine.startRecording();
    } catch (err) {
      notify?.(err instanceof Error ? err.message : 'Microphone unavailable');
    }
  };

  return (
    <div className="h-full min-h-0 flex gap-4" data-testid="orbit-ai-chat-tab">
      {/* ---- Left pane: chat (48%) ---- */}
      <div className="w-[48%] min-w-0 flex flex-col rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] overflow-hidden">
        {/* header */}
        <div className="flex items-center gap-2 px-4 py-2.5 bg-white border-b border-[#E2E8F0] shrink-0">
          <span className="w-6 h-6 rounded-lg bg-[#0052CC] text-white flex items-center justify-center">
            <Sparkles size={13} />
          </span>
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-[#0F172A]">Orbit AI</div>
            <div className="text-[10px] text-[#64748B]">Every edit runs through session-scoped MCP tools — undo anything in one click</div>
          </div>
        </div>

        {/* thread */}
        <div ref={threadRef} className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-2.5">
          {messages.length === 0 && (
            <div className="pt-6 space-y-2.5">
              <p className="text-center text-xs text-[#64748B] mb-3">Ask Orbit AI to restyle, tighten, or polish your resume — it only edits through validated tools, never invented facts.</p>
              {STARTER_PROMPTS.map((s) => (
                <button
                  key={s}
                  onClick={() => void send(s)}
                  className="w-full text-left px-3.5 py-2.5 rounded-lg bg-white border border-[#E2E8F0] text-[12px] text-[#0F172A] hover:border-[#0052CC] hover:shadow-sm transition-all"
                >
                  {s}
                </button>
              ))}
            </div>
          )}

          {messages.map((msg) => (
            <motion.div
              key={msg.id}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              className={msg.role === 'user' ? 'flex justify-end' : 'flex justify-start'}
            >
              {msg.role === 'user' ? (
                <div className="max-w-[85%] px-3.5 py-2 rounded-xl rounded-br-sm bg-[#0052CC] text-white text-[12.5px] leading-relaxed">
                  {msg.text}
                </div>
              ) : (
                <div className={`max-w-[85%] px-3.5 py-2.5 rounded-xl rounded-bl-sm bg-white border text-[12.5px] leading-relaxed ${msg.failed ? 'border-[#F59E0B]' : 'border-[#E2E8F0]'}`}>
                  <div className="flex items-start gap-1.5 text-[#0F172A]">
                    {msg.failed
                      ? <AlertTriangle size={13} className="text-[#B45309] mt-0.5 shrink-0" />
                      : <Check size={13} className="text-[#10B981] mt-0.5 shrink-0" />}
                    <span className="min-w-0">{msg.text}</span>
                  </div>
                  {(msg.toolSummary || msg.engine) && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {msg.toolSummary && (
                        <span className="font-mono text-[9px] tracking-wider uppercase px-1.5 py-0.5 rounded bg-[#F1F5F9] text-[#475569]">
                          MCP: {msg.toolSummary}
                        </span>
                      )}
                      {msg.engine && msg.engine !== 'none' && (
                        <span className="font-mono text-[9px] tracking-wider uppercase px-1.5 py-0.5 rounded bg-[#F1F5F9] text-[#94A3B8]">
                          {msg.engine === 'llm' ? 'LLM tool-call' : 'local router'}
                        </span>
                      )}
                      {msg.undoSnapshot && (
                        <button
                          onClick={() => undoMessage(msg)}
                          className="flex items-center gap-1 px-2 py-0.5 rounded-full border border-[#E2E8F0] text-[10px] font-medium text-[#475569] hover:border-[#0052CC] hover:text-[#0052CC] transition-colors"
                        >
                          <RotateCcw size={10} /> Undo
                        </button>
                      )}
                    </div>
                  )}
                  {msg.showVariants && (
                    <div className="mt-2">
                      <div className="font-mono text-[9px] tracking-widest uppercase text-[#94A3B8] mb-1.5">AI Suggestions — click to switch</div>
                      <div className="grid grid-cols-3 gap-1.5" data-testid="ai-suggestions-strip">
                        {AI_VARIANTS.map((v) => (
                          <button
                            key={v.id}
                            onClick={() => applyVariant(v)}
                            data-testid={`variant-${v.id}`}
                            className="group text-left rounded-lg border border-[#E2E8F0] bg-white p-1.5 hover:border-[#0052CC] hover:shadow-sm transition-all"
                          >
                            {/* mini thumbnail mock */}
                            <div className="rounded bg-[#F8FAFC] border border-[#F1F5F9] h-14 p-1 flex gap-1 overflow-hidden mb-1">
                              {v.columns === 2 && (
                                <div className="w-[30%] space-y-1">
                                  <div className="h-1 rounded-sm" style={{ background: v.accent, opacity: 0.7 }} />
                                  <div className="h-0.5 bg-[#CBD5E1] rounded-sm" />
                                  <div className="h-0.5 bg-[#CBD5E1] rounded-sm w-4/5" />
                                  <div className="h-0.5 bg-[#CBD5E1] rounded-sm w-3/5" />
                                </div>
                              )}
                              <div className="flex-1 space-y-1">
                                <div className="h-1.5 rounded-sm w-3/4" style={{ background: v.accent }} />
                                <div className="h-0.5 rounded-sm w-1/2" style={{ background: v.accent, opacity: 0.45 }} />
                                <div className="h-0.5 bg-[#CBD5E1] rounded-sm" />
                                <div className="h-0.5 bg-[#CBD5E1] rounded-sm" />
                                <div className="h-0.5 bg-[#CBD5E1] rounded-sm w-5/6" />
                                <div className="h-0.5 bg-[#CBD5E1] rounded-sm w-4/6" />
                              </div>
                            </div>
                            <div className="text-[10px] font-semibold text-[#0F172A] leading-tight group-hover:text-[#0052CC]">{v.id} · {v.name}</div>
                            <div className="text-[9px] text-[#64748B] leading-tight">{v.hint}</div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </motion.div>
          ))}

          {thinking && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex justify-start">
              <div className="px-3.5 py-2 rounded-xl rounded-bl-sm bg-white border border-[#E2E8F0] text-[12px] text-[#64748B] flex items-center gap-2">
                <span className="flex gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#0052CC] animate-bounce" style={{ animationDelay: '0ms' }} />
                  <span className="w-1.5 h-1.5 rounded-full bg-[#0052CC] animate-bounce" style={{ animationDelay: '120ms' }} />
                  <span className="w-1.5 h-1.5 rounded-full bg-[#0052CC] animate-bounce" style={{ animationDelay: '240ms' }} />
                </span>
                Applying via MCP tools…
              </div>
            </motion.div>
          )}
        </div>

        {/* composer */}
        <div className="shrink-0 border-t border-[#E2E8F0] bg-white px-3 py-2.5">
          {/* voice model download progress */}
          <AnimatePresence>
            {voice.state === 'downloading' && (
              <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="mb-2">
                <div className="flex items-center justify-between text-[10px] text-[#475569] mb-1">
                  <span>Downloading offline voice model (39 MB)…</span>
                  <span className="font-mono tabular-nums">{voice.downloadPct ?? 0}%</span>
                </div>
                <div className="h-1.5 rounded-full bg-[#F1F5F9] overflow-hidden">
                  <motion.div
                    className="h-full bg-[#0052CC] rounded-full"
                    animate={{ width: `${voice.downloadPct ?? 0}%` }}
                    transition={{ ease: 'easeOut', duration: 0.3 }}
                  />
                </div>
              </motion.div>
            )}
            {voice.state === 'transcribing' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="mb-2 text-[10px] text-[#0052CC]">
                Transcribing locally — zero audio leaves this machine…
              </motion.div>
            )}
          </AnimatePresence>

          {voice.state === 'recording' ? (
            <button
              onClick={() => void onMicClick()}
              className="w-full mb-2 flex items-center justify-center gap-2 px-3 py-2 rounded-full bg-[#FEF2F2] border border-[#FCA5A5] text-[12px] font-medium text-[#B91C1C]"
            >
              <span className="flex items-end gap-[3px] h-3.5">
                {[0, 1, 2, 3, 4].map((i) => (
                  <motion.span
                    key={i}
                    className="w-[3px] rounded-full bg-[#EF4444]"
                    animate={{ height: ['4px', '14px', '4px'] }}
                    transition={{ duration: 0.7, repeat: Infinity, delay: i * 0.09 }}
                  />
                ))}
              </span>
              Listening… Click to finish
            </button>
          ) : null}

          <div className="flex items-center gap-1.5">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void send(input); }}
              placeholder="Ask Orbit AI to edit your resume…"
              disabled={thinking}
              data-testid="orbit-ai-input"
              className="flex-1 min-w-0 bg-[#F1F3F5] border-0 rounded-lg px-3 py-2.5 text-[13px] text-[#0F172A] outline-none transition-all focus:bg-white focus:shadow-[0_0_0_2px_#0052CC] placeholder:text-[#9AA3AF] disabled:opacity-60"
            />
            <button
              onClick={() => void onMicClick()}
              disabled={micBusy}
              data-testid="orbit-ai-mic"
              title={voice.state === 'unloaded' ? 'First click downloads the offline voice model (39 MB) — zero audio leaves this machine' : 'Dictate with the offline voice model'}
              className={`p-2.5 rounded-lg transition-colors shrink-0 ${
                voice.state === 'recording'
                  ? 'bg-[#EF4444] text-white'
                  : 'border border-[#E2E8F0] text-[#475569] hover:border-[#0052CC] hover:text-[#0052CC]'
              } disabled:opacity-40`}
            >
              {voice.state === 'recording' ? <Square size={15} /> : <Mic size={15} />}
            </button>
            <button
              onClick={() => void send(input)}
              disabled={thinking || !input.trim()}
              data-testid="orbit-ai-send"
              className="p-2.5 rounded-lg bg-[#0052CC] text-white hover:bg-[#0043A8] transition-colors disabled:opacity-40 shrink-0"
              aria-label="Send"
            >
              <Send size={15} />
            </button>
            <button
              onClick={undo}
              disabled={!history.canUndo}
              className="p-2.5 rounded-lg border border-[#E2E8F0] text-[#475569] hover:bg-[#F8FAFC] transition-colors disabled:opacity-30 shrink-0"
              aria-label="Undo"
              title="Undo last change"
            >
              <RotateCcw size={15} />
            </button>
            <button
              onClick={redo}
              disabled={!history.canRedo}
              className="p-2.5 rounded-lg border border-[#E2E8F0] text-[#475569] hover:bg-[#F8FAFC] transition-colors disabled:opacity-30 shrink-0"
              aria-label="Redo"
              title="Redo"
            >
              <RefreshCcw size={15} />
            </button>
          </div>
        </div>
      </div>

      {/* ---- Right pane: live A4 canvas + WASM particle swarm (52%) ---- */}
      <div className="flex-1 min-w-0 relative" ref={rightPaneRef}>
        <LiveA4ResumePreview
          profile={present}
          design={design}
          onDesignChange={(d) => set({ design: d })}
          notify={notify}
          onUndo={undo}
          onRedo={redo}
          canUndo={history.canUndo}
          canRedo={history.canRedo}
          onSectionSpark={onSectionSpark}
        />
        {/* WASM particle swarm — idle ambient drift, magnetic elliptical aura
            over the targeted section while MCP tools run */}
        <div className="absolute inset-0 pointer-events-none z-10" data-testid="swarm-overlay">
          <SwarmCanvas active={thinking || sparkActive} target={sparkActive ? sparkTarget : null} />
        </div>
      </div>
    </div>
  );
}
