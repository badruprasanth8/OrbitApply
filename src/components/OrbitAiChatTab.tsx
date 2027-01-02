import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Sparkles, Mic, RotateCcw, RefreshCcw, Check, AlertTriangle, Square,
  Plus, Paperclip, AtSign, SlidersHorizontal, ChevronDown, ArrowUp, X,
  Eye, ChevronRight, FileText, ShieldCheck,
} from 'lucide-react';
import { StepTraceView, ModePill, ManageSkillsDrawer, skillIcon, type StepTrace, type SkillDef } from './chat-widgets';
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
 * AI Editor — conversational resume workspace in the
 * Executive Light slate/cobalt design system. Composer: `+` action menu,
 * `@skill` mentions backed by industry-standard SKILL.md files, mode
 * selector (edit vs ask-only), and the Firefox-style on-device voice engine.
 * Every mutation executes through the session-scoped MCP registry; at rest
 * the A4 canvas is 100% clean — a luminescent border shimmer appears only
 * while tools execute.
 */


/** Visual diff chips (#506): what actually changed, as glanceable color-coded
 *  chips instead of buried in prose. Computed snapshot-vs-merged so nothing
 *  is claimed that didn't happen — consistent with the honesty gate. */
function diffChips(before: ResumeProfile, merged: Partial<ResumeProfile>): Array<{ label: string; tone: 'green' | 'blue' | 'amber' | 'violet' }> {
  const chips: Array<{ label: string; tone: 'green' | 'blue' | 'amber' | 'violet' }> = [];
  if (merged.skills) {
    const added = merged.skills.filter((s) => !before.skills.some((b) => b.toLowerCase() === s.toLowerCase()));
    for (const s of added.slice(0, 4)) chips.push({ label: `+ ${s}`, tone: 'green' });
    if (added.length > 4) chips.push({ label: `+${added.length - 4} more skills`, tone: 'green' });
  }
  if (merged.summary && merged.summary !== before.summary) chips.push({ label: 'summary rewritten', tone: 'blue' });
  if (merged.experience) {
    let changed = 0;
    for (const e of merged.experience) {
      const orig = before.experience.find((b) => b.id === e.id);
      if (!orig || JSON.stringify(orig.highlights) !== JSON.stringify(e.highlights) || orig.role !== e.role || orig.company !== e.company) changed += 1;
    }
    if (changed > 0) chips.push({ label: `${changed} ${changed === 1 ? 'role' : 'roles'} edited`, tone: 'amber' });
  }
  if (merged.design) chips.push({ label: 'design updated', tone: 'violet' });
  if (merged.education) chips.push({ label: 'education updated', tone: 'blue' });
  return chips;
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
  chips?: Array<{ label: string; tone: 'green' | 'blue' | 'amber' | 'violet' }>;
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

/**
 * Median salary signal from the scan inventory for the copilot's screening
 * replies. Honestly bounded: requires n>=3 salary-carrying jobs, reports the
 * sample size, and never pretends the self-selected scan inventory is a
 * market survey. Returns null when there's nothing honest to say.
 */
function computeMarketSalarySummary(): { count: number; median: number; low: number; high: number; currency: string } | null {
  try {
    const raw = localStorage.getItem('orbit-market-jobs');
    if (!raw) return null;
    const jobs = JSON.parse(raw) as Array<{ salaryMin?: number; salaryMax?: number; salaryCurrency?: string }>;
    // salaries only compare within one currency — a median across mixed
    // USD/EUR/INR rows is a meaningless number. group, take the dominant
    // currency, require the sample inside it.
    const byCurrency = new Map<string, number[]>();
    for (const j of jobs) {
      const min = Number(j.salaryMin ?? 0);
      const max = Number(j.salaryMax ?? 0);
      const point = min > 0 && max > 0 ? (min + max) / 2 : min > 0 ? min : max > 0 ? max : 0;
      if (!(point > 0)) continue;
      const cur = String(j.salaryCurrency ?? 'USD').toUpperCase();
      if (!byCurrency.has(cur)) byCurrency.set(cur, []);
      byCurrency.get(cur)!.push(point);
    }
    let best: { cur: string; points: number[] } | null = null;
    for (const [cur, points] of byCurrency) {
      if (!best || points.length > best.points.length) best = { cur, points };
    }
    if (!best || best.points.length < 3) return null;
    const sorted = [...best.points].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    // even samples average the two middles — taking the higher one overstates
    const median = sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    return {
      count: sorted.length,
      median: Math.round(median),
      low: Math.round(sorted[Math.floor(sorted.length * 0.25)]),
      high: Math.round(sorted[Math.floor(sorted.length * 0.75)]),
      currency: best.cur,
    };
  } catch {
    return null;
  }
}

interface PersistedMessage { role: 'user' | 'assistant'; text: string; engine?: string }
interface PersistedSession { sessionId: string; revision: number | null; appliedRevision: number; transcript?: PersistedMessage[]; seenRunAt?: number }

function loadSession(storageKey: string): PersistedSession {
  try {
    const raw = localStorage.getItem(storageKey);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed.sessionId === 'string') {
      return {
        sessionId: parsed.sessionId,
        revision: typeof parsed.revision === 'number' ? parsed.revision : null,
        appliedRevision: typeof parsed.appliedRevision === 'number' ? parsed.appliedRevision : 0,
        seenRunAt: typeof parsed.seenRunAt === 'number' ? parsed.seenRunAt : 0,
        transcript: Array.isArray(parsed.transcript)
          ? parsed.transcript.filter((m: unknown) =>
              m && typeof m === 'object'
              && ((m as PersistedMessage).role === 'user' || (m as PersistedMessage).role === 'assistant')
              && typeof (m as PersistedMessage).text === 'string').slice(-30)
          : undefined,
      };
    }
  } catch { /* corrupted or blocked storage — fresh session */ }
  return { sessionId: crypto.randomUUID(), revision: null, appliedRevision: 0 };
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
  /* ---- session + history ----
     Session state persists per profile across navigation — the #285 bug:
     sessionId regenerated per mount (orphaning the server revision chain
     into 409 cascades) and an in-flight request's pending state died with
     the unmount, so the UI looked idle while inference kept running and
     finished patches could be lost. localStorage continuity + the server
     execution journal fix both. */
  // #362: hosted multi-tenant serves every account from the same origin —
  // localStorage is per-origin, so a profile-scoped key alone collides across
  // accounts on a shared browser (the previous account's full transcript
  // surfaced after sign-out/sign-in, production-verified). the workspace id
  // is a random uuid the tenant generates once — namespacing by it isolates
  // accounts structurally without carrying any personal material. cached in
  // localStorage so the key is stable synchronously after first resolution;
  // 'pending' converges on first fetch and re-keys below.
  const [workspaceNs, setWorkspaceNs] = useState(() => {
    try { return localStorage.getItem('orbit-workspace-id') ?? 'pending'; } catch { return 'pending'; }
  });
  useEffect(() => {
    let alive = true;
    fetch('/api/config/platform').then((r) => r.json()).then((d) => {
      const id = typeof d?.workspaceId === 'string' ? d.workspaceId : '';
      if (alive && id) {
        try { localStorage.setItem('orbit-workspace-id', id); } catch { /* private mode */ }
        setWorkspaceNs(id);
      }
    }).catch(() => {});
    return () => { alive = false; };
  }, []);
  const storageKey = `copilot-session:${workspaceNs}:${profileId}`;
  const persisted = useRef<PersistedSession | null>(null);
  if (persisted.current === null) {
    persisted.current = loadSession(storageKey);
  }
  const persistSession = () => {
    try { localStorage.setItem(storageKey, JSON.stringify(persisted.current)); } catch { /* storage blocked — continuity degrades, editing still works */ }
  };
  // mounted guard — the dead-closure poison: a fetch that completes AFTER
  // unmount must not apply or record anything. its set() writes into a dead
  // history stack yet appliedRevision would still be persisted, so the
  // rehydration guard would then skip the edit forever. dropping everything
  // here leaves recovery entirely to the remount — where it actually works.
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  const sessionId = persisted.current.sessionId;
  const [history, setHistory] = useState(() => createHistoryStack(profile));
  // mobile-first: below md the chat and preview panes are mutually exclusive
  // full-height surfaces behind a segmented toggle, instead of a scroll-hunt.
  const [mobilePane, setMobilePane] = useState<'chat' | 'preview'>('chat');
  const activeRef = useRef(`${workspaceNs}:${profileId}`);
  useEffect(() => {
    if (activeRef.current !== `${workspaceNs}:${profileId}`) {
      activeRef.current = `${workspaceNs}:${profileId}`;
      netEdits.current = 0;
      setHistory(createHistoryStack(profile));
      // session state is per-profile: save-as-copy switches profileId, and
      // the copy's server-side revision chain starts fresh — carrying the
      // original profile's appliedRevision across would make the guard
      // discard every edit at or below it. reload under the new key.
      persisted.current = loadSession(`copilot-session:${workspaceNs}:${profileId}`);
      revisionRef.current = persisted.current.revision;
      // the transcript is per-profile too: leaving the old profile's messages
      // in state would (a) show the wrong conversation and (b) let the
      // persistence effect overwrite the destination profile's saved chat
      // with it. restore the destination transcript — or a clean slate.
      const savedTranscript = persisted.current.transcript;
      if (savedTranscript && savedTranscript.length > 0) {
        setMessages(savedTranscript.map((m) => {
          msgId += 1;
          return { id: msgId, role: m.role, text: m.text, engine: m.engine };
        }));
      } else {
        setMessages([]);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileId, workspaceNs]);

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

  /* ---- deep-link hydration: ?mode=ai-editor&cat=X&prompt=Y from the docs
     portal's "Try in AI Editor →" buttons. Parsed once at module load (see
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
  const revisionRef = useRef<number | null>(persisted.current.revision);
  const threadRef = useRef<HTMLDivElement>(null);

  // Revision-guarded merged application — the idempotency key shared by the
  // live path and navigation rehydration. A mutation whose revision was
  // already applied is skipped, so a patch can never land twice even when
  // both the original closure and the remount see it. Returns the merged
  // patch (applied as ONE history entry) plus display pieces.
  const applyServerResults = (results: Array<{ revision?: number; error?: string; noOp?: boolean; patch?: object; summary?: string; tool?: string }>) => {
    let merged: Partial<ResumeProfile> = {};
    const summaries: string[] = [];
    let latestRevision: number | null = null;
    let working = present;
    for (const r of results) {
      if (typeof r.revision === 'number') latestRevision = r.revision;
      if (r.error) continue;
      const alreadyApplied = typeof r.revision === 'number' && r.revision <= (persisted.current?.appliedRevision ?? 0);
      if (!r.noOp && r.patch && Object.keys(r.patch).length > 0 && !alreadyApplied) {
        const step = applyCopilotPatchToProfile(working, r.patch as CopilotPatch);
        merged = { ...merged, ...step };
        working = { ...working, ...step } as ResumeProfile;
        if (typeof r.revision === 'number' && persisted.current) {
          persisted.current.appliedRevision = Math.max(persisted.current.appliedRevision, r.revision);
        }
      }
      if (r.summary) summaries.push(r.summary);
    }
    if (latestRevision !== null) revisionRef.current = latestRevision;
    if (persisted.current) {
      persisted.current.revision = revisionRef.current;
      persistSession();
    }
    return { merged, summaries };
  };

  // Navigation rehydration: ask the server whether this session has work in
  // flight or results the unmount cost us. Poll while in-flight — honestly
  // showing the pending state the user expected — then apply exactly the
  // mutations missed, never twice.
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
          const runAt = typeof status.lastRun.at === 'number' ? status.lastRun.at : 0;
          const runUnseen = runAt > (persisted.current?.seenRunAt ?? 0);
          if (runUnseen) {
            const unseen = status.lastRun.results.filter((r: { revision?: number }) =>
              typeof r.revision !== 'number' || r.revision > (persisted.current?.appliedRevision ?? 0));
            const { merged, summaries } = applyServerResults(unseen);
            if (Object.keys(merged).length > 0) set(merged);
            const appliedSomething = Object.keys(merged).length > 0;
            const replyText = typeof status.lastRun.message === 'string' && status.lastRun.message.trim()
              ? status.lastRun.message
              : (summaries.join(' · ') || (appliedSomething ? 'Resume updated' : 'No edit needed'));
            msgId += 1;
            setMessages((m) => [...m, {
              id: msgId,
              role: 'assistant',
              text: replyText + (appliedSomething ? ' — applied while you were away' : ' — answered while you were away'),
              engine: status.lastRun.engine,
            }]);
            if (persisted.current) {
              persisted.current.seenRunAt = Math.max(persisted.current.seenRunAt ?? 0, runAt);
              persistSession();
            }
          }
        }
        setThinking(false);
      } catch { /* status probe failed — editing still works live */ }
    };
    void rehydrate();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
    // profileId, not just mount: the editor stays mounted across save-as-copy
    // profile switches, so a run that completed on profile A while the user
    // was in profile B would never be recovered — the closure guard correctly
    // discards cross-profile completions, and THIS refire is what picks them
    // up when the user switches back. the probe is watermark/revision-guarded,
    // so refiring is idempotent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileId]);

  useEffect(() => {
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, thinking]);

  // Transcript continuity — the surviving half of the #285 complaint: even
  // when patches rehydrated silently, the conversation itself reset to a
  // pristine idle chat on every navigation, so the user had zero evidence
  // anything happened. The transcript rides inside the same localStorage
  // blob (bounded to the last 30 messages — display pieces only), restored
  // on mount exactly once.
  const transcriptRestoredRef = useRef(false);
  useEffect(() => {
    if (transcriptRestoredRef.current) {
      if (persisted.current) {
        persisted.current.transcript = messages
          .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string')
          .slice(-30)
          .map((m) => ({ role: m.role as 'user' | 'assistant', text: m.text, engine: m.engine }));
        persistSession();
      }
      return;
    }
    transcriptRestoredRef.current = true;
    const saved = persisted.current?.transcript;
    if (saved && saved.length > 0) {
      const restored = saved.map((m) => {
        msgId += 1;
        return { id: msgId, role: m.role, text: m.text, engine: m.engine };
      });
      setMessages((current) => (current.length <= 1 ? [...restored] : current));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages]);

  const send = async (rawMessage: string) => {
    let message = rawMessage.trim();
    if (!message || thinking) return;
    const sentProfileId = activeRef.current;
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
          // market salary context for grounded screening-reply guidance —
          // computed here because scan inventory lives client-side. compact
          // percentiles only; the server never sees raw job data.
          marketSalary: computeMarketSalarySummary(),
          ...(withRevision && revisionRef.current !== null ? { expectedRevision: revisionRef.current } : {}),
        }),
      });
      return { status: res.status, json: await res.json() };
    };

    try {
      let out = await fire(true);
      if (out.status === 409) out = await fire(false);

      // dead-closure poison guard: completing after unmount must leave zero
      // trace — recovery belongs to the remount's rehydration, which CAN
      // actually reach the live draft. see mountedRef above.
      if (!mountedRef.current) return;
      // same discipline across a profile switch: the closure belongs to the
      // profile it was sent from. completing into the destination profile
      // would apply the source profile's patches to the wrong draft and
      // watermark the wrong session blob — each profile's own rehydration
      // recovers the outcome honestly instead.
      if (activeRef.current !== sentProfileId) return;

      if (!out.json?.ok) {
        msgId += 1;
        setMessages((m) => [...m, { id: msgId, role: 'assistant', text: out.json?.error ?? 'AI editor request failed — is the server running?', failed: true }]);
        return;
      }

      // watermark this turn as seen — the server stamps every terminal run
      // with runAt; rehydration only reports runs newer than the watermark,
      // so a turn the live closure already rendered is never duplicated.
      if (typeof out.json.runAt === 'number' && persisted.current) {
        persisted.current.seenRunAt = Math.max(persisted.current.seenRunAt ?? 0, out.json.runAt);
        persistSession();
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
      // the exact pre-command state — revision-guarded so the rehydration
      // path can never double-apply what this closure already applied.
      const snapshot = present;
      const { merged, summaries } = applyServerResults(results);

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
          text: (summaries.join(' · ') || 'Done') + (Object.keys(merged).length === 0 && summaries.length > 0
            ? ' — no visible change: the resume already matches this edit'
            : ''),
          chips: Object.keys(merged).length > 0 ? diffChips(snapshot, merged) : undefined,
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
      setMessages((m) => [...m, { id: msgId, role: 'assistant', text: 'AI editor unreachable — is the resume-scan server running?', failed: true }]);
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
    <div className="h-full min-h-0 flex flex-col md:flex-row gap-4 overflow-y-auto md:overflow-visible" data-testid="orbit-ai-chat-tab">
      {/* mobile pane toggle — phones show one surface at a time; the md:flex-row
          layout above md is unchanged. both panes stay mounted (css-hidden) so
          draft state, scroll positions and the preview zoom survive switching */}
      <div className="md:hidden flex rounded-lg border border-[#E2E8F0] bg-white p-0.5 shrink-0" data-testid="mobile-pane-toggle">
        {(['chat', 'preview'] as const).map((pane) => (
          <button
            key={pane}
            onClick={() => setMobilePane(pane)}
            data-testid={`mobile-pane-${pane}`}
            className={`flex-1 min-h-[40px] rounded-md text-[12px] font-semibold transition-colors ${
              mobilePane === pane ? 'bg-[#0052CC] text-white' : 'text-[#475569]'
            }`}
          >
            {pane === 'chat' ? 'Chat' : 'Preview'}
          </button>
        ))}
      </div>
      {/* ---- Left pane: chat (48%) ---- */}
      <div className={`w-full md:w-[48%] ${mobilePane === 'chat' ? 'min-h-[50vh]' : ''} md:min-h-0 min-w-0 ${mobilePane === 'chat' ? 'flex' : 'hidden md:flex'} flex-col rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] overflow-hidden shrink-0 md:shrink`}>
        {/* header */}
        <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 bg-white border-b border-[#E2E8F0] shrink-0">
          <span className="w-6 h-6 rounded-lg bg-[#0052CC] text-white flex items-center justify-center shrink-0">
            <Sparkles size={13} />
          </span>
          <div className="min-w-[140px] flex-1">
            <div className="text-[13px] font-semibold text-[#0F172A]">AI Editor</div>
            <div className="text-[10px] text-[#64748B]">Edits stay in an unsaved draft until you choose to save them</div>
          </div>
          <button
            onClick={() => setSubagentsOpen(true)}
            data-testid="open-manage-subagents"
            className="flex items-center gap-1 px-2 py-2.5 md:py-1 rounded-lg border border-[#E2E8F0] text-[10.5px] font-medium text-[#475569] hover:border-[#0052CC] hover:text-[#0052CC] transition-colors"
          >
            <Sparkles size={11} /> Subagents
          </button>
          <button
            onClick={() => setManageOpen(true)}
            data-testid="open-manage-skills"
            className="flex items-center gap-1 px-2 py-2.5 md:py-1 rounded-lg border border-[#E2E8F0] text-[10.5px] font-medium text-[#475569] hover:border-[#0052CC] hover:text-[#0052CC] transition-colors"
          >
            <SlidersHorizontal size={11} /> Skills
          </button>
          <button
            onClick={() => setCapabilitiesOpen(true)}
            data-testid="open-capability-browser"
            title="Browse every declarative Trust-Shield-validated AI capability"
            className="flex items-center gap-1 px-2 py-2.5 md:py-1 rounded-lg border border-[#E2E8F0] text-[10.5px] font-medium text-[#475569] hover:border-[#0052CC] hover:text-[#0052CC] transition-colors"
          >
            <ShieldCheck size={11} /> Capabilities
          </button>
          <a
            href={docsBase}
            target="_blank"
            rel="noopener"
            data-testid="open-docs-portal"
            title="Docs & Guides — interactive workflow documentation"
            className="flex items-center gap-1 px-2 py-2.5 md:py-1 rounded-lg border border-[#E2E8F0] text-[10.5px] font-medium text-[#475569] hover:border-[#0052CC] hover:text-[#0052CC] transition-colors"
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
            <span className="text-[11px] font-medium text-[#92400E] flex-1 min-w-[150px]">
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
              <p className="text-center text-xs text-[#64748B] mb-3">Ask AI Editor to restyle, tighten, or polish your resume — or type <span className="font-medium text-[#0052CC]">@</span> to invoke a skill.</p>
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

                  {msg.chips && msg.chips.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1" data-testid="patch-diff-chips">
                      {msg.chips.map((chip, i) => (
                        <span
                          key={i}
                          data-testid={`diff-chip-${chip.tone}`}
                          className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full border ${
                            chip.tone === 'green' ? 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]'
                            : chip.tone === 'blue' ? 'bg-[#EFF6FF] text-[#0052CC] border-[#BFDBFE]'
                            : chip.tone === 'amber' ? 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'
                            : 'bg-[#F5F3FF] text-[#6D28D9] border-[#DDD6FE]'
                          }`}
                        >
                          {chip.label}
                        </span>
                      ))}
                    </div>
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
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5" data-testid="ai-suggestions-strip">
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
          {/* provider warning — deterministic/offline capabilities remain available */}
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
                      Deterministic/offline capabilities still run. Connect a local model server or cloud API key for generative edits.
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
              placeholder="Describe what you'd like to edit or type @ to invoke a skill…"
              disabled={thinking}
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
                disabled={thinking || !input.trim()}
                title="Send"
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
      <div className={`flex-1 min-w-0 relative ${mobilePane === 'preview' ? '' : 'hidden md:block'}`} ref={rightPaneRef}>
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

