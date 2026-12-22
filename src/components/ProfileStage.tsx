import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { GlobeLocationPicker } from './GlobeLocationPicker';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Upload, Sparkles, RefreshCcw, RotateCcw, Plus, X, Trash2, Check, Cpu, Copy, Pencil,
  GripVertical, Eye, EyeOff, ChevronDown,
} from 'lucide-react';
import type { AccountItem, ExperienceItem, ExtraResumeSection, NamedProfile, ResumeAnalysis, ResumeDesignConfig, ResumeProfile, ResumeSectionKey } from '../types';
import { DEMO_PROFILE, EMPTY_PROFILE, SKILL_SUGGESTIONS } from '../data/defaults';
import { parseUploadedResumeText } from '../lib/resumeParser';
import { analyzeResume } from '../wasm/engine';
import { DEFAULT_RESUME_DESIGN, clampDesignConfig, enhanceBulletWithAi, createHistoryStack } from '../lib/resumeDesign';
import { PhotoUploader } from './PhotoUploader';
import { LiveA4ResumePreview } from './LiveA4ResumePreview';
import { CustomizeStudio } from './CustomizeStudio';
import { AddSectionModal } from './AddSectionModal';
import { KnowledgeGraphPanel } from './KnowledgeGraphPanel';
import { buildProfileKnowledgeGraph } from '../lib/knowledgeGraph';

export interface ProfileTabOps {
  onSwitchTab: (id: string) => void;
  onRenameTab: (id: string, name: string) => void;
  onDuplicateTab: (id: string) => void;
  onDeleteTab: (id: string) => void;
  onAddTab: (choice: string) => void;
  onAddCustomTab?: (tabName: string, profile: ResumeProfile) => void;
}

const ADD_MENU = [
  { id: 'blank', label: 'Blank Profile' },
  { id: 'clone', label: 'Clone Current Tab' },
  { id: 'preset:np-fullstack', label: 'Preset · Full-Stack & Cloud AI' },
  { id: 'preset:np-frontend', label: 'Preset · Frontend Motion Architect' },
  { id: 'preset:np-backend', label: 'Preset · Staff Backend & Systems' },
];

const softShadow = '0 1px 2px rgba(16,24,40,0.04), 0 8px 24px -4px rgba(16,24,40,0.05)';

function StackedProfileTabs({
  profiles,
  activeProfileId,
  ops,
}: {
  profiles: NamedProfile[];
  activeProfileId: string;
  ops: ProfileTabOps;
}) {
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);

  const commitRename = (id: string) => {
    if (draftName.trim()) ops.onRenameTab(id, draftName.trim());
    setRenamingId(null);
  };

  return (
    <div className="relative z-30 flex items-center justify-between gap-2">
      <div className="flex items-center gap-1.5 overflow-x-auto flex-1 min-w-0 py-1">
        {profiles.map((np) => {
          const active = np.id === activeProfileId;
          const score = analyzeResume(np.profile).overallScore;
          const scoreColor = score >= 70 ? 'text-[#10B981]' : score >= 45 ? 'text-[#D97706]' : active ? 'text-white/75' : 'text-[#475569]';
          return (
            <div
              key={np.id}
              className={`group relative flex items-center gap-1.5 pl-3 pr-1.5 py-1.5 rounded-full cursor-pointer transition-colors shrink-0 ${
                active ? 'text-white' : 'bg-[#F1F3F5] text-[#475569] hover:text-[#0F172A]'
              }`}
              onClick={() => ops.onSwitchTab(np.id)}
            >
              {active && (
                <motion.span
                  layoutId="profileStackActivePill"
                  className="absolute inset-0 rounded-full bg-[#0F172A]"
                  transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                />
              )}
              <span className="relative z-10 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full shrink-0" style={{ background: np.color }} />
                {renamingId === np.id ? (
                  <input
                    autoFocus
                    className="w-24 bg-white text-[#0F172A] rounded-full px-2 py-0.5 text-xs outline-none shadow-[0_0_0_2px_#0052CC]"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    onBlur={() => commitRename(np.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitRename(np.id);
                      if (e.key === 'Escape') setRenamingId(null);
                    }}
                    onClick={(e) => e.stopPropagation()}
                  />
                ) : (
                  <span
                    className={`text-xs font-medium whitespace-nowrap ${active ? 'text-white' : ''}`}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      setRenamingId(np.id);
                      setDraftName(np.tabName);
                    }}
                    title="Double-click to rename"
                  >
                    {np.tabName}
                  </span>
                )}
                <span className={`font-mono text-[11px] tabular-nums ${scoreColor}`}>{score}</span>
                {np.profile.approved && <Check size={10} className={active ? 'text-emerald-300' : 'text-[#10B981]'} />}
                <span className={`items-center gap-0.5 ${active ? 'flex' : 'hidden group-hover:flex'}`}>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setRenamingId(np.id);
                      setDraftName(np.tabName);
                    }}
                    className={`p-0.5 ${active ? 'text-white/65 hover:text-white' : 'text-[#475569] hover:text-[#0052CC]'}`}
                    title="Rename"
                  >
                    <Pencil size={9} />
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      ops.onDuplicateTab(np.id);
                    }}
                    className={`p-0.5 ${active ? 'text-white/65 hover:text-white' : 'text-[#475569] hover:text-[#0052CC]'}`}
                    title="Duplicate"
                  >
                    <Copy size={9} />
                  </button>
                  {profiles.length > 1 && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        ops.onDeleteTab(np.id);
                      }}
                      className={`p-0.5 ${active ? 'text-white/65 hover:text-white' : 'text-[#475569] hover:text-[#BE123C]'}`}
                      title="Delete"
                    >
                      <X size={9} />
                    </button>
                  )}
                </span>
              </span>
            </div>
          );
        })}
      </div>
      <div className="relative shrink-0">
        <button
          onClick={() => setMenuOpen((v) => !v)}
          className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#EBF4FF] text-[#0052CC] text-xs font-semibold hover:bg-[#D8EBFF] transition-colors"
          title="Add profile — blank, preset, or clone"
        >
          <Plus size={13} /> Add Profile
        </button>
        {menuOpen && (
          <>
            <button aria-label="Close profile menu" className="fixed inset-0 z-40 cursor-default" onClick={() => setMenuOpen(false)} />
            <div className="absolute right-0 top-full mt-2 z-50 w-64 rounded-lg bg-white overflow-hidden" style={{ boxShadow: softShadow }}>
              {ADD_MENU.map((item) => (
                <button
                  key={item.id}
                  onClick={() => {
                    setMenuOpen(false);
                    ops.onAddTab(item.id);
                  }}
                  className="w-full text-left px-3 py-2 text-xs text-[#0F172A] hover:bg-[#EBF4FF] hover:text-[#0052CC] transition-colors"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

const inputCls =
  'w-full bg-[#F1F3F5] border-0 shadow-none rounded-md px-3 py-2 text-sm text-[#0F172A] outline-none transition-all duration-150 ease-out focus:bg-white focus:shadow-[0_0_0_2px_#0052CC] placeholder:text-[#9AA3AF]';
const labelCls = 'block text-[12px] font-medium text-[#475569] mb-1';

function ChipEditor({
  chips,
  onChange,
  placeholder,
  suggestions,
}: {
  chips: string[];
  onChange: (chips: string[]) => void;
  placeholder: string;
  suggestions?: string[];
}) {
  const [draft, setDraft] = useState('');
  const add = (val: string) => {
    const v = val.trim().toLowerCase();
    if (v && !chips.includes(v)) onChange([...chips, v]);
    setDraft('');
  };
  return (
    <div>
      <div className="flex flex-wrap gap-1.5 mb-2">
        {chips.map((c) => (
          <span key={c} className="flex items-center gap-1 px-2 py-1 rounded-full bg-[#EBF4FF] text-[#0052CC] text-xs">
            {c}
            <button onClick={() => onChange(chips.filter((x) => x !== c))} className="hover:text-[#BE123C]">
              <X size={11} />
            </button>
          </span>
        ))}
      </div>
      <div className="flex gap-2">
        <input
          className={inputCls}
          value={draft}
          placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add(draft);
            }
          }}
        />
        <button onClick={() => add(draft)} className="px-3 rounded-md bg-[#F1F3F5] text-[#0F172A] hover:bg-[#E2E8F0]">
          <Plus size={14} />
        </button>
      </div>
      {suggestions && (
        <div className="flex flex-wrap gap-1 mt-2">
          {suggestions.filter((s) => !chips.includes(s)).slice(0, 10).map((s) => (
            <button
              key={s}
              onClick={() => add(s)}
              className="px-1.5 py-0.5 rounded-full bg-[#F1F3F5] text-[11px] text-[#475569] hover:text-[#0052CC] hover:bg-[#EBF4FF] transition-colors"
            >
              + {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ScoreBar({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div>
      <div className="flex justify-between mb-1">
        <span className="font-mono text-[11px] tracking-widest text-[#475569]">{label}</span>
        <span className="font-mono text-[11px] tabular-nums" style={{ color }}>{Math.round(value)}</span>
      </div>
      <div className="h-1.5 rounded-full bg-[#F1F3F5] overflow-hidden">
        <div className="h-full rounded-full transition-all duration-700" style={{ width: `${value}%`, background: color }} />
      </div>
    </div>
  );
}

function AccordionCard({
  title,
  summary,
  open,
  onToggle,
  children,
  visible,
  onToggleVisible,
}: {
  title: string;
  summary: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
  visible?: boolean;
  onToggleVisible?: () => void;
}) {
  return (
    <section className="bg-white rounded-lg overflow-hidden" style={{ boxShadow: softShadow }}>
      <div className="flex items-center gap-1.5 px-3 py-2.5">
        <span className="text-[#B8B0C2] cursor-grab" title="Drag reorder handle" aria-hidden>
          <GripVertical size={14} />
        </span>
        {onToggleVisible && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onToggleVisible();
            }}
            className={`p-1 rounded-full transition-colors ${visible === false ? 'text-[#D97706] bg-[#FFFBEB]' : 'text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F3F5]'}`}
            title={visible === false ? 'Show on resume' : 'Hide from resume'}
          >
            {visible === false ? <EyeOff size={13} /> : <Eye size={13} />}
          </button>
        )}
        <button onClick={onToggle} className="flex-1 min-w-0 flex items-center gap-2 text-left">
          <span className="text-sm font-semibold text-[#0F172A] whitespace-nowrap">{title}</span>
          {!open && <span className="text-xs text-[#475569] truncate">{summary}</span>}
          <span className="flex-1" />
          <ChevronDown size={15} className={`text-[#475569] transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="overflow-hidden"
          >
            <div className="px-4 pb-4 pt-1 border-t border-[#F1F3F5]">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

const AI_MODES = [
  { mode: 'quantify' as const, label: 'Quantify' },
  { mode: 'verbs' as const, label: 'Action Verbs' },
  { mode: 'keywords' as const, label: 'Keywords' },
  { mode: 'concise' as const, label: 'Concise' },
];

const WEAK_BULLET_RE = /^(worked on|helped|responsible for|did|made|assisted)/i;

export function ProfileStage({
  profile,
  analysis,
  accounts,
  onChangeProfile,
  onApprove,
  scanning,
  hasMarketResults,
  onViewMarket,
  notify,
  profiles,
  activeProfileId,
  tabOps,
}: {
  profile: ResumeProfile;
  analysis: ResumeAnalysis;
  accounts: AccountItem[];
  onChangeProfile: (p: ResumeProfile) => void;
  onApprove: () => void;
  scanning?: boolean;
  hasMarketResults?: boolean;
  onViewMarket?: () => void;
  notify: (msg: string) => void;
  profiles: NamedProfile[];
  activeProfileId: string;
  tabOps: ProfileTabOps;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [studioTab, setStudioTab] = useState<'content' | 'design' | 'atsGraph'>('content');
  const [actionsOpen, setActionsOpen] = useState(false);
  const [addSectionOpen, setAddSectionOpen] = useState(false);
  const [openSection, setOpenSection] = useState('personal');

  /* ---- undo/redo history ---- */
  const [history, setHistory] = useState(() => createHistoryStack(profile));
  const activeRef = useRef(activeProfileId);
  useEffect(() => {
    if (activeRef.current !== activeProfileId) {
      activeRef.current = activeProfileId;
      setHistory(createHistoryStack(profile));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProfileId]);

  const set = (patch: Partial<ResumeProfile>) => {
    const next = { ...profile, ...patch, approved: false };
    setHistory((h) => h.push(next));
    onChangeProfile(next);
  };

  const undo = () => {
    setHistory((h) => {
      if (!h.canUndo) return h;
      const nh = h.undo();
      onChangeProfile(nh.present);
      return nh;
    });
  };
  const redo = () => {
    setHistory((h) => {
      if (!h.canRedo) return h;
      const nh = h.redo();
      onChangeProfile(nh.present);
      return nh;
    });
  };

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const tag = (e.target as HTMLElement)?.tagName;
      const editing = tag === 'INPUT' || tag === 'TEXTAREA';
      if (e.key.toLowerCase() === 'z' && !e.shiftKey && !editing) {
        e.preventDefault();
        undo();
      }
      if ((e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey)) && !editing) {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const design = clampDesignConfig(profile.design ?? DEFAULT_RESUME_DESIGN);
  const profileGraph = useMemo(() => buildProfileKnowledgeGraph(profile, activeProfileId, 'Active Profile'), [profile, activeProfileId]);
  const setDesign = (d: ResumeDesignConfig) => set({ design: d });

  const importFile = async (file: File) => {
    const text = await file.text();
    const parsed = parseUploadedResumeText(text, profile);
    setHistory((h) => h.push(parsed));
    onChangeProfile(parsed);
    notify(`Imported resume from ${file.name}`);
  };

  const pullFromAccounts = () => {
    const connected = accounts.filter((a) => a.status === 'connected' || a.email);
    if (connected.length === 0) {
      notify('No accounts with emails found — add email metadata in account tabs first');
      return;
    }
    const patch: Partial<ResumeProfile> = {};
    const emailAcct = connected.find((a) => a.email);
    if (emailAcct) patch.email = emailAcct.email;
    const li = accounts.find((a) => a.provider === 'linkedin');
    if (li) patch.linkedInUrl = li.url.includes('linkedin.com') ? li.url.replace(/\/jobs\/?$/, '/') : 'https://www.linkedin.com/';
    set(patch);
    notify(`Pulled contact info from ${connected.length} account(s)`);
  };

  const missing: string[] = [];
  if (!profile.fullName.trim()) missing.push('Full name');
  if (!profile.headline.trim()) missing.push('Professional headline');
  if (profile.skills.length < 3) missing.push(`At least 3 skills (${profile.skills.length}/3)`);
  if (!profile.summary.trim() && profile.experience.length === 0) missing.push('Summary or experience entries');

  const updateExp = (id: string, patch: Partial<ExperienceItem>) => {
    set({ experience: profile.experience.map((e) => (e.id === id ? { ...e, ...patch } : e)) });
  };

  const addSection = (section: ExtraResumeSection) => {
    set({ extraSections: [...(profile.extraSections ?? []), section] });
    setOpenSection(`extra-${section.id}`);
    notify(`${section.title} section added — edit it below`);
  };

  const updateSection = (secId: string, patch: Partial<ExtraResumeSection>) => {
    set({ extraSections: (profile.extraSections ?? []).map((s) => (s.id === secId ? { ...s, ...patch } : s)) });
  };

  const quickBoost = () => {
    let boosted = 0;
    const experience = profile.experience.map((exp) => ({
      ...exp,
      highlights: exp.highlights.map((h) => {
        if (WEAK_BULLET_RE.test(h.trim())) {
          boosted += 1;
          return enhanceBulletWithAi(h, 'verbs', profile.skills);
        }
        return h;
      }),
    }));
    if (boosted === 0) {
      notify('No weak bullet openings detected — looking sharp');
      return;
    }
    set({ experience });
    notify(`Quick-boosted ${boosted} weak bullet${boosted > 1 ? 's' : ''} with strong ATS verbs`);
  };

  const scoreColor = analysis.overallScore >= 70 ? '#10B981' : analysis.overallScore >= 45 ? '#D97706' : '#BE123C';
  const hiddenSections = new Set(design.hiddenSections ?? []);
  const toggleDesignSection = (key: ResumeSectionKey) => {
    const next = new Set(hiddenSections);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setDesign(clampDesignConfig({ ...design, hiddenSections: Array.from(next) }));
  };
  const sectionVisible = (key: ResumeSectionKey) => !hiddenSections.has(key);

  const personalDetails = (
    <div className="space-y-4">
      <PhotoUploader
        photoUrl={profile.photoUrl}
        showPhoto={profile.showPhoto !== false}
        fullName={profile.fullName}
        onChange={(patch) => set(patch)}
        notify={notify}
      />
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={labelCls}>FULL NAME</label>
          <input className={inputCls} value={profile.fullName} onChange={(e) => set({ fullName: e.target.value })} placeholder="Jane Doe" />
        </div>
        <div>
          <label className={labelCls}>HEADLINE</label>
          <input className={inputCls} value={profile.headline} onChange={(e) => set({ headline: e.target.value })} placeholder="Senior Software Engineer" />
        </div>
        <div>
          <label className={labelCls}>EMAIL</label>
          <input className={inputCls} value={profile.email} onChange={(e) => set({ email: e.target.value })} placeholder="you@example.com" />
        </div>
        <div>
          <label className={labelCls}>LOCATION</label>
          <input className={inputCls} value={profile.location} onChange={(e) => set({ location: e.target.value })} placeholder="Remote / City" />
        </div>
        <div>
          <label className={labelCls}>YEARS EXPERIENCE</label>
          <input className={inputCls} type="number" min={0} value={profile.yearsExperience || ''} onChange={(e) => set({ yearsExperience: Number(e.target.value) || 0 })} />
        </div>
        <div>
          <label className={labelCls}>MIN SALARY (USD)</label>
          <input className={inputCls} type="number" min={0} step={5000} value={profile.minSalary || ''} onChange={(e) => set({ minSalary: Number(e.target.value) || 0 })} />
        </div>
        <div>
          <label className={labelCls}>WORK MODE</label>
          <div className="flex rounded-md bg-[#F1F3F5] p-0.5 gap-0.5">
            {(['remote', 'hybrid', 'onsite', 'any'] as const).map((m) => (
              <button
                key={m}
                onClick={() => set({ workMode: m })}
                className={`flex-1 py-1.5 rounded-lg text-xs capitalize transition-colors ${
                  profile.workMode === m ? 'bg-white text-[#0F172A] shadow-sm font-medium' : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
      </div>

      <GlobeLocationPicker
        selectedLocations={profile.preferredLocations ?? []}
        workModes={profile.workModes ?? (profile.workMode ? [profile.workMode] : [])}
        onChange={(patch) => set(patch)}
      />

      <div className="flex flex-wrap gap-1.5">
        {!profile.linkedInUrl && (
          <button onClick={() => set({ linkedInUrl: 'https://www.linkedin.com/in/' })} className="px-2.5 py-1 rounded-full bg-[#EBF4FF] text-[11px] font-medium text-[#0052CC] hover:bg-[#D8EBFF] transition-colors">
            + LinkedIn
          </button>
        )}
        {!profile.githubUrl && (
          <button onClick={() => set({ githubUrl: 'https://github.com/' })} className="px-2.5 py-1 rounded-full bg-[#EBF4FF] text-[11px] font-medium text-[#0052CC] hover:bg-[#D8EBFF] transition-colors">
            + GitHub
          </button>
        )}
        {!profile.portfolioUrl && (
          <button onClick={() => set({ portfolioUrl: 'https://' })} className="px-2.5 py-1 rounded-full bg-[#EBF4FF] text-[11px] font-medium text-[#0052CC] hover:bg-[#D8EBFF] transition-colors">
            + Portfolio
          </button>
        )}
        {!profile.phone && (
          <button onClick={() => set({ phone: '+1 ' })} className="px-2.5 py-1 rounded-full bg-[#EBF4FF] text-[11px] font-medium text-[#0052CC] hover:bg-[#D8EBFF] transition-colors">
            + Phone
          </button>
        )}
      </div>
      {(profile.phone || profile.portfolioUrl || profile.githubUrl || profile.linkedInUrl) && (
        <div className="grid grid-cols-2 gap-3">
          {!!profile.linkedInUrl && (
            <div>
              <label className={labelCls}>LINKEDIN URL</label>
              <input className={inputCls} value={profile.linkedInUrl} onChange={(e) => set({ linkedInUrl: e.target.value })} placeholder="https://linkedin.com/in/…" />
            </div>
          )}
          {!!profile.phone && (
            <div>
              <label className={labelCls}>PHONE</label>
              <input className={inputCls} value={profile.phone} onChange={(e) => set({ phone: e.target.value })} />
            </div>
          )}
          {!!profile.portfolioUrl && (
            <div>
              <label className={labelCls}>PORTFOLIO</label>
              <input className={inputCls} value={profile.portfolioUrl} onChange={(e) => set({ portfolioUrl: e.target.value })} />
            </div>
          )}
          {!!profile.githubUrl && (
            <div>
              <label className={labelCls}>GITHUB</label>
              <input className={inputCls} value={profile.githubUrl} onChange={(e) => set({ githubUrl: e.target.value })} />
            </div>
          )}
        </div>
      )}

      <div>
        <label className={labelCls}>TARGET ROLES</label>
        <ChipEditor chips={profile.targetRoles} onChange={(targetRoles) => set({ targetRoles })} placeholder="e.g. Senior Software Engineer" />
      </div>
    </div>
  );

  const summaryEditor = (
    <textarea
      className={`${inputCls} h-32 resize-none`}
      value={profile.summary}
      onChange={(e) => set({ summary: e.target.value })}
      placeholder="Professional summary with quantified impact…"
    />
  );

  const experienceEditor = (
    <div>
      <div className="flex items-center justify-between mb-2">
        <span className="font-mono text-[11px] tracking-widest text-[#475569]">ROLES</span>
        <button
          onClick={() =>
            set({
              experience: [
                ...profile.experience,
                { id: `exp-${Date.now().toString(36)}`, role: '', company: '', duration: '', highlights: [] },
              ],
            })
          }
          className="flex items-center gap-1 text-xs text-[#0052CC] hover:text-[#5B21B6] font-medium"
        >
          <Plus size={12} /> Add role
        </button>
      </div>
      <div className="space-y-3">
        {profile.experience.map((exp) => (
          <div key={exp.id} className="rounded-md bg-[#F1F3F5] p-3 space-y-2">
            <div className="flex gap-2">
              <input className={inputCls + ' bg-white'} value={exp.role} placeholder="Role" onChange={(e) => updateExp(exp.id, { role: e.target.value })} />
              <input className={inputCls + ' bg-white'} value={exp.company} placeholder="Company" onChange={(e) => updateExp(exp.id, { company: e.target.value })} />
              <button
                onClick={() => set({ experience: profile.experience.filter((x) => x.id !== exp.id) })}
                className="px-2 text-[#475569] hover:text-[#BE123C]"
              >
                <Trash2 size={13} />
              </button>
            </div>
            <input className={inputCls + ' bg-white'} value={exp.duration} placeholder="Duration (e.g. 2021 — Present)" onChange={(e) => updateExp(exp.id, { duration: e.target.value })} />
            {exp.highlights.map((h, i) => (
              <div key={i} className="space-y-1">
                <div className="flex gap-2">
                  <input
                    className={inputCls + ' bg-white'}
                    value={h}
                    placeholder="Quantified achievement bullet…"
                    onChange={(e) =>
                      updateExp(exp.id, { highlights: exp.highlights.map((x, xi) => (xi === i ? e.target.value : x)) })
                    }
                  />
                  <button
                    onClick={() => updateExp(exp.id, { highlights: exp.highlights.filter((_, xi) => xi !== i) })}
                    className="px-1 text-[#475569] hover:text-[#BE123C]"
                  >
                    <X size={12} />
                  </button>
                </div>
                {h.trim().length > 8 && (
                  <div className="flex flex-wrap gap-1">
                    {AI_MODES.map(({ mode, label }) => (
                      <button
                        key={mode}
                        onClick={() =>
                          updateExp(exp.id, {
                            highlights: exp.highlights.map((x, xi) => (xi === i ? enhanceBulletWithAi(x, mode, profile.skills) : x)),
                          })
                        }
                        className="flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-[#EBF4FF] text-[11px] text-[#0052CC] hover:bg-[#D8EBFF] transition-colors"
                        title={`AI enhance: ${label}`}
                      >
                        <Sparkles size={8} /> {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
            <button
              onClick={() => updateExp(exp.id, { highlights: [...exp.highlights, ''] })}
              className="text-[11px] text-[#0052CC] hover:text-[#5B21B6] font-medium"
            >
              + add bullet
            </button>
          </div>
        ))}
        {profile.experience.length === 0 && (
          <div className="rounded-md bg-[#F1F3F5] p-4 text-xs text-[#475569] text-center">No roles yet — add your first experience entry.</div>
        )}
      </div>
    </div>
  );

  const skillsEditor = <ChipEditor chips={profile.skills} onChange={(skills) => set({ skills })} placeholder="add a skill + Enter" suggestions={SKILL_SUGGESTIONS} />;
  const educationEditor = (
    <input className={inputCls} value={profile.education} onChange={(e) => set({ education: e.target.value })} placeholder="B.S. Computer Science, University" />
  );

  const renderExtraSectionEditor = (sec: ExtraResumeSection) => (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <input
          className="bg-transparent font-mono text-[11px] tracking-widest text-[#0052CC] outline-none uppercase"
          value={sec.title}
          onChange={(e) => updateSection(sec.id, { title: e.target.value })}
        />
        <button
          onClick={() => set({ extraSections: (profile.extraSections ?? []).filter((s) => s.id !== sec.id) })}
          className="text-[#475569] hover:text-[#BE123C]"
        >
          <Trash2 size={12} />
        </button>
      </div>
      {sec.items.map((item) => (
        <div key={item.id} className="space-y-1.5 rounded-md bg-[#F1F3F5] p-2.5">
          <div className="flex gap-2">
            <input
              className={inputCls + ' bg-white'}
              value={item.heading}
              placeholder="Heading"
              onChange={(e) =>
                updateSection(sec.id, { items: sec.items.map((x) => (x.id === item.id ? { ...x, heading: e.target.value } : x)) })
              }
            />
            <input
              className={inputCls + ' bg-white'}
              value={item.subheading}
              placeholder="Subheading"
              onChange={(e) =>
                updateSection(sec.id, { items: sec.items.map((x) => (x.id === item.id ? { ...x, subheading: e.target.value } : x)) })
              }
            />
            <button
              onClick={() => updateSection(sec.id, { items: sec.items.filter((x) => x.id !== item.id) })}
              className="px-1 text-[#475569] hover:text-[#BE123C]"
            >
              <X size={12} />
            </button>
          </div>
          <input
            className={inputCls + ' bg-white'}
            value={item.date}
            placeholder="Date"
            onChange={(e) =>
              updateSection(sec.id, { items: sec.items.map((x) => (x.id === item.id ? { ...x, date: e.target.value } : x)) })
            }
          />
          <input
            className={inputCls + ' bg-white'}
            value={item.description}
            placeholder="Description (optional)"
            onChange={(e) =>
              updateSection(sec.id, { items: sec.items.map((x) => (x.id === item.id ? { ...x, description: e.target.value } : x)) })
            }
          />
        </div>
      ))}
      <button
        onClick={() =>
          updateSection(sec.id, {
            items: [...sec.items, { id: `it-${Date.now().toString(36)}`, heading: '', subheading: '', date: '', description: '' }],
          })
        }
        className="text-[11px] text-[#0052CC] hover:text-[#5B21B6] font-medium"
      >
        + add item
      </button>
    </div>
  );

  const scanCtaState = scanning ? 'scanning' : hasMarketResults ? 'results' : analysis.readyToScan ? 'ready' : 'disabled';

  return (
    <div className="flex items-start gap-5 max-w-[1720px] mx-auto pb-8">
      {/* Left editor column — 44% */}
      <div className="w-[44%] min-w-[430px] shrink-0 space-y-3">
        <StackedProfileTabs profiles={profiles} activeProfileId={activeProfileId} ops={tabOps} />

        <div className="flex flex-wrap items-center gap-2">
          <span className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium ${analysis.readyToScan ? 'bg-[#ECFDF5] text-[#10B981]' : 'bg-[#FFFBEB] text-[#D97706]'}`}>
            <span className={`w-1.5 h-1.5 rounded-full ${analysis.readyToScan ? 'bg-emerald-500' : 'bg-[#D97706] animate-pulse-soft'}`} />
            {analysis.readyToScan ? 'Ready to scan' : `${missing.length} required item${missing.length === 1 ? '' : 's'} missing`}
          </span>
          <div className="flex-1" />
          <input
            ref={fileRef}
            type="file"
            accept=".txt,.md,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void importFile(f);
              e.target.value = '';
            }}
          />
          <div className="relative">
            <button
              onClick={() => setActionsOpen((v) => !v)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#E2E8F0] text-[11px] font-medium text-[#0F172A] hover:bg-[#F1F3F5] transition-colors"
            >
              Profile Actions <ChevronDown size={12} className={`transition-transform duration-150 ${actionsOpen ? 'rotate-180' : ''}`} />
            </button>
            {actionsOpen && (
              <>
                <button aria-label="Close profile actions" className="fixed inset-0 z-[30] cursor-default" onClick={() => setActionsOpen(false)} />
                <div className="absolute right-0 top-full mt-1 z-[31] w-48 surface-card p-1.5 space-y-0.5">
                  {([
                    { icon: <Upload size={12} />, label: 'Import resume', run: () => fileRef.current?.click() },
                    { icon: <Sparkles size={12} />, label: 'Load demo profile', run: () => { onChangeProfile({ ...DEMO_PROFILE }); notify('Demo profile loaded'); } },
                    { icon: <RefreshCcw size={12} />, label: 'Pull from accounts', run: pullFromAccounts },
                    { icon: <RotateCcw size={12} />, label: 'Reset profile', run: () => { onChangeProfile({ ...EMPTY_PROFILE }); notify('Profile reset'); } },
                  ]).map((item) => (
                    <button
                      key={item.label}
                      onClick={() => { setActionsOpen(false); item.run(); }}
                      className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-[12px] text-[#0F172A] hover:bg-[#EBF4FF] hover:text-[#0052CC] transition-colors"
                    >
                      <span className="text-[#475569]">{item.icon}</span> {item.label}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>

        <div className="text-xs text-[#475569] select-none px-0.5">
          Resume › {studioTab === 'content' ? 'Content' : studioTab === 'design' ? 'Templates & Design' : 'ATS & Graph'}
        </div>

        <div className="flex rounded-full bg-[#F1F3F5] p-1 gap-1 w-fit">
          {([
            { id: 'content' as const, label: 'Content' },
            { id: 'design' as const, label: 'Templates & Design' },
            { id: 'atsGraph' as const, label: 'ATS & Graph' },
          ]).map((tab) => (
            <button
              key={tab.id}
              onClick={() => setStudioTab(tab.id)}
              className={`relative px-4 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                studioTab === tab.id ? 'text-white' : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              {studioTab === tab.id && (
                <motion.span
                  layoutId="resumeStudioSubtab"
                  className="absolute inset-0 rounded-full bg-[#0F172A]"
                  transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                />
              )}
              <span className="relative z-10">{tab.label}</span>
            </button>
          ))}
        </div>

        {studioTab === 'content' && (
          <div className="space-y-2.5">
            <AccordionCard
              title="Personal Details"
              summary={`${profile.fullName || 'No name'}${profile.headline ? ` · ${profile.headline}` : ''}`}
              open={openSection === 'personal'}
              onToggle={() => setOpenSection('personal')}
            >
              {personalDetails}
            </AccordionCard>
            <AccordionCard
              title="Summary"
              summary={profile.summary ? `${profile.summary.slice(0, 90)}${profile.summary.length > 90 ? '…' : ''}` : 'No summary yet'}
              open={openSection === 'summary'}
              onToggle={() => setOpenSection('summary')}
              visible={sectionVisible('summary')}
              onToggleVisible={() => toggleDesignSection('summary')}
            >
              {summaryEditor}
            </AccordionCard>
            <AccordionCard
              title="Experience"
              summary={`${profile.experience.length} role${profile.experience.length === 1 ? '' : 's'}`}
              open={openSection === 'experience'}
              onToggle={() => setOpenSection('experience')}
              visible={sectionVisible('experience')}
              onToggleVisible={() => toggleDesignSection('experience')}
            >
              {experienceEditor}
            </AccordionCard>
            <AccordionCard
              title="Skills"
              summary={`${profile.skills.length} skills${profile.skills.length ? ` · ${profile.skills.slice(0, 4).join(', ')}` : ''}`}
              open={openSection === 'skills'}
              onToggle={() => setOpenSection('skills')}
              visible={sectionVisible('skills')}
              onToggleVisible={() => toggleDesignSection('skills')}
            >
              {skillsEditor}
            </AccordionCard>
            <AccordionCard
              title="Education"
              summary={profile.education || 'No education yet'}
              open={openSection === 'education'}
              onToggle={() => setOpenSection('education')}
              visible={sectionVisible('education')}
              onToggleVisible={() => toggleDesignSection('education')}
            >
              {educationEditor}
            </AccordionCard>

            {(profile.extraSections ?? []).map((sec) => (
              <AccordionCard
                key={sec.id}
                title={sec.title || 'Custom Section'}
                summary={`${sec.items.length} item${sec.items.length === 1 ? '' : 's'}`}
                open={openSection === `extra-${sec.id}`}
                onToggle={() => setOpenSection(`extra-${sec.id}`)}
                visible={sectionVisible(sec.key)}
                onToggleVisible={() => toggleDesignSection(sec.key)}
              >
                {renderExtraSectionEditor(sec)}
              </AccordionCard>
            ))}

            <button
              onClick={() => setAddSectionOpen(true)}
              className="w-full py-2.5 rounded-lg bg-[#EBF4FF] text-xs font-semibold text-[#0052CC] hover:bg-[#D8EBFF] transition-colors flex items-center justify-center gap-1.5"
            >
              <Plus size={13} /> Add Section — Projects, Certifications, Languages, Awards
            </button>
          </div>
        )}

        {studioTab === 'design' && (
          <CustomizeStudio design={design} onChange={setDesign} />
        )}

        {studioTab === 'atsGraph' && (
          <div className="space-y-3">
            <div className="bg-white rounded-lg p-4" style={{ boxShadow: softShadow }}>
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-display text-sm font-semibold text-[#0F172A]">WASM ATS diagnostics</h3>
                <span
                  className={`flex items-center gap-1.5 px-2 py-1 rounded-full font-mono text-[11px] tracking-wide ${
                    analysis.engine === 'wasm' ? 'bg-[#ECFDF5] text-[#10B981]' : 'bg-[#FFFBEB] text-[#D97706]'
                  }`}
                >
                  <Cpu size={11} />
                  {analysis.engine === 'wasm' ? 'WASM ACTIVE' : 'JS FALLBACK'} · {analysis.computeTimeUs} μs
                </span>
              </div>
              <div className="flex items-center gap-5 mb-4">
                <div className="relative w-20 h-20">
                  <svg width={80} height={80} className="-rotate-90">
                    <circle cx={40} cy={40} r={33} stroke="#F1F3F5" strokeWidth={7} fill="none" />
                    <circle
                      cx={40} cy={40} r={33}
                      stroke={scoreColor} strokeWidth={7} fill="none" strokeLinecap="round"
                      strokeDasharray={2 * Math.PI * 33}
                      strokeDashoffset={2 * Math.PI * 33 * (1 - analysis.overallScore / 100)}
                      className="transition-all duration-700"
                    />
                  </svg>
                  <div className="absolute inset-0 flex items-center justify-center">
                    <span className="font-display text-xl font-bold tabular-nums" style={{ color: scoreColor }}>{analysis.overallScore}</span>
                  </div>
                </div>
                <div className="flex-1 space-y-2.5">
                  <ScoreBar label="ATS PARSE" value={analysis.atsScore} color="#0052CC" />
                  <ScoreBar label="IMPACT" value={analysis.impactScore} color="#0052CC" />
                  <ScoreBar label="KEYWORDS" value={analysis.keywordScore} color="#10B981" />
                  <ScoreBar label="STRUCTURE" value={analysis.structureScore} color="#D97706" />
                </div>
              </div>
              {analysis.strengths.length > 0 && (
                <div className="mb-3">
                  <div className="font-mono text-[11px] tracking-widest text-[#10B981] mb-1.5">STRENGTHS</div>
                  {analysis.strengths.map((s, i) => (
                    <div key={i} className="flex items-start gap-1.5 text-xs text-[#0F172A] mb-1">
                      <Check size={12} className="text-[#10B981] mt-0.5 shrink-0" /> {s}
                    </div>
                  ))}
                </div>
              )}
              {analysis.improvements.length > 0 && (
                <div className="mb-3">
                  <div className="font-mono text-[11px] tracking-widest text-[#D97706] mb-1.5">ACTIONABLE IMPROVEMENTS</div>
                  {analysis.improvements.map((s, i) => (
                    <div key={i} className="flex items-start gap-1.5 text-xs text-[#475569] mb-1">
                      <span className="text-[#D97706] mt-0.5 shrink-0">▸</span> {s}
                    </div>
                  ))}
                </div>
              )}
              <button
                onClick={quickBoost}
                className="w-full py-2.5 rounded-full bg-[#0F172A] text-xs font-semibold text-white hover:bg-[#0F172A]/90 transition-colors flex items-center justify-center gap-1.5"
              >
                <Sparkles size={13} /> Quick-Boost Weak Bullets
              </button>
            </div>
            <KnowledgeGraphPanel
              graph={profileGraph}
              onSelectSkill={(skill) => notify(skill + ' — inspect evidence in the graph node card')}
            />
          </div>
        )}
      </div>

      {/* Right sticky A4 desk — 56% */}
      <div className="flex-1 min-w-0 sticky top-0 self-start">
        <LiveA4ResumePreview
          profile={profile}
          design={design}
          onDesignChange={setDesign}
          notify={notify}
          scanCtaState={scanCtaState}
          scanDisabledReason={missing.join(' · ')}
          onScanCta={() => {
            if (scanning) return;
            if (hasMarketResults) onViewMarket?.();
            else if (analysis.readyToScan) onApprove();
          }}
          onUndo={undo}
          onRedo={redo}
          canUndo={history.canUndo}
          canRedo={history.canRedo}
        />
      </div>

      <AddSectionModal
        open={addSectionOpen}
        existingKeys={(profile.extraSections ?? []).map((s) => s.key)}
        onClose={() => setAddSectionOpen(false)}
        onAdd={addSection}
      />
    </div>
  );
}
