import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Upload, Sparkles, RefreshCcw, RotateCcw, Plus, X, Trash2, Check,
  GripVertical, Eye, EyeOff, ChevronDown,
} from 'lucide-react';
import type { AccountItem, ExperienceItem, ExtraResumeSection, ResumeAnalysis, ResumeDesignConfig, ResumeProfile, ResumeSectionKey } from '../types';
import { DEMO_PROFILE, EMPTY_PROFILE, SKILL_SUGGESTIONS } from '../data/defaults';
import { importResumeFile } from '../lib/resumeImport';
import { DEFAULT_RESUME_DESIGN, clampDesignConfig, enhanceBulletWithAi, createHistoryStack } from '../lib/resumeDesign';
import { PhotoUploader } from './PhotoUploader';
import { LiveA4ResumePreview } from './LiveA4ResumePreview';
import { AddSectionModal } from './AddSectionModal';
import { KnowledgeGraphPanel } from './KnowledgeGraphPanel';
import { buildProfileKnowledgeGraph } from '../lib/knowledgeGraph';
import { RichInput, RichTextarea } from './RichTextToolbar';

export interface ProfileTabOps {
  onSwitchTab: (id: string) => void;
  onRenameTab: (id: string, name: string) => void;
  onDuplicateTab: (id: string) => void;
  onDeleteTab: (id: string) => void;
  onAddTab: (choice: string) => void;
  onAddCustomTab?: (tabName: string, profile: ResumeProfile) => void;
}


const softShadow = '0 1px 2px rgba(16,24,40,0.04), 0 8px 24px -4px rgba(16,24,40,0.05)';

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
  onOpenOrbitAi,
  notify,
  activeProfileId,
}: {
  profile: ResumeProfile;
  analysis: ResumeAnalysis;
  accounts: AccountItem[];
  onChangeProfile: (p: ResumeProfile) => void;
  onApprove: () => void;
  scanning?: boolean;
  hasMarketResults?: boolean;
  onViewMarket?: () => void;
  onOpenOrbitAi?: () => void;
  notify: (msg: string) => void;
  activeProfileId: string;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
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

  const [importing, setImporting] = useState(false);
  const [importSeconds, setImportSeconds] = useState(0);
  const [rolesDraft, setRolesDraft] = useState<string | null>(null);

  const importFile = async (file: File) => {
    // pdfjs extraction for binary PDFs (file.text() on a PDF yields garbage),
    // then hybrid extraction: local model when connected, deterministic always.
    // the hosted shared-model queue can hold this for a minute-plus — without
    // visible progress the import looks dead and users retry or leave.
    setImporting(true);
    setImportSeconds(0);
    const timer = setInterval(() => setImportSeconds((n) => n + 1), 1000);
    try {
      const { parsed, engine, warnings } = await importResumeFile(file, profile);
      setHistory((h) => h.push(parsed));
      onChangeProfile(parsed);
      const warningNote = warnings?.[0] ? ` — ${warnings[0]}` : '';
      notify(`Imported resume from ${file.name}${engine === 'llm' ? ' — AI-assisted extraction' : ''}${warningNote}`);
    } catch (err) {
      notify(err instanceof Error && err.message.length > 8 ? err.message : 'Could not import that resume — try a plain-text export');
    } finally {
      clearInterval(timer);
      setImporting(false);
    }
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
  if ((profile.targetRoles ?? []).length === 0) missing.push('At least 1 target role');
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

const GroupHeader = ({ title, hint }: { title: string; hint?: string }) => (
  <div className="col-span-2 pt-2 first:pt-0">
    <div className="flex items-baseline gap-2 border-b border-[#E2E8F0] pb-1.5">
      <span className="font-display text-[11px] font-bold uppercase tracking-wider text-[#0F172A]">{title}</span>
      {hint && <span className="text-[10px] text-[#94A3B8]">{hint}</span>}
    </div>
  </div>
);

  const personalDetails = (
    <div className="space-y-4">
      <PhotoUploader
        photoUrl={profile.photoUrl}
        showPhoto={profile.showPhoto !== false}
        fullName={profile.fullName}
        onChange={(patch) => set(patch)}
        notify={notify}
      />
      <div className="flex flex-col sm:grid sm:grid-cols-2 gap-3">
        <GroupHeader title="Identity" hint="how recruiters see you" />
        <div>
          <label className={labelCls}>Full name</label>
          <input className={inputCls} value={profile.fullName} onChange={(e) => set({ fullName: e.target.value })} placeholder="Jane Doe" />
        </div>
        <div>
          <label className={labelCls}>Headline</label>
          <input className={inputCls} value={profile.headline} onChange={(e) => set({ headline: e.target.value })} placeholder="Senior Software Engineer" />
        </div>
        <div>
          <label className={labelCls}>Email</label>
          <input className={inputCls} value={profile.email} onChange={(e) => set({ email: e.target.value })} placeholder="you@example.com" />
        </div>
        <div>
          <label className={labelCls}>Location</label>
          <input className={inputCls} value={profile.location} onChange={(e) => set({ location: e.target.value })} placeholder="Remote / City" />
        </div>
        <GroupHeader title="Localization" hint="shapes parsing + salary rendering" />
        <div>
          <label className={labelCls}>Country</label>
          <select className={inputCls} data-testid="country-select" value={profile.country ?? ''} onChange={(e) => set({ country: e.target.value })}>
            <option value="">Choose…</option>
            <option value="IN">India</option>
            <option value="US">United States</option>
            <option value="GB">United Kingdom</option>
            <option value="DE">Germany</option>
            <option value="SG">Singapore</option>
            <option value="AE">UAE</option>
            <option value="AU">Australia</option>
            <option value="CA">Canada</option>
            <option value="OTHER">Other</option>
          </select>
        </div>
        <div>
          <label className={labelCls}>Currency — salary figures render in this</label>
          <select className={inputCls} data-testid="currency-select" value={profile.currency ?? ''} onChange={(e) => set({ currency: e.target.value })}>
            <option value="">Default (USD)</option>
            <option value="INR">INR — ₹ (lakh style: ₹12L)</option>
            <option value="USD">USD — $</option>
            <option value="EUR">EUR — €</option>
            <option value="GBP">GBP — £</option>
          </select>
        </div>
        <div>
          <label className={labelCls}>Language — stored for upcoming localized UI + parsing</label>
          <select className={inputCls} data-testid="language-select" value={profile.language ?? ''} onChange={(e) => set({ language: e.target.value })}>
            <option value="">English (current UI)</option>
            <option value="hi">Hindi — soon</option>
            <option value="ta">Tamil — soon</option>
            <option value="te">Telugu — soon</option>
            <option value="kn">Kannada — soon</option>
          </select>
        </div>
        <GroupHeader title="Compensation & availability" hint="feeds screening answers + job scoring" />
        <div>
          <label className={labelCls}>Minimum salary — annual, in your currency. Jobs below this score lower.</label>
          <input
            className={inputCls}
            data-testid="min-salary-input"
            type="number"
            min={0}
            value={profile.minSalary ?? ''}
            onChange={(e) => set({ minSalary: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value) || 0) })}
            placeholder="e.g. 1200000 for ₹12L"
          />
        </div>
        <div>
          <label className={labelCls}>Notice period — recruiters ask this in screening; the reply drafter grounds in it</label>
          <input
            className={inputCls}
            data-testid="notice-period-input"
            type="text"
            value={profile.noticePeriod ?? ''}
            onChange={(e) => set({ noticePeriod: e.target.value })}
            placeholder="e.g. 30 days / immediate / 2 months"
          />
        </div>
        <div>
          <label className={labelCls}>Work authorization — e.g. citizenship, visa status, sponsorship needs</label>
          <input
            className={inputCls}
            data-testid="work-auth-input"
            type="text"
            value={profile.workAuthorization ?? ''}
            onChange={(e) => set({ workAuthorization: e.target.value })}
            placeholder="e.g. Indian citizen / H1B, needs sponsorship"
          />
        </div>
        <GroupHeader title="Targeting" hint="what the scanner hunts for" />
        <div className="col-span-2">
          <label className={labelCls}>Target roles — comma-separated, scanning is blocked without one</label>
          <input
            className={inputCls}
            data-testid="target-roles-input"
            // a draft while typing: deriving the input's value back from the parsed
            // array eats the trailing comma+space mid-keystroke, making a second
            // role impossible to type.
            value={rolesDraft ?? (profile.targetRoles ?? []).join(', ')}
            onChange={(e) => {
              setRolesDraft(e.target.value);
              set({ targetRoles: e.target.value.split(',').map((r) => r.trim()).filter(Boolean) });
            }}
            onBlur={() => setRolesDraft(null)}
            placeholder="e.g. HR Operations Specialist, Backend Engineer — yours, comma-separated"
          />
        </div>
      </div>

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
        <div className="flex flex-col sm:grid sm:grid-cols-2 gap-3">
          {!!profile.linkedInUrl && (
            <div>
              <label className={labelCls}>LinkedIn URL</label>
              <input className={inputCls} value={profile.linkedInUrl} onChange={(e) => set({ linkedInUrl: e.target.value })} placeholder="https://linkedin.com/in/…" />
            </div>
          )}
          {!!profile.phone && (
            <div>
              <label className={labelCls}>Phone</label>
              <input className={inputCls} value={profile.phone} onChange={(e) => set({ phone: e.target.value })} />
            </div>
          )}
          {!!profile.portfolioUrl && (
            <div>
              <label className={labelCls}>Portfolio</label>
              <input className={inputCls} value={profile.portfolioUrl} onChange={(e) => set({ portfolioUrl: e.target.value })} />
            </div>
          )}
          {!!profile.githubUrl && (
            <div>
              <label className={labelCls}>GitHub</label>
              <input className={inputCls} value={profile.githubUrl} onChange={(e) => set({ githubUrl: e.target.value })} />
            </div>
          )}
        </div>
      )}    </div>
  );

  const summaryEditor = (
    <RichTextarea
      className={`${inputCls} h-32 resize-none`}
      value={profile.summary}
      onChange={(v) => set({ summary: v })}
      placeholder="Professional summary with quantified impact — select text and use the toolbar for bold, italic, underline or links"
      rows={5}
      testId="summary-editor"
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
            <div className="flex gap-2 items-center">
              <input
                type="checkbox"
                checked={!exp.excluded}
                onChange={() => updateExp(exp.id, { excluded: !exp.excluded })}
                className="h-4 w-4 shrink-0 accent-[#0052CC]"
                title={exp.excluded ? 'Include this role in the resume' : 'Exclude this role from the resume (keeps it in your profile)'}
                data-testid={`exp-include-${exp.id}`}
              />
              <input className={inputCls + ' bg-white' + (exp.excluded ? ' opacity-50' : '')} value={exp.role} placeholder="Role" onChange={(e) => updateExp(exp.id, { role: e.target.value })} />
              <input className={inputCls + ' bg-white' + (exp.excluded ? ' opacity-50' : '')} value={exp.company} placeholder="Company" onChange={(e) => updateExp(exp.id, { company: e.target.value })} />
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
                <div className="flex gap-2 items-center">
                  <input
                    type="checkbox"
                    checked={!(exp.excludedHighlights ?? []).includes(i)}
                    onChange={() => {
                      const cur = new Set(exp.excludedHighlights ?? []);
                      if (cur.has(i)) cur.delete(i);
                      else cur.add(i);
                      updateExp(exp.id, { excludedHighlights: Array.from(cur).sort((a, b) => a - b) });
                    }}
                    className="h-3.5 w-3.5 shrink-0 accent-[#0052CC]"
                    title="Include/exclude this bullet from the rendered resume"
                    data-testid={`bullet-include-${exp.id}-${i}`}
                  />
                  <RichInput
                    className={inputCls + ' bg-white' + ((exp.excludedHighlights ?? []).includes(i) ? ' opacity-50' : '')}
                    value={h}
                    placeholder="Quantified achievement bullet…"
                    testId={`bullet-input-${exp.id}-${i}`}
                    onChange={(v) =>
                      updateExp(exp.id, { highlights: exp.highlights.map((x, xi) => (xi === i ? v : x)) })
                    }
                  />
                  <button
                    onClick={() => {
                      // remap exclusion indices: positions after the deleted bullet shift down by one
                      const cur = new Set(exp.excludedHighlights ?? []);
                      const remapped = [];
                      for (const x of cur) {
                        if (x === i) continue; // exclusion on the deleted bullet goes with it
                        remapped.push(x > i ? x - 1 : x);
                      }
                      updateExp(exp.id, {
                        highlights: exp.highlights.filter((_, xi) => xi !== i),
                        excludedHighlights: remapped,
                      });
                    }}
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
          <RichInput
            className={inputCls + ' bg-white'}
            value={item.description}
            placeholder="Description (optional) — **bold**, *italic*, __underline__ supported"
            testId={`extra-desc-${item.id}`}
            onChange={(v) =>
              updateSection(sec.id, { items: sec.items.map((x) => (x.id === item.id ? { ...x, description: v } : x)) })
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
    <div className="flex flex-col md:flex-row md:items-start gap-5 w-full pb-8">
      {/* Left editor column — 44% */}
      <div className="w-full md:w-[44%] md:min-w-[430px] shrink-0 space-y-3">

        <div className="flex flex-wrap items-center gap-2">
          <span className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium ${analysis.readyToScan ? 'bg-[#ECFDF5] text-[#10B981]' : 'bg-[#FFFBEB] text-[#D97706]'}`}>
            <span className={`w-1.5 h-1.5 rounded-full ${analysis.readyToScan ? 'bg-emerald-500' : 'bg-[#D97706] animate-pulse-soft'}`} />
            {analysis.readyToScan ? 'Ready to scan' : `${missing.length} required item${missing.length === 1 ? '' : 's'} missing`}
          </span>
          <div className="flex-1" />
          <input
            ref={fileRef}
            type="file"
            accept=".pdf,.docx,.txt,.md,.json,.png,.jpg,.jpeg,.webp"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void importFile(f);
              e.target.value = '';
            }}
          />
          {importing && (
            <span data-testid="import-progress" className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#EBF4FF] border border-[#BFDBFE] text-[11px] font-medium text-[#0052CC]">
              <RefreshCcw size={11} className="animate-spin" />
              Importing… {importSeconds}s{importSeconds > 15 ? ' — AI structuring can take a minute on the free tier' : ''}
            </span>
          )}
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
                    { icon: <Upload size={12} />, label: importing ? `Importing… ${importSeconds}s (AI structuring can take a minute on the free tier)` : 'Import resume', run: () => fileRef.current?.click() },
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

        {(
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

        {(
          <div className="space-y-3">
            <div className="bg-white rounded-lg p-4" style={{ boxShadow: softShadow }}>
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-display text-sm font-semibold text-[#0F172A]">Resume strength check</h3>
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
                  <ScoreBar label="ATS parse" value={analysis.atsScore} color="#0052CC" />
                  <ScoreBar label="Impact" value={analysis.impactScore} color="#0052CC" />
                  <ScoreBar label="Keywords" value={analysis.keywordScore} color="#10B981" />
                  <ScoreBar label="Structure" value={analysis.structureScore} color="#D97706" />
                </div>
              </div>
              {analysis.strengths.length > 0 && (
                <div className="mb-3">
                  <div className="font-mono text-[11px] tracking-widest text-[#10B981] mb-1.5">Strengths</div>
                  {analysis.strengths.map((s, i) => (
                    <div key={i} className="flex items-start gap-1.5 text-xs text-[#0F172A] mb-1">
                      <Check size={12} className="text-[#10B981] mt-0.5 shrink-0" /> {s}
                    </div>
                  ))}
                </div>
              )}
              {analysis.improvements.length > 0 && (
                <div className="mb-3">
                  <div className="font-mono text-[11px] tracking-widest text-[#D97706] mb-1.5">Actionable improvements</div>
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
      <div className="flex-1 min-w-0 sticky top-0 self-start space-y-1.5">
        {onOpenOrbitAi && (
          <div className="flex justify-end">
            <button
              onClick={onOpenOrbitAi}
              data-testid="open-orbit-ai-link"
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium text-[#0052CC] hover:bg-[#EBF4FF] transition-colors"
            >
              <Sparkles size={11} /> Open in AI Editor →
            </button>
          </div>
        )}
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
