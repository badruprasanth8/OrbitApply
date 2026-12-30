// step trace, mode pill and manage-skills drawer — extracted verbatim from
// OrbitAiChatTab.tsx as part of the file-size decomposition (#160). pure
// moves, zero behavior change.

import { useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Check, ChevronDown, ChevronRight, Crown, FileText, Minimize2, Plus, ShieldCheck, SlidersHorizontal, Target, Upload, X, Zap } from 'lucide-react';

export interface StepTrace {
  label: string;
  status: 'done' | 'running' | 'failed';
}

const SKILL_ICONS: Record<string, typeof Zap> = {
  'quantify-impact': Zap,
  'tailor-to-jd': Target,
  'fit-one-page': Minimize2,
  'executive-restyle': Crown,
  'strict-ats-cleanup': ShieldCheck,
};

export function skillIcon(slug: string) {
  return SKILL_ICONS[slug] ?? FileText;
}

export interface SkillDef {
  slug: string;
  name: string;
  description: string;
  enabled: boolean;
  builtin: boolean;
}

/* ================= step trace (collapsible) ================= */

export function StepTraceView({ steps }: { steps: StepTrace[] }) {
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

export function ModePill({ mode, onChange }: { mode: 'edit' | 'ask'; onChange: (m: 'edit' | 'ask') => void }) {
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

export function ManageSkillsDrawer({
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
            className="fixed right-0 top-0 bottom-0 w-[380px] max-w-full z-50 bg-white border-l border-[#E2E8F0] shadow-2xl flex flex-col"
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
