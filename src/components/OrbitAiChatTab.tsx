import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Sparkles, Mic, RotateCcw, RefreshCcw, Check, AlertTriangle, Square,
  Plus, Paperclip, AtSign, SlidersHorizontal, ChevronDown, ArrowUp, X,
  Eye, ChevronRight, Upload, Zap, FileText, Target, Minimize2, Crown, ShieldCheck,
} from 'lucide-react';
import type { ResumeProfile } from '../types';
import { clampDesignConfig, createHistoryStack, DEFAULT_RESUME_DESIGN } from '../lib/resumeDesign';
import { applyCopilotPatchToProfile } from '../lib/copilotPatch';
import { COPILOT_CATEGORY_LIST, DEFAULT_CATEGORY, getCategory, type CopilotCategoryId } from '../lib/copilotCategories';
import { deepLink } from '../lib/deepLink';
import { SubagentManagerModal } from './SubagentManagerModal';
import { CapabilityBrowser } from './CapabilityBrowser';
import { InsightCard, type InsightPayload } from './InsightCard';
import { LiveA4ResumePreview } from './LiveA4ResumePreview';
import { SwarmCanvas, type SwarmTarget } from './SwarmCanvas';
import { LocalVoiceEngine, type VoiceProgress } from '../services/localVoiceEngine';
import type { CopilotPatch } from './OrbitAiCopilot';

/**
 * Orbit AI — conversational resume workspace in the
 * Executive Light slate/cobalt design system. Composer: `+` action menu,
 * `@skill` mentions backed by industry-standard SKILL.md files, mode
 * selector (edit vs ask-only), and the Firefox-style on-device voice engine.
 * Every mutation executes through the session-scoped MCP registry; at rest
 * the A4 canvas is 100% clean — a luminescent border shimmer appears only
 * while tools execute.
 */

interface SkillDef {
  slug: string;
  name: string;
  description: string;
  enabled: boolean;
  builtin: boolean;
}

interface StepTrace {
  label: string;
  status: 'done' | 'running' | 'failed';
}

interface ChatMessage {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  toolSummary?: string;
  engine?: string;
  undoSnapshot?: ResumeProfile;
  failed?: boolean;
  showVariants?: boolean;
  steps?: StepTrace[];
  skills?: string[];
  subagent?: { slug: string; title: string };
  shield?: { kind: string };
  insights?: InsightPayload[];
}

const SKILL_ICONS: Record<string, typeof Zap> = {
  'quantify-impact': Zap,
  'tailor-to-jd': Target,
  'fit-one-page': Minimize2,
  'executive-restyle': Crown,
  'strict-ats-cleanup': ShieldCheck,
};

function skillIcon(slug: string) {
  return SKILL_ICONS[slug] ?? FileText;
}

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

/** Render a chat/user message with @mentions as crisp cobalt pills. */
function renderWithMentions(text: string, knownSlugs: Set<string>) {
  const parts = text.split(/(@[a-z0-9][a-z0-9-]*)/g);
  return parts.map((part, i) => {
    if (part.startsWith('@') && knownSlugs.has(part.slice(1))) {
      return (
        <span key={i} className="inline-flex items-center bg-[#EFF6FF] text-[#0052CC] font-medium px-1.5 py-px rounded-md text-[11.5px] mx-px" data-testid="mention-pill">
          {part}
        </span>
      );
    }
    return <span key={i}>{part}</span>;
  });
}

export function OrbitAiChatTab({
  profile,
  profileId,
  onProfileChange,
  onSaveAsCopy,
  notify,
  onConfigureAi,
}: {
  profile: ResumeProfile;
  profileId: string;
  onProfileChange?: (p: ResumeProfile, opts?: { flush?: boolean }) => void;
  onSaveAsCopy?: (tabName: string, p: ResumeProfile) => void;
  notify?: (msg: string) => void;
  onConfigureAi?: () => void;
}) {
  /* ---- session + history ---- */
  const sessionId = useMemo(() => crypto.randomUUID(), []);
  const [history, setHistory] = useState(() => createHistoryStack(profile));
  const activeRef = useRef(profileId);
  useEffect(() => {
    if (activeRef.current !== profileId) {
      activeRef.current = profileId;
      netEdits.current = 0;
      setHistory(createHistoryStack(profile));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileId]);

  const present = history.present;
  const design = clampDesignConfig(present.design ?? DEFAULT_RESUME_DESIGN);

  /* ---- isolated draft working copy ----
     Every chat edit lives ONLY in the in-memory history stack above. Nothing
     reaches the persisted master profile (App autosaves global state to SQLite
     within ~1s) until the user explicitly clicks Save. The dirty flag compares
     content, ignoring approval metadata which edits legitimately invalidate. */
  const netEdits = useRef(0);
  const stripForCompare = (p: ResumeProfile) => {
    const { approved: _a, approvedAt: _aa, ...rest } = p as ResumeProfile & { approvedAt?: string };
    return JSON.stringify(rest);
  };
  const dirty = stripForCompare(present) !== stripForCompare(profile);

  const set = (patch: Partial<ResumeProfile>) => {
    const next = { ...present, ...patch, approved: false };
    netEdits.current += 1;
    setHistory((h) => h.push(next));
  };

  const undo = () => {
    setHistory((h) => {
      if (!h.canUndo) return h;
      netEdits.current -= 1;
      return h.undo();
    });
  };
  const redo = () => {
    setHistory((h) => {
      if (!h.canRedo) return h;
      netEdits.current += 1;
      return h.redo();
    });
  };

  const saveDraft = () => {
    onProfileChange?.(present, { flush: true });
    netEdits.current = 0;
    notify?.('Draft saved to active profile');
  };
  const saveDraftAsCopy = () => {
    const base = (present.fullName || 'Profile').trim();
    onSaveAsCopy?.(`${base} — AI Tailored`, present);
    netEdits.current = 0;
    // history baseline resets when the profile switch effect fires
  };
  const discardDraft = () => {
    netEdits.current = 0;
    setHistory(createHistoryStack(profile));
    notify?.('Draft discarded — master profile untouched');
  };

  /* ---- skills registry ---- */
  const [skills, setSkills] = useState<SkillDef[]>([]);
  const refreshSkills = () => {
    fetch('/api/skills')
      .then((r) => r.json())
      .then((d) => { if (d?.ok && Array.isArray(d.skills)) setSkills(d.skills); })
      .catch(() => {});
  };
  useEffect(refreshSkills, []);
  const enabledSkills = useMemo(() => skills.filter((s) => s.enabled), [skills]);
  const knownSlugs = useMemo(() => new Set(enabledSkills.map((s) => s.slug)), [enabledSkills]);

  /* ---- honest AI provider connection gate ---- */
  const [provider, setProvider] = useState<{ connected: boolean; label: string; detail: string | null } | null>(null);
  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      try {
        const res = await fetch('/api/ai/provider-status').then((r) => r.json());
        if (!cancelled && res?.ok) setProvider({ connected: Boolean(res.connected), label: res.label ?? '', detail: res.detail ?? null });
      } catch {
        if (!cancelled) setProvider({ connected: false, label: '', detail: 'backend unreachable' });
      }
    };
    void check();
    const t = window.setInterval(check, 20000);
    return () => { cancelled = true; window.clearInterval(t); };
  }, []);
  const providerBlocked = provider !== null && !provider.connected;

  /* ---- workflow category (sub-tabs) — scopes focus copy, starter chips and
     the tool subset the server offers the model. The draft working copy,
     undo/redo stack and compare slider are shared across all categories. ---- */
  const [category, setCategory] = useState<CopilotCategoryId>(DEFAULT_CATEGORY);
  const activeCategory = getCategory(category);
  const [examplesOpen, setExamplesOpen] = useState(true);
  // docs portal is served by the backend; dev and production frontends proxy /docs.
  const docsBase = '/docs';

  /* ---- deep-link hydration: ?mode=orbitai&cat=X&prompt=Y from the docs
     portal's "Try in Orbit AI →" buttons. Parsed once at module load (see
     lib/deepLink.ts) — here we only apply category + composer prefill. ---- */
  useEffect(() => {
    if (deepLink.cat && ['design', 'content', 'profile', 'tailor', 'interview'].includes(deepLink.cat)) {
      setCategory(deepLink.cat as CopilotCategoryId);
    }
    if (deepLink.prompt) {
      setInput(deepLink.prompt);
      window.setTimeout(() => inputRef.current?.focus(), 150);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---- chat state ---- */
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const [mode, setMode] = useState<'edit' | 'ask'>('edit');
  const [jdText, setJdText] = useState<string | null>(null);
  const [comparing, setComparing] = useState<ResumeProfile | null>(null);
  const revisionRef = useRef<number | null>(null);
  const threadRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, thinking]);

  const send = async (rawMessage: string) => {
    let message = rawMessage.trim();
    if (!message || thinking) return;
    if (providerBlocked) {
      notify?.('Connect an AI provider first — Orbit AI never fakes edits without a live model');
      return;
    }
    setInput('');
    setPlusOpen(false);
    msgId += 1;
    const displayText = message;
    setMessages((m) => [...m, { id: msgId, role: 'user', text: displayText }]);
    setThinking(true);
    if (jdText) {
      message = `${message}\n\n[Attached Job Description]\n${jdText}`;
    }

    const fire = async (withRevision: boolean) => {
      const res = await fetch('/api/ai/resume-copilot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          profileId,
          message,
          mode,
          category,
          profile,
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

      const steps: StepTrace[] | undefined = Array.isArray(out.json.steps) ? out.json.steps : undefined;
      const skillSlugs: string[] | undefined = Array.isArray(out.json.skills) && out.json.skills.length > 0 ? out.json.skills : undefined;
      const results = Array.isArray(out.json.results) ? out.json.results : [];
      if (results.length === 0) {
        msgId += 1;
        setMessages((m) => [...m, { id: msgId, role: 'assistant', text: out.json.reply ?? out.json.message ?? 'No edit needed.', steps, skills: skillSlugs, engine: out.json.engine, subagent: out.json.subagent ?? undefined, shield: out.json.shield ?? undefined }]);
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

      if (Object.keys(merged).length > 0) {
        set(merged);
        // tangible feedback: the A4 preview flashes the update and raises a
        // confirmation pill — users must never wonder whether anything happened
        const summaryText = summaries.join(' · ') || 'Resume updated';
        window.dispatchEvent(new CustomEvent('orbit-edit-applied', { detail: { summary: summaryText } }));
      }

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
          subagent: out.json.subagent ?? undefined,
          insights: results.map((r: { insight?: InsightPayload }) => r.insight).filter(Boolean) as InsightPayload[],
          undoSnapshot: Object.keys(merged).length > 0 ? snapshot : undefined,
          showVariants: stylingRan,
          steps,
          skills: skillSlugs,
        },
      ]);
    } catch {
      msgId += 1;
      setMessages((m) => [...m, { id: msgId, role: 'assistant', text: 'Copilot unreachable — is the resume-scan server running?', failed: true }]);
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

  /* ---- composer: + menu / @ autocomplete / manage skills ---- */
  const [plusOpen, setPlusOpen] = useState(false);
  const [skillPickerOpen, setSkillPickerOpen] = useState(false);
  const [jdEditorOpen, setJdEditorOpen] = useState(false);
  const [jdDraft, setJdDraft] = useState('');
  const [manageOpen, setManageOpen] = useState(false);
  const [subagentsOpen, setSubagentsOpen] = useState(false);
  const [capabilitiesOpen, setCapabilitiesOpen] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // trailing "@partial" token drives the autocomplete menu
  const mentionMatch = input.match(/@([a-z0-9-]*)$/);
  const mentionQuery = mentionMatch ? mentionMatch[1] : null;
  const mentionOptions = mentionQuery !== null
    ? enabledSkills.filter((s) => s.slug.startsWith(mentionQuery)).slice(0, 6)
    : [];

  const insertSkillMention = (slug: string) => {
    setInput((cur) => cur.replace(/@([a-z0-9-]*)$/, `@${slug} `));
    inputRef.current?.focus();
  };

  // valid skill mentions currently present in the composer → cobalt pill chips
  const activeMentions = useMemo(() => {
    const found: string[] = [];
    for (const match of input.matchAll(/@([a-z0-9][a-z0-9-]*)/g)) {
      if (knownSlugs.has(match[1]) && !found.includes(match[1])) found.push(match[1]);
    }
    return found;
  }, [input, knownSlugs]);

  const toggleSkill = async (slug: string, enabled: boolean) => {
    try {
      await fetch(`/api/skills/${slug}/toggle`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled }),
      });
      refreshSkills();
    } catch { /* non-fatal */ }
  };

  /* starter chips: 'send' chips fire immediately; 'compose' chips seed the
     composer for the user to complete. The tailor tab's JD chip opens the
     job-description editor directly — tailoring never guesses a JD. */
  const activateChip = (chip: { label: string; prompt: string; behavior: 'send' | 'compose' }) => {
    if (chip.behavior === 'send') {
      void send(chip.prompt);
      return;
    }
    if (!chip.prompt) {
      setPlusOpen(true);
      setJdEditorOpen(true);
      setJdDraft(jdText ?? '');
      return;
    }
    setInput(chip.prompt);
    window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(chip.prompt.length, chip.prompt.length);
    }, 0);
  };

  // previous revision for the Before/After mirror slider — non-destructive peek
  const compareBefore = history.canUndo ? history.undo().present : null;

  const shimmerActive = thinking;
  const swarmVisible = thinking || sparkActive;

  return (
    <div className="h-full min-h-0 flex gap-4" data-testid="orbit-ai-chat-tab">
      {/* ---- Left pane: chat (48%) ---- */}
      <div className="w-[48%] min-w-0 flex flex-col rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] overflow-hidden">
        {/* header */}
        <div className="flex items-center gap-2 px-4 py-2.5 bg-white border-b border-[#E2E8F0] shrink-0">
          <span className="w-6 h-6 rounded-lg bg-[#0052CC] text-white flex items-center justify-center">
            <Sparkles size={13} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-semibold text-[#0F172A]">Orbit AI</div>
            <div className="text-[10px] text-[#64748B]">Edits stay in an unsaved draft until you choose to save them</div>
          </div>
          <button
            onClick={() => setSubagentsOpen(true)}
            data-testid="open-manage-subagents"
            className="flex items-center gap-1 px-2 py-1 rounded-lg border border-[#E2E8F0] text-[10.5px] font-medium text-[#475569] hover:border-[#0052CC] hover:text-[#0052CC] transition-colors"
          >
            <Sparkles size={11} /> Subagents
          </button>
          <button
            onClick={() => setManageOpen(true)}
            data-testid="open-manage-skills"
            className="flex items-center gap-1 px-2 py-1 rounded-lg border border-[#E2E8F0] text-[10.5px] font-medium text-[#475569] hover:border-[#0052CC] hover:text-[#0052CC] transition-colors"
          >
            <SlidersHorizontal size={11} /> Skills
          </button>
          <button
            onClick={() => setCapabilitiesOpen(true)}
            data-testid="open-capability-browser"
            title="Browse every declarative Trust-Shield-validated AI capability"
            className="flex items-center gap-1 px-2 py-1 rounded-lg border border-[#E2E8F0] text-[10.5px] font-medium text-[#475569] hover:border-[#0052CC] hover:text-[#0052CC] transition-colors"
          >
            <ShieldCheck size={11} /> Capabilities
          </button>
          <a
            href={docsBase}
            target="_blank"
            rel="noopener"
            data-testid="open-docs-portal"
            title="Docs & Guides — interactive workflow documentation"
            className="flex items-center gap-1 px-2 py-1 rounded-lg border border-[#E2E8F0] text-[10.5px] font-medium text-[#475569] hover:border-[#0052CC] hover:text-[#0052CC] transition-colors"
          >
            <FileText size={11} /> Guides ↗
          </a>
        </div>

        {/* workflow category sub-tabs — switching scopes the focus, starter
            chips and server-side tool subset; the draft, undo/redo stack and
            compare slider are shared across every tab */}
        <div className="flex items-stretch gap-0 px-2 pt-1.5 bg-white border-b border-[#E2E8F0] shrink-0 overflow-x-auto" data-testid="copilot-category-bar" style={{ scrollbarWidth: 'none' }}>
          <button
            onClick={() => setCategory('auto' as CopilotCategoryId)}
            data-testid="copilot-cat-auto"
            title="Auto-Route — every turn is classified into the right subagent automatically, pivoting mid-conversation"
            className={`relative px-3 pb-2 pt-1 text-[11.5px] font-medium whitespace-nowrap transition-colors ${category === ('auto' as CopilotCategoryId) ? 'text-[#0052CC]' : 'text-[#64748B] hover:text-[#0F172A]'}`}
          >
            Auto-Route
            {category === ('auto' as CopilotCategoryId) && (
              <motion.span layoutId="copilot-cat-indicator" className="absolute left-2 right-2 -bottom-px h-[2px] rounded-full bg-[#0052CC]" />
            )}
          </button>
          {COPILOT_CATEGORY_LIST.map((cat) => {
            const active = cat.id === category;
            return (
              <button
                key={cat.id}
                onClick={() => setCategory(cat.id)}
                data-testid={`copilot-cat-${cat.id}`}
                title={cat.focus}
                className={`relative px-2.5 pb-2 pt-1 text-[10.5px] font-medium whitespace-nowrap transition-colors ${
                  active ? 'text-[#0052CC]' : 'text-[#64748B] hover:text-[#0F172A]'
                }`}
              >
                {cat.label}
                {active && (
                  <motion.span
                    layoutId="copilot-cat-indicator"
                    className="absolute left-1 right-1 -bottom-px h-[2px] rounded-full bg-[#0052CC]"
                  />
                )}
              </button>
            );
          })}
        </div>
        {/* context badge — the active workflow's focus in plain English */}
        <div className="px-3 py-1 bg-[#F8FAFC] border-b border-[#E2E8F0] shrink-0" data-testid="copilot-category-focus">
          <span className="text-[9.5px] text-[#64748B]">{activeCategory.focus}</span>
        </div>

        {/* draft status bar — visible only while uncommitted edits exist; the
            master profile is provably untouched until an explicit save */}
        {dirty && (
          <div className="flex items-center gap-2 px-3 py-2 bg-[#FFFBEB] border-b border-[#FDE68A] shrink-0 flex-wrap" data-testid="draft-status-bar">
            <span className="w-1.5 h-1.5 rounded-full bg-[#F59E0B] shrink-0" />
            <span className="text-[11px] font-medium text-[#92400E] flex-1 min-w-0">
              Unsaved AI Draft{netEdits.current > 0 ? ` (${netEdits.current} change${netEdits.current === 1 ? '' : 's'})` : ''} — master profile untouched
            </span>
            <button
              onClick={saveDraft}
              data-testid="draft-save"
              className="px-2 py-1 rounded-lg bg-[#0052CC] text-white text-[10.5px] font-medium hover:bg-[#0043A6] transition-colors"
            >
              Save to Active Profile
            </button>
            <button
              onClick={saveDraftAsCopy}
              data-testid="draft-save-copy"
              className="px-2 py-1 rounded-lg border border-[#0052CC] text-[#0052CC] text-[10.5px] font-medium hover:bg-[#EFF6FF] transition-colors"
            >
              Save as Tailored Copy
            </button>
            <button
              onClick={discardDraft}
              data-testid="draft-discard"
              className="px-2 py-1 rounded-lg border border-[#E2E8F0] text-[#64748B] text-[10.5px] font-medium hover:border-[#DC2626] hover:text-[#DC2626] transition-colors"
            >
              Discard Draft
            </button>
          </div>
        )}

        {/* thread */}
        <div ref={threadRef} className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-2.5">
          {messages.length === 0 && (
            <div className="pt-6 space-y-2.5">
              <p className="text-center text-xs text-[#64748B] mb-3">Ask Orbit AI to restyle, tighten, or polish your resume — or type <span className="font-medium text-[#0052CC]">@</span> to invoke a skill.</p>
              {activeCategory.chips.map((chip) => (
                <button
                  key={chip.label}
                  onClick={() => activateChip(chip)}
                  data-testid={`chip-${chip.label.slice(0, 24).replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`}
                  className="w-full text-left px-3.5 py-2.5 rounded-lg bg-white border border-[#E2E8F0] text-[12px] text-[#0F172A] hover:border-[#0052CC] hover:shadow-sm transition-all flex items-center gap-2"
                >
                  <span className="flex-1 min-w-0">{renderWithMentions(chip.label, knownSlugs)}</span>
                  {chip.behavior === 'compose' && <ChevronRight size={12} className="text-[#94A3B8] shrink-0" />}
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
                <div className="max-w-[85%] px-3.5 py-2 rounded-xl rounded-br-sm bg-[#0052CC] text-white text-[12.5px] leading-relaxed" data-testid="user-message">
                  {renderWithMentions(msg.text, knownSlugs)}
                </div>
              ) : (
                <div className={`max-w-[85%] px-3.5 py-2.5 rounded-xl rounded-bl-sm bg-white border text-[12.5px] leading-relaxed ${msg.failed ? 'border-[#F59E0B]' : 'border-[#E2E8F0]'}`}>
                  <div className="flex items-start gap-1.5 text-[#0F172A]">
                    {msg.failed
                      ? <AlertTriangle size={13} className="text-[#B45309] mt-0.5 shrink-0" />
                      : <Check size={13} className="text-[#10B981] mt-0.5 shrink-0" />}
                    <span className="min-w-0">{msg.text}</span>
                  </div>

                  {/* structured interactive insight cards — tangible output for read-only turns */}
                  {msg.insights && msg.insights.length > 0 && (
                    <div className="mt-1.5 space-y-2">
                      {msg.insights.map((ins, i) => <InsightCard key={i} insight={ins} />)}
                    </div>
                  )}

                  {/* structured agent step trace */}
                  {msg.steps && msg.steps.length > 0 && (
                    <StepTraceView steps={msg.steps} />
                  )}

                  {(msg.toolSummary || msg.engine) && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {msg.toolSummary && (
                        <span className="font-mono text-[9px] tracking-wider uppercase px-1.5 py-0.5 rounded bg-[#F1F5F9] text-[#475569]">
                          {msg.toolSummary}
                        </span>
                      )}
                      {msg.subagent && (
                        <span data-testid="subagent-badge" className="font-mono text-[9px] tracking-wider uppercase px-1.5 py-0.5 rounded bg-[#EFF6FF] text-[#0052CC] font-bold">
                          Subagent: {msg.subagent.title}
                        </span>
                      )}
                      {msg.shield && (
                        <span data-testid="shield-badge" className="font-mono text-[9px] tracking-wider uppercase px-1.5 py-0.5 rounded bg-[#FEF2F2] text-[#B91C1C] font-bold">
                          Trust Shield
                        </span>
                      )}
                      {msg.engine && msg.engine !== 'none' && (
                        <span className="font-mono text-[9px] tracking-wider uppercase px-1.5 py-0.5 rounded bg-[#F1F5F9] text-[#94A3B8]">
                          {msg.engine === 'llm' ? 'LLM tool-call' : msg.engine === 'ask-only' ? 'ask only' : 'local router'}
                        </span>
                      )}
                    </div>
                  )}

                  {/* action footer: compare + undo */}
                  {msg.undoSnapshot && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5" data-testid="edit-action-footer">
                      <button
                        onMouseDown={() => setComparing(msg.undoSnapshot!)}
                        onMouseUp={() => setComparing(null)}
                        onMouseLeave={() => setComparing(null)}
                        onTouchStart={() => setComparing(msg.undoSnapshot!)}
                        onTouchEnd={() => setComparing(null)}
                        data-testid="hold-to-compare"
                        className="flex items-center gap-1 px-2 py-0.5 rounded-full border border-[#E2E8F0] text-[10px] font-medium text-[#475569] hover:border-[#0052CC] hover:text-[#0052CC] transition-colors select-none"
                        title="Hold to see the resume before this edit"
                      >
                        <Eye size={10} /> Hold to Compare
                      </button>
                      <button
                        onClick={() => undoMessage(msg)}
                        data-testid="undo-message"
                        className="flex items-center gap-1 px-2 py-0.5 rounded-full border border-[#E2E8F0] text-[10px] font-medium text-[#475569] hover:border-[#0052CC] hover:text-[#0052CC] transition-colors"
                      >
                        <RotateCcw size={10} /> Undo Change
                      </button>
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
                Applying updates…
              </div>
            </motion.div>
          )}
        </div>

        {/* ============ COMPOSER ============ */}
        <div className="shrink-0 border-t border-[#E2E8F0] bg-white px-3 py-2.5">
          {/* honest provider gate — never fake edits without a live model */}
          <AnimatePresence>
            {providerBlocked && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="mb-2 overflow-hidden"
                data-testid="provider-gate-banner"
              >
                <div className="rounded-xl border border-[#F59E0B] bg-[#FFFBEB] px-3.5 py-2.5 flex items-start gap-2.5">
                  <AlertTriangle size={14} className="text-[#B45309] shrink-0 mt-0.5" />
                  <div className="flex-1 min-w-0">
                    <div className="text-[12px] font-semibold text-[#B45309]">AI Model Provider Not Connected</div>
                    <div className="text-[11px] text-[#92400E] leading-snug mt-0.5">
                      Orbit AI cannot run intelligent edits until you connect a local model server or cloud API key.
                      {provider?.detail ? <span className="block mt-0.5 text-[10px] opacity-80">{provider.detail}</span> : null}
                    </div>
                  </div>
                  <button
                    onClick={() => onConfigureAi?.()}
                    data-testid="configure-ai-provider"
                    className="shrink-0 px-3 py-1.5 rounded-lg bg-[#0052CC] text-white text-[11px] font-medium hover:bg-[#0043A8] transition-colors"
                  >
                    Configure AI Provider →
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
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

          {/* persistent quick examples strip — stays visible even after the
              conversation starts, so switching sub-tabs always shows what the
              active workflow can do. Each chip deep-links to its docs guide. */}
          <div className="mb-1.5" data-testid="quick-examples-strip">
            <button
              onClick={() => setExamplesOpen((o) => !o)}
              className="flex items-center gap-1 text-[9.5px] font-semibold uppercase tracking-[0.06em] text-[#94A3B8] hover:text-[#0052CC] transition-colors px-1 mb-1"
              data-testid="quick-examples-toggle"
            >
              <ChevronDown size={10} className={`transition-transform ${examplesOpen ? '' : '-rotate-90'}`} />
              Quick examples — {activeCategory.label}
            </button>
            {examplesOpen && (
              <div className="flex flex-wrap gap-1.5 px-0.5">
                {activeCategory.chips.map((chip) => (
                  <span key={chip.label} className="group inline-flex items-center rounded-full border border-[#E2E8F0] bg-white hover:border-[#0052CC] transition-colors overflow-hidden">
                    <button
                      onClick={() => activateChip(chip)}
                      data-testid={`strip-chip-${chip.label.slice(0, 20).replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`}
                      title={chip.prompt || 'Opens the job-description editor'}
                      className="px-2.5 py-1 text-[10px] font-medium text-[#475569] group-hover:text-[#0052CC] transition-colors"
                    >
                      {chip.label}
                    </button>
                    <a
                      href={`${docsBase}#${chip.guide}`}
                      target="_blank"
                      rel="noopener"
                      title="Open the matching guide in Docs & Guides"
                      data-testid={`strip-guide-${chip.label.slice(0, 16).replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`}
                      className="hidden group-hover:inline-flex items-center px-1.5 py-1 text-[9px] font-semibold text-[#94A3B8] hover:text-[#0052CC] border-l border-[#E2E8F0] transition-colors"
                      onClick={(e) => e.stopPropagation()}
                    >
                      Guide ↗
                    </a>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* elevated composer card */}
          <div className="relative rounded-2xl border border-[#CBD5E1] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.07)]" data-testid="composer-card">
            {/* mode pill — top row */}
            <div className="flex items-center gap-1.5 px-3 pt-2">
              <ModePill mode={mode} onChange={setMode} />
              {jdText && (
                <span className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#EFF6FF] text-[#0052CC] text-[10px] font-medium" data-testid="jd-attached-chip">
                  <Paperclip size={9} /> JD attached
                  <button onClick={() => setJdText(null)} className="hover:text-[#B91C1C]"><X size={9} /></button>
                </span>
              )}
              {activeMentions.map((slug) => (
                <span key={slug} className="flex items-center gap-1 bg-[#EFF6FF] text-[#0052CC] font-medium px-2 py-0.5 rounded-md text-[10px]" data-testid={`composer-pill-${slug}`}>
                  @{slug}
                  <button
                    onClick={() => setInput((cur) => cur.replace(new RegExp(`@${slug}\\s?`, 'g'), '').trimStart())}
                    className="hover:text-[#B91C1C]"
                  >
                    <X size={9} />
                  </button>
                </span>
              ))}
            </div>

            {/* input */}
            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                e.target.style.height = 'auto';
                e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void send(input);
                }
                if (e.key === 'Escape') setPlusOpen(false);
              }}
              placeholder={providerBlocked ? 'Connect an AI provider to enable Orbit AI' : "Describe what you'd like to edit or type @ to invoke a skill…"}
              disabled={thinking || providerBlocked}
              rows={1}
              data-testid="orbit-ai-input"
              className="w-full resize-none bg-transparent border-0 px-3 pt-1.5 pb-1 text-[13px] text-[#0F172A] outline-none placeholder:text-[#9AA3AF] disabled:opacity-60"
            />

            {/* @ autocomplete menu */}
            <AnimatePresence>
              {mentionQuery !== null && mentionOptions.length > 0 && (
                <motion.div
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 4 }}
                  className="absolute left-2 right-2 bottom-full mb-1.5 z-30 rounded-xl bg-white border border-[#E2E8F0] shadow-lg overflow-hidden"
                  data-testid="mention-autocomplete"
                >
                  <div className="px-3 py-1.5 font-mono text-[9px] tracking-widest uppercase text-[#94A3B8] border-b border-[#F1F5F9]">Skills</div>
                  {mentionOptions.map((sk) => {
                    const Icon = skillIcon(sk.slug);
                    return (
                      <button
                        key={sk.slug}
                        onClick={() => insertSkillMention(sk.slug)}
                        data-testid={`mention-option-${sk.slug}`}
                        className="w-full flex items-center gap-2.5 px-3 py-2 text-left hover:bg-[#F8FAFC] transition-colors"
                      >
                        <span className="w-6 h-6 rounded-lg bg-[#EFF6FF] text-[#0052CC] flex items-center justify-center shrink-0"><Icon size={12} /></span>
                        <span className="min-w-0">
                          <span className="block text-[12px] font-medium text-[#0052CC]">@{sk.slug}</span>
                          <span className="block text-[10px] text-[#64748B] truncate">{sk.description}</span>
                        </span>
                      </button>
                    );
                  })}
                </motion.div>
              )}
            </AnimatePresence>

            {/* bottom action bar */}
            <div className="flex items-center gap-1.5 px-2 pb-2">
              {/* + button → action popover */}
              <div className="relative">
                <button
                  onClick={() => { setPlusOpen((o) => !o); setSkillPickerOpen(false); setJdEditorOpen(false); }}
                  data-testid="composer-plus"
                  className={`w-8 h-8 rounded-full border flex items-center justify-center transition-colors ${plusOpen ? 'border-[#0052CC] text-[#0052CC] bg-[#EFF6FF]' : 'border-[#E2E8F0] text-[#475569] hover:border-[#0052CC] hover:text-[#0052CC]'}`}
                  aria-label="Actions"
                >
                  <Plus size={15} />
                </button>
                <AnimatePresence>
                  {plusOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 4, scale: 0.97 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 4, scale: 0.97 }}
                      transition={{ duration: 0.15 }}
                      className="absolute left-0 bottom-full mb-2 z-30 w-64 rounded-xl bg-white border border-[#E2E8F0] shadow-lg overflow-hidden"
                      data-testid="plus-menu"
                    >
                      {/* attach JD */}
                      <button
                        onClick={() => { setJdEditorOpen((o) => !o); setSkillPickerOpen(false); }}
                        data-testid="plus-attach-jd"
                        className="w-full flex items-center gap-2.5 px-3 py-2.5 text-left hover:bg-[#F8FAFC] transition-colors"
                      >
                        <span className="w-6 h-6 rounded-lg bg-[#F1F5F9] text-[#475569] flex items-center justify-center shrink-0"><Paperclip size={12} /></span>
                        <span className="text-[12px] font-medium text-[#0F172A]">Attach Job Description / File</span>
                      </button>
                      {jdEditorOpen && (
                        <div className="px-3 pb-2.5">
                          <textarea
                            value={jdDraft}
                            onChange={(e) => setJdDraft(e.target.value)}
                            placeholder="Paste the job description here…"
                            rows={4}
                            data-testid="jd-paste-area"
                            className="w-full resize-none rounded-lg border border-[#E2E8F0] px-2.5 py-2 text-[11px] text-[#0F172A] outline-none focus:border-[#0052CC]"
                          />
                          <div className="flex gap-1.5 mt-1.5">
                            <label className="flex-1 text-center px-2 py-1 rounded-lg border border-[#E2E8F0] text-[10px] font-medium text-[#475569] hover:border-[#0052CC] hover:text-[#0052CC] cursor-pointer transition-colors">
                              Import .txt/.md
                              <input
                                type="file"
                                accept=".txt,.md,.text"
                                className="hidden"
                                data-testid="jd-file-input"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  if (!f) return;
                                  const reader = new FileReader();
                                  reader.onload = () => setJdDraft(String(reader.result ?? ''));
                                  reader.readAsText(f);
                                }}
                              />
                            </label>
                            <button
                              onClick={() => {
                                if (jdDraft.trim().length < 20) { notify?.('Paste at least a few lines of the job description'); return; }
                                setJdText(jdDraft.trim());
                                setJdEditorOpen(false);
                                setPlusOpen(false);
                                notify?.('Job description attached — it will be included with your next message');
                              }}
                              data-testid="jd-attach-confirm"
                              className="flex-1 px-2 py-1 rounded-lg bg-[#0052CC] text-white text-[10px] font-medium hover:bg-[#0043A8] transition-colors"
                            >
                              Attach
                            </button>
                          </div>
                        </div>
                      )}

                      {/* choose skills */}
                      <button
                        onClick={() => { setSkillPickerOpen((o) => !o); setJdEditorOpen(false); }}
                        data-testid="plus-choose-skills"
                        className="w-full flex items-center gap-2.5 px-3 py-2.5 text-left hover:bg-[#F8FAFC] transition-colors border-t border-[#F1F5F9]"
                      >
                        <span className="w-6 h-6 rounded-lg bg-[#F1F5F9] text-[#475569] flex items-center justify-center shrink-0"><AtSign size={12} /></span>
                        <span className="text-[12px] font-medium text-[#0F172A]">Choose Skills (@)</span>
                      </button>
                      {skillPickerOpen && (
                        <div className="max-h-44 overflow-y-auto border-t border-[#F1F5F9]" data-testid="skill-picker-list">
                          {enabledSkills.length === 0 && (
                            <div className="px-3 py-2.5 text-[11px] text-[#64748B]">All skills are toggled off — re-enable them in Manage Skills.</div>
                          )}
                          {enabledSkills.map((sk) => {
                            const Icon = skillIcon(sk.slug);
                            return (
                              <button
                                key={sk.slug}
                                onClick={() => {
                                  setInput((cur) => (cur ? cur.replace(/\s*$/, '') + ' ' : '') + `@${sk.slug} `);
                                  setPlusOpen(false);
                                  inputRef.current?.focus();
                                }}
                                data-testid={`pick-skill-${sk.slug}`}
                                className="w-full flex items-center gap-2.5 px-3 py-2 text-left hover:bg-[#F8FAFC] transition-colors"
                              >
                                <span className="w-6 h-6 rounded-lg bg-[#EFF6FF] text-[#0052CC] flex items-center justify-center shrink-0"><Icon size={12} /></span>
                                <span className="min-w-0">
                                  <span className="block text-[12px] font-medium text-[#0052CC]">@{sk.slug}</span>
                                  <span className="block text-[10px] text-[#64748B] truncate">{sk.description}</span>
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {/* manage skills */}
                      <button
                        onClick={() => { setPlusOpen(false); setManageOpen(true); }}
                        data-testid="plus-manage-skills"
                        className="w-full flex items-center gap-2.5 px-3 py-2.5 text-left hover:bg-[#F8FAFC] transition-colors border-t border-[#F1F5F9]"
                      >
                        <span className="w-6 h-6 rounded-lg bg-[#F1F5F9] text-[#475569] flex items-center justify-center shrink-0"><SlidersHorizontal size={12} /></span>
                        <span className="text-[12px] font-medium text-[#0F172A]">Manage Skills</span>
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              <div className="flex-1" />

              {/* mic */}
              <button
                onClick={() => void onMicClick()}
                disabled={micBusy}
                data-testid="orbit-ai-mic"
                title={voice.state === 'unloaded' ? 'First click downloads the offline voice model (39 MB) — zero audio leaves this machine' : 'Dictate with the offline voice model'}
                className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors shrink-0 ${
                  voice.state === 'recording'
                    ? 'bg-[#EF4444] text-white'
                    : 'border border-[#E2E8F0] text-[#475569] hover:border-[#0052CC] hover:text-[#0052CC]'
                } disabled:opacity-40`}
              >
                {voice.state === 'recording' ? <Square size={13} /> : <Mic size={14} />}
              </button>

              {/* send */}
              <button
                onClick={() => void send(input)}
                disabled={thinking || !input.trim() || providerBlocked}
                title={providerBlocked ? 'Connect an AI provider to enable Orbit AI' : 'Send'}
                data-testid="orbit-ai-send"
                className="w-8 h-8 rounded-full bg-[#0052CC] text-white flex items-center justify-center hover:bg-[#0043A8] transition-colors disabled:opacity-40 shrink-0"
                aria-label="Send"
              >
                <ArrowUp size={15} />
              </button>

              {/* undo/redo */}
              <button
                onClick={undo}
                disabled={!history.canUndo}
                className="w-8 h-8 rounded-full border border-[#E2E8F0] text-[#475569] flex items-center justify-center hover:bg-[#F8FAFC] transition-colors disabled:opacity-30 shrink-0"
                aria-label="Undo"
                title="Undo last change"
              >
                <RotateCcw size={13} />
              </button>
              <button
                onClick={redo}
                disabled={!history.canRedo}
                className="w-8 h-8 rounded-full border border-[#E2E8F0] text-[#475569] flex items-center justify-center hover:bg-[#F8FAFC] transition-colors disabled:opacity-30 shrink-0"
                aria-label="Redo"
                title="Redo"
              >
                <RefreshCcw size={13} />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ---- Right pane: live A4 canvas — clean paper desk (52%) ---- */}
      <div className="flex-1 min-w-0 relative" ref={rightPaneRef}>
        {/* processing-only luminescent border shimmer — cobalt→indigo, strictly
            while the agent executes tools, fading out on completion */}
        <AnimatePresence>
          {shimmerActive && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.3 }}
              className="absolute inset-0 z-20 pointer-events-none rounded-xl"
              data-testid="shimmer-border"
              style={{
                padding: '1.5px',
                background: 'linear-gradient(120deg, #0052CC, #6366F1, #0052CC, #818CF8, #0052CC)',
                backgroundSize: '300% 300%',
                animation: 'orbitShimmer 2.2s linear infinite',
                WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                WebkitMaskComposite: 'xor',
                maskComposite: 'exclude',
              }}
            />
          )}
        </AnimatePresence>
        <style>{`@keyframes orbitShimmer { 0% { background-position: 0% 50%; } 100% { background-position: 300% 50%; } }`}</style>

        {/* comparing badge */}
        <AnimatePresence>
          {comparing && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="absolute top-2 left-1/2 -translate-x-1/2 z-30 px-3 py-1 rounded-full bg-[#0F172A] text-white text-[10.5px] font-medium shadow-lg pointer-events-none"
              data-testid="comparing-badge"
            >
              Before — release to return to current
            </motion.div>
          )}
        </AnimatePresence>

        <LiveA4ResumePreview
          compareBefore={compareBefore}
          profile={comparing ?? present}
          design={comparing ? clampDesignConfig(comparing.design ?? DEFAULT_RESUME_DESIGN) : design}
          onDesignChange={(d) => set({ design: d })}
          notify={notify}
          onUndo={undo}
          onRedo={redo}
          canUndo={history.canUndo}
          canRedo={history.canRedo}
          onSectionSpark={onSectionSpark}
        />
        {/* particle swarm — mounted ONLY while active; the desk is 100%
            clean at rest, zero idle visual clutter */}
        {swarmVisible && (
          <div className="absolute inset-0 pointer-events-none z-10" data-testid="swarm-overlay">
            <SwarmCanvas active={true} target={sparkActive ? sparkTarget : null} />
          </div>
        )}
      </div>

      {/* ---- Manage Skills drawer ---- */}
      <SubagentManagerModal
        open={subagentsOpen}
        onClose={() => setSubagentsOpen(false)}
        notify={notify}
      />
      <ManageSkillsDrawer
        open={manageOpen}
        onClose={() => { setManageOpen(false); refreshSkills(); }}
        skills={skills}
        onToggle={toggleSkill}
        onCreated={() => refreshSkills()}
        notify={notify}
      />
      <CapabilityBrowser
        open={capabilitiesOpen}
        onClose={() => setCapabilitiesOpen(false)}
        onPrompt={(prompt) => activateChip({ label: 'capability', prompt, behavior: 'compose' })}
      />
    </div>
  );
}

/* ================= step trace (collapsible) ================= */

function StepTraceView({ steps }: { steps: StepTrace[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-1.5" data-testid="step-trace">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1 text-[10px] font-medium text-[#64748B] hover:text-[#0052CC] transition-colors"
        data-testid="step-trace-toggle"
      >
        <ChevronRight size={10} className={`transition-transform ${open ? 'rotate-90' : ''}`} />
        {open ? 'Hide' : 'Show'} agent steps ({steps.length})
      </button>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
            <div className="mt-1 space-y-1 pl-1 border-l-2 border-[#E2E8F0] ml-1">
              {steps.map((s, i) => (
                <div key={i} className="flex items-center gap-1.5 pl-2 text-[10.5px] text-[#475569]" data-testid="step-trace-item">
                  <Check size={9} className="text-[#10B981] shrink-0" />
                  {s.label}
                </div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ================= mode pill ================= */

function ModePill({ mode, onChange }: { mode: 'edit' | 'ask'; onChange: (m: 'edit' | 'ask') => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative" data-testid="mode-pill">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F1F5F9] text-[10px] font-medium text-[#475569] hover:bg-[#E2E8F0] transition-colors"
        data-testid="mode-pill-button"
      >
        {mode === 'edit' ? 'Allow Resume Edits' : 'Ask Only (Read-Only)'}
        <ChevronDown size={9} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 3 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 3 }}
            className="absolute left-0 bottom-full mb-1 z-40 w-56 rounded-xl bg-white border border-[#E2E8F0] shadow-lg overflow-hidden"
          >
            {([
              { id: 'edit' as const, label: 'Allow Resume Edits', desc: 'Agent applies changes directly to your resume' },
              { id: 'ask' as const, label: 'Ask Only (Read-Only)', desc: 'Agent advises but never mutates your resume' },
            ]).map((opt) => (
              <button
                key={opt.id}
                onClick={() => { onChange(opt.id); setOpen(false); }}
                data-testid={`mode-${opt.id}`}
                className={`w-full text-left px-3 py-2 hover:bg-[#F8FAFC] transition-colors ${mode === opt.id ? 'bg-[#EFF6FF]' : ''}`}
              >
                <div className="text-[11.5px] font-medium text-[#0F172A]">{opt.label}</div>
                <div className="text-[10px] text-[#64748B]">{opt.desc}</div>
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ================= manage skills drawer ================= */

function ManageSkillsDrawer({
  open,
  onClose,
  skills,
  onToggle,
  onCreated,
  notify,
}: {
  open: boolean;
  onClose: () => void;
  skills: SkillDef[];
  onToggle: (slug: string, enabled: boolean) => void;
  onCreated: () => void;
  notify?: (msg: string) => void;
}) {
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [instructions, setInstructions] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const create = async () => {
    setCreating(true);
    setError(null);
    try {
      const res = await fetch('/api/skills', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, description, instructions }),
      });
      const data = await res.json();
      if (!data?.ok) {
        setError(data?.error ?? 'Failed to create skill');
        return;
      }
      setName(''); setDescription(''); setInstructions('');
      setCreateOpen(false);
      onCreated();
      notify?.(`Skill @${data.skill.slug} created — type @ in the composer to use it`);
    } catch {
      setError('Server unreachable');
    } finally {
      setCreating(false);
    }
  };

  const upload = (file: File) => {
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await fetch('/api/skills/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ content: String(reader.result ?? '') }),
        });
        const data = await res.json();
        if (!data?.ok) {
          notify?.(data?.error ?? 'Invalid SKILL.md');
          return;
        }
        onCreated();
        notify?.(`Imported @${data.skill.slug}`);
      } catch {
        notify?.('Upload failed — server unreachable');
      }
    };
    reader.readAsText(file);
  };

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-[#0F172A]/30 z-40"
            onClick={onClose}
          />
          <motion.div
            initial={{ x: 380, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 380, opacity: 0 }}
            transition={{ type: 'spring', damping: 28, stiffness: 300 }}
            className="fixed right-0 top-0 bottom-0 w-[380px] z-50 bg-white border-l border-[#E2E8F0] shadow-2xl flex flex-col"
            data-testid="manage-skills-drawer"
          >
            <div className="flex items-center gap-2 px-4 py-3 border-b border-[#E2E8F0] shrink-0">
              <SlidersHorizontal size={14} className="text-[#0052CC]" />
              <div className="flex-1">
                <div className="text-[13px] font-semibold text-[#0F172A]">Manage Skills</div>
                <div className="text-[10px] text-[#64748B]">Industry-standard SKILL.md — toggle, create, or import</div>
              </div>
              <button onClick={onClose} className="p-1 rounded-lg text-[#64748B] hover:bg-[#F1F5F9] transition-colors"><X size={14} /></button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-2">
              {skills.map((sk) => {
                const Icon = skillIcon(sk.slug);
                return (
                  <div key={sk.slug} className="flex items-start gap-2.5 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5" data-testid={`skill-row-${sk.slug}`}>
                    <span className="w-7 h-7 rounded-lg bg-[#EFF6FF] text-[#0052CC] flex items-center justify-center shrink-0 mt-0.5"><Icon size={13} /></span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[12px] font-semibold text-[#0F172A]">@{sk.slug}</span>
                        {!sk.builtin && <span className="text-[8.5px] font-mono uppercase tracking-wider px-1 py-px rounded bg-[#F1F5F9] text-[#64748B]">custom</span>}
                      </div>
                      <div className="text-[10.5px] text-[#64748B] leading-snug mt-0.5">{sk.description}</div>
                    </div>
                    {/* ON/OFF toggle switch */}
                    <button
                      onClick={() => void onToggle(sk.slug, !sk.enabled)}
                      data-testid={`skill-toggle-${sk.slug}`}
                      className={`relative w-9 h-5 rounded-full transition-colors shrink-0 mt-1 ${sk.enabled ? 'bg-[#0052CC]' : 'bg-[#CBD5E1]'}`}
                      role="switch"
                      aria-checked={sk.enabled}
                    >
                      <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${sk.enabled ? 'translate-x-[18px]' : 'translate-x-0.5'}`} />
                    </button>
                  </div>
                );
              })}
            </div>

            {/* create / upload */}
            <div className="shrink-0 border-t border-[#E2E8F0] px-4 py-3 space-y-2">
              {!createOpen ? (
                <div className="flex gap-2">
                  <button
                    onClick={() => setCreateOpen(true)}
                    data-testid="open-create-skill"
                    className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#0052CC] text-white text-[11.5px] font-medium hover:bg-[#0043A8] transition-colors"
                  >
                    <Plus size={12} /> Create Custom Skill
                  </button>
                  <button
                    onClick={() => fileRef.current?.click()}
                    data-testid="upload-skill-md"
                    className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-[#E2E8F0] text-[11.5px] font-medium text-[#475569] hover:border-[#0052CC] hover:text-[#0052CC] transition-colors"
                  >
                    <Upload size={12} /> Upload SKILL.md
                  </button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".md,.markdown,.txt"
                    className="hidden"
                    data-testid="skill-file-input"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) upload(f);
                      e.target.value = '';
                    }}
                  />
                </div>
              ) : (
                <div className="space-y-2" data-testid="create-skill-form">
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Skill name (e.g. HR Leadership Tone)"
                    data-testid="skill-name-input"
                    className="w-full rounded-lg border border-[#E2E8F0] px-2.5 py-1.5 text-[11.5px] outline-none focus:border-[#0052CC]"
                  />
                  <input
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="When to use — one-line description the agent reads"
                    data-testid="skill-desc-input"
                    className="w-full rounded-lg border border-[#E2E8F0] px-2.5 py-1.5 text-[11.5px] outline-none focus:border-[#0052CC]"
                  />
                  <textarea
                    value={instructions}
                    onChange={(e) => setInstructions(e.target.value)}
                    placeholder="Instructions — what the agent must do, and what it must never do"
                    rows={3}
                    data-testid="skill-instructions-input"
                    className="w-full resize-none rounded-lg border border-[#E2E8F0] px-2.5 py-1.5 text-[11.5px] outline-none focus:border-[#0052CC]"
                  />
                  {error && <div className="text-[10.5px] text-[#B91C1C]" data-testid="skill-create-error">{error}</div>}
                  <div className="flex gap-2">
                    <button
                      onClick={() => void create()}
                      disabled={creating || !name.trim() || !description.trim() || !instructions.trim()}
                      data-testid="skill-create-submit"
                      className="flex-1 px-3 py-1.5 rounded-lg bg-[#0052CC] text-white text-[11px] font-medium hover:bg-[#0043A8] transition-colors disabled:opacity-40"
                    >
                      {creating ? 'Writing SKILL.md…' : 'Create Skill'}
                    </button>
                    <button
                      onClick={() => { setCreateOpen(false); setError(null); }}
                      className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] text-[11px] font-medium text-[#475569] hover:bg-[#F8FAFC] transition-colors"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
