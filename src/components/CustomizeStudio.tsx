import { useState } from 'react';
import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import { Minus, Plus, ArrowUp, ArrowDown, Eye, EyeOff, ChevronDown, Check, FileDown } from 'lucide-react';
import type { ResumeDesignConfig, ResumeSectionKey, ResumeTemplateCategory } from '../types';
import {
  RESUME_TEMPLATES,
  STUDIO_ACCENT_SWATCHES,
  CURATED_ACCENT_SWATCHES,
  clampDesignConfig,
  getAutoContrastInk,
  computeContrastRatio,
  type ResumeTemplateMeta,
} from '../lib/resumeDesign';
import {
  loadCustomPresets,
  addCustomPreset,
  deleteCustomPreset,
  type CustomStylePreset,
} from '../lib/customPresets';
import { ResumeIcon, type ResumeIconName } from './ResumeIcons';

const SECTION_LABELS: Record<ResumeSectionKey, { label: string; icon: ResumeIconName }> = {
  summary: { label: 'Summary', icon: 'summary' },
  experience: { label: 'Experience', icon: 'experience' },
  skills: { label: 'Skills', icon: 'skills' },
  projects: { label: 'Projects', icon: 'projects' },
  education: { label: 'Education', icon: 'education' },
  certificates: { label: 'Certificates', icon: 'certificates' },
  languages: { label: 'Languages', icon: 'languages' },
  awards: { label: 'Awards', icon: 'awards' },
  interests: { label: 'Interests', icon: 'interests' },
  courses: { label: 'Courses', icon: 'certificates' },
  publications: { label: 'Publications', icon: 'publications' },
  references: { label: 'References', icon: 'references' },
  custom: { label: 'Custom', icon: 'custom' },
};

const BODY_FONTS = ['DM Sans', 'Inter', 'Plus Jakarta Sans', 'IBM Plex Sans', 'Space Grotesk', 'Source Serif 4', 'Georgia', 'JetBrains Mono'] as const;
const HEADING_FONTS = ['DM Sans', 'Playfair Display', 'Source Serif 4', 'Plus Jakarta Sans', 'Space Grotesk', 'Georgia', 'JetBrains Mono'] as const;

/* ---------- authentic miniature wireframe driven by the template's real config ---------- */
function TemplateWireframe({ template }: { template: ResumeTemplateMeta }) {
  const cfg = template.config;
  const accent = cfg.accentColor;
  const tint = `${accent}22`;
  const onBanner = cfg.colorMode === 'banner';
  const sidebarBg = onBanner ? accent : cfg.colorMode === 'soft-tint' ? tint : '#FFFFFF';
  const sidebarBorder = cfg.colorMode === 'accent' ? `1px solid ${accent}55` : 'none';
  const line = 'rounded-[1px] bg-[#C9C3B8]';
  const ink = onBanner ? 'rgba(255,255,255,0.75)' : accent;
  const inkSoft = onBanner ? 'rgba(255,255,255,0.4)' : '#C9C3B8';

  // one section group: accent heading bar + body lines of varied widths
  const section = (headingW: string, widths: string[], key: string, headingColor?: string) => (
    <div key={key} className="flex flex-col gap-[2px]">
      <div className="h-[2.5px] rounded-[1px]" style={{ width: headingW, background: headingColor ?? accent }} />
      {widths.map((w, i) => (
        <div key={i} className={`${line} h-[2px]`} style={{ width: w }} />
      ))}
    </div>
  );

  // sidebar block: name + contact lines + skill pill rows, filling full height
  const sidebarBody = (
    <>
      <div className="h-[3.5px] w-3/4 rounded-[1px]" style={{ background: ink }} />
      <div className="h-[2px] w-1/2 rounded-[1px] mb-[3px]" style={{ background: inkSoft }} />
      {['w-2/3', 'w-1/2', 'w-3/5'].map((w, i) => (
        <div key={i} className={`h-[2px] rounded-[1px] ${w}`} style={{ background: inkSoft }} />
      ))}
      <div className="h-[2.5px] w-1/2 rounded-[1px] mt-[4px]" style={{ background: ink }} />
      <div className="flex flex-wrap gap-[2px] mt-[1px]">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="h-[3px] rounded-[2px]" style={{ width: `${10 + (i % 3) * 5}px`, background: onBanner ? 'rgba(255,255,255,0.28)' : tint, border: onBanner ? 'none' : `0.5px solid ${accent}44` }} />
        ))}
      </div>
      <div className="h-[2.5px] w-2/5 rounded-[1px] mt-[4px]" style={{ background: ink }} />
      {['w-full', 'w-4/5', 'w-2/3'].map((w, i) => (
        <div key={`e${i}`} className={`h-[2px] rounded-[1px] ${w}`} style={{ background: inkSoft }} />
      ))}
    </>
  );
  const sidebar = (
    <div className="w-[32%] h-full flex flex-col gap-[2px] p-[3px]" style={{ background: sidebarBg, border: sidebarBorder }}>
      {sidebarBody}
    </div>
  );

  // main column: repeated dense section groups filling full height
  const mainLines = (
    <div className="flex-1 flex flex-col justify-between gap-[5px] p-[3px] pb-[5px]">
      {section('35%', ['90%', '100%', '85%', '95%'], 's1')}
      {section('30%', ['100%', '80%', '92%'], 's2')}
      {section('28%', ['75%', '88%', '70%'], 's3')}
    </div>
  );

  if (cfg.columns === 'one') {
    return (
      <div className="flex flex-col w-full h-full p-[4px] gap-[5px] justify-between pb-[6px] bg-white rounded-[2px]">
        <div className="flex flex-col gap-[2px] mb-[1px]">
          <div className="h-[4px] w-1/2 rounded-[1px]" style={{ background: accent }} />
          <div className={`${line} h-[2px] w-2/3`} />
          <div className={`${line} h-[2px] w-4/5`} />
        </div>
        {section('30%', ['95%', '100%', '88%', '92%'], 's1')}
        {section('26%', ['100%', '82%', '90%'], 's2')}
        {section('32%', ['80%', '70%'], 's3')}
      </div>
    );
  }
  if (cfg.columns === 'two' && cfg.headerPosition === 'left') {
    return (
      <div className={`flex w-full h-full bg-white rounded-[2px] overflow-hidden ${cfg.sidebarSide === 'right' ? 'flex-row-reverse' : ''}`}>
        {sidebar}
        {mainLines}
      </div>
    );
  }
  if (cfg.columns === 'two' && cfg.headerPosition === 'top') {
    return (
      <div className="flex flex-col w-full h-full bg-white rounded-[2px] overflow-hidden">
        <div className="flex flex-col gap-[2px] px-[3px] pt-[3px] pb-[4px]" style={{ background: onBanner ? accent : cfg.colorMode === 'soft-tint' ? tint : '#FFFFFF', borderBottom: cfg.colorMode === 'accent' ? `1.5px solid ${accent}` : 'none' }}>
          <div className="h-[3.5px] w-1/2 rounded-[1px]" style={{ background: onBanner ? 'rgba(255,255,255,0.9)' : accent }} />
          <div className="h-[2px] w-2/3 rounded-[1px]" style={{ background: onBanner ? 'rgba(255,255,255,0.5)' : '#C9C3B8' }} />
        </div>
        <div className={`flex flex-1 ${cfg.sidebarSide === 'right' ? 'flex-row-reverse' : ''}`}>
          <div className="w-[32%] flex flex-col gap-[3px] p-[3px]">
            {section('45%', ['100%', '85%'], 'sc1')}
            {section('40%', ['90%', '75%', '80%'], 'sc2')}
            <div className="flex flex-wrap gap-[2px] mt-[1px]">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="h-[3px] rounded-[2px]" style={{ width: `${9 + (i % 3) * 4}px`, background: tint, border: `0.5px solid ${accent}44` }} />
              ))}
            </div>
          </div>
          {mainLines}
        </div>
      </div>
    );
  }
  // mix: full-bleed band + two-col body
  return (
    <div className="flex flex-col w-full h-full bg-white rounded-[2px] overflow-hidden">
      <div className="p-[3px] pb-[4px] flex flex-col gap-[2px]" style={{ background: onBanner ? accent : cfg.colorMode === 'soft-tint' ? tint : '#FFFFFF', borderBottom: cfg.colorMode === 'accent' ? `1.5px solid ${accent}` : 'none' }}>
        <div className="h-[3.5px] w-1/2 rounded-[1px]" style={{ background: onBanner ? 'rgba(255,255,255,0.9)' : accent }} />
        <div className="h-[2px] w-2/3 rounded-[1px]" style={{ background: onBanner ? 'rgba(255,255,255,0.5)' : '#C9C3B8' }} />
      </div>
      <div className={`flex flex-1 ${cfg.sidebarSide === 'right' ? 'flex-row-reverse' : ''}`}>
        <div className="w-[32%] flex flex-col gap-[3px] p-[3px]">
          {section('45%', ['100%', '85%'], 'sc1')}
          {section('40%', ['90%', '75%'], 'sc2')}
          <div className="flex flex-wrap gap-[2px] mt-[1px]">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-[3px] rounded-[2px]" style={{ width: `${9 + (i % 3) * 4}px`, background: tint, border: `0.5px solid ${accent}44` }} />
            ))}
          </div>
        </div>
        {mainLines}
      </div>
    </div>
  );
}

/* ---------- violet discrete segmented stepper ---------- */
function DiscreteStepper({
  label,
  value,
  display,
  min,
  max,
  step,
  onChange,
  onInteraction,
}: {
  label: string;
  value: number;
  display: string;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  onInteraction?: () => void;
}) {
  const tickCount = Math.round((max - min) / step) + 1;
  const activeTicks = Math.round((value - min) / step) + 1;
  const setVal = (v: number) => {
    onChange(Number(Math.min(max, Math.max(min, v)).toFixed(2)));
    onInteraction?.();
  };
  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <span className="text-[12px] font-medium text-[#475569]">{label}</span>
        <span className="font-mono text-[11px] text-[#0052CC] tabular-nums">{display}</span>
      </div>
      <div className="flex items-center gap-1.5">
        <button
          onClick={() => setVal(value - step)}
          className="w-5 h-5 rounded bg-[#F1F3F5] flex items-center justify-center text-[#0F172A] hover:bg-[#E2E8F0] transition-colors shrink-0"
        >
          <Minus size={10} />
        </button>
        <div className="flex-1 flex gap-[2px] h-5 items-center">
          {Array.from({ length: tickCount }).map((_, i) => (
            <button
              key={i}
              onClick={() => setVal(min + i * step)}
              className={`flex-1 rounded-sm transition-all ${i < activeTicks ? 'bg-[#0052CC] h-3' : 'bg-[#E2E8F0] h-1.5 hover:bg-[#D1D5DB]'}`}
              title={`${min + i * step}`}
            />
          ))}
        </div>
        <button
          onClick={() => setVal(value + step)}
          className="w-5 h-5 rounded bg-[#F1F3F5] flex items-center justify-center text-[#0F172A] hover:bg-[#E2E8F0] transition-colors shrink-0"
        >
          <Plus size={10} />
        </button>
      </div>
    </div>
  );
}

function Card({
  title,
  children,
  id,
  open,
  onToggle,
}: {
  title: string;
  children: ReactNode;
  id?: string;
  open?: boolean;
  onToggle?: () => void;
}) {
  const collapsible = open !== undefined;
  return (
    <div id={id} className="bg-white rounded-lg p-4 scroll-mt-24" style={{ boxShadow: '0 1px 2px rgba(16,24,40,0.04), 0 8px 24px -4px rgba(16,24,40,0.05)' }}>
      <button
        type="button"
        onClick={onToggle}
        className={`w-full flex items-center justify-between gap-2 font-mono text-[11px] tracking-widest text-[#475569] ${!collapsible || open ? 'mb-3' : ''} ${collapsible ? 'hover:text-[#0F172A]' : 'cursor-default'}`}
      >
        <span>{title}</span>
        {collapsible && <ChevronDown size={13} className={`transition-transform ${open ? 'rotate-180' : ''}`} />}
      </button>
      {(!collapsible || open) && children}
    </div>
  );
}

function SegRow<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label?: string;
  value: T;
  options: Array<{ id: T; label: string }>;
  onChange: (v: T) => void;
}) {
  return (
    <div>
      {label && <span className="font-mono text-[11px] tracking-widest text-[#475569] block mb-1.5">{label}</span>}
      <div className="flex rounded-md bg-[#F1F3F5] p-0.5 gap-0.5 flex-wrap">
        {options.map((opt) => (
          <button
            key={opt.id}
            onClick={() => onChange(opt.id)}
            className={`flex-1 min-w-fit px-2 py-1.5 rounded-md text-[11px] whitespace-nowrap transition-all ${
              value === opt.id ? 'bg-white text-[#0F172A] shadow-sm font-medium' : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function CustomizeStudio({
  design,
  onChange,
}: {
  design: ResumeDesignConfig;
  onChange: (d: ResumeDesignConfig) => void;
}) {
  const d = clampDesignConfig(design);
  const set = (patch: Partial<ResumeDesignConfig>) => onChange(clampDesignConfig({ ...d, ...patch }));
  const [category, setCategory] = useState<'All' | ResumeTemplateCategory>('All');
  const [designPane, setDesignPane] = useState<'templates' | 'customize'>('templates');
  const [openCustomizeGroup, setOpenCustomizeGroup] = useState<'layout' | 'typography' | 'colors' | 'elements' | 'sections' | 'footer'>('layout');
  const [presets, setPresets] = useState<CustomStylePreset[]>(() => loadCustomPresets());
  const [namingPreset, setNamingPreset] = useState(false);
  const [presetName, setPresetName] = useState('');

  const savePreset = () => {
    const next = addCustomPreset(d, presetName || undefined);
    setPresets(next);
    setNamingPreset(false);
    setPresetName('');
  };

  const sectionOrder = d.sectionOrder.length > 0 ? d.sectionOrder : (['summary', 'experience', 'skills', 'education'] as ResumeSectionKey[]);
  const hidden = new Set(d.hiddenSections ?? []);
  const moveSection = (key: ResumeSectionKey, dir: -1 | 1) => {
    const idx = sectionOrder.indexOf(key);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= sectionOrder.length) return;
    const next = [...sectionOrder];
    [next[idx], next[target]] = [next[target], next[idx]];
    set({ sectionOrder: next });
  };
  const toggleHidden = (key: ResumeSectionKey) => {
    const next = new Set(hidden);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    set({ hiddenSections: Array.from(next) });
  };

  const inkOnAccent = getAutoContrastInk(d.accentColor);
  const ratio = computeContrastRatio(d.accentColor, inkOnAccent);
  const visibleTemplates = category === 'All' ? RESUME_TEMPLATES : RESUME_TEMPLATES.filter((t) => t.category === category);

  return (
    <div className="space-y-4 pb-8">
      <div className="sticky top-0 z-20 flex rounded-full bg-[#F1F3F5] p-1 gap-1 w-fit">
        {([
          { id: 'templates' as const, label: `Templates (${RESUME_TEMPLATES.length})` },
          { id: 'customize' as const, label: 'Customize' },
        ]).map((pane) => (
          <button
            key={pane.id}
            onClick={() => setDesignPane(pane.id)}
            className={`relative px-4 py-1.5 rounded-full text-xs font-semibold transition-colors ${
              designPane === pane.id ? 'text-white' : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            {designPane === pane.id && (
              <motion.span
                layoutId="templatesDesignPane"
                className="absolute inset-0 rounded-full bg-[#0F172A]"
                transition={{ type: 'spring', stiffness: 420, damping: 34 }}
              />
            )}
            <span className="relative z-10">{pane.label}</span>
          </button>
        ))}
      </div>

      {/* Template gallery with category filters */}
      {designPane === 'templates' && (
      <Card title="TEMPLATE GALLERY">
        {/* Custom style presets + Save My Style */}
        <div className="flex flex-wrap items-center gap-1.5 mb-3">
          {presets.map((p) => {
            const active = JSON.stringify(clampDesignConfig(p.config)) === JSON.stringify(d);
            return (
              <span key={p.id} className="group relative inline-flex">
                <button
                  onClick={() => onChange(clampDesignConfig({ ...p.config }))}
                  className={`pl-2.5 pr-5 py-1 rounded-full text-[11px] transition-all ${
                    active ? 'bg-[#0052CC] text-white shadow-sm' : 'bg-[#EBF4FF] text-[#0052CC] hover:bg-[#D8EBFF]'
                  }`}
                  title={`Apply saved style · ${new Date(p.createdAt).toLocaleDateString()}`}
                >
                  {p.name}
                </button>
                <button
                  onClick={() => setPresets(deleteCustomPreset(p.id))}
                  className="absolute right-1 top-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full text-[#0052CC]/70 hover:text-white hover:bg-[#0052CC] opacity-0 group-hover:opacity-100 transition-all flex items-center justify-center text-[10px] leading-none"
                  title="Delete preset"
                >
                  ×
                </button>
              </span>
            );
          })}
          {namingPreset ? (
            <span className="inline-flex items-center gap-1">
              <input
                autoFocus
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') savePreset();
                  if (e.key === 'Escape') { setNamingPreset(false); setPresetName(''); }
                }}
                placeholder={`My Style ${presets.length + 1}`}
                className="w-28 px-2 py-1 rounded-full text-[11px] bg-white border border-[#0052CC]/30 text-[#0F172A] outline-none focus:border-[#0052CC]"
              />
              <button onClick={savePreset} className="px-2 py-1 rounded-full bg-[#0052CC] text-white text-[11px]">Save</button>
            </span>
          ) : (
            <button
              onClick={() => setNamingPreset(true)}
              className="px-2.5 py-1 rounded-full bg-[#EBF4FF] text-[#0052CC] text-[11px] font-medium hover:bg-[#D8EBFF] transition-colors"
              title="Save the current template, fonts, colors & spacing as a reusable style"
            >
              + Save My Style
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5 mb-3">
          {(['All', 'Simple', 'Modern', 'Creative', 'Executive', 'Technical', 'International'] as const).map((cat) => {
            const count = cat === 'All' ? RESUME_TEMPLATES.length : RESUME_TEMPLATES.filter((t) => t.category === cat).length;
            const active = category === cat;
            return (
              <button
                key={cat}
                onClick={() => setCategory(cat)}
                className={`px-2.5 py-1 rounded-full text-[11px] transition-all ${
                  active ? 'bg-[#0F172A] text-white shadow-sm' : 'bg-[#F1F3F5] text-[#475569] hover:bg-[#E2E8F0]'
                }`}
              >
                {cat}{cat === 'All' ? ` (${count})` : ''} {cat !== 'All' && <span className="opacity-60 tabular-nums">{count}</span>}
              </button>
            );
          })}
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          {visibleTemplates.map((t) => {
            const active = t.id === d.templateId;
            return (
              <button
                key={t.id}
                onClick={() => onChange(clampDesignConfig({ ...t.config }))}
                className={`relative rounded-md border p-1.5 transition-all text-left ${
                  active
                    ? 'border-[#0052CC] ring-2 ring-[#0052CC] bg-white'
                    : 'border-[#E2E8F0] bg-[#F8FAFC] hover:border-[#0052CC]/40'
                }`}
                title={t.tagline}
              >
                <div className="relative aspect-[1/1.414]">
                  <TemplateWireframe template={t} />
                  {active && (
                    <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-[#0052CC] text-white flex items-center justify-center shadow-sm">
                      <Check size={11} />
                    </span>
                  )}
                  {t.badge && (
                    <span className="absolute top-0.5 right-0.5 px-1 py-px rounded-full bg-[#0052CC] text-white text-[11px] leading-tight scale-[0.85] origin-top-right">
                      {t.badge}
                    </span>
                  )}
                </div>
                <div className={`text-[11px] font-medium mt-1 leading-tight ${active ? 'text-[#0052CC]' : 'text-[#0F172A]'}`}>
                  {t.name}
                </div>
                <div className="text-[11px] text-[#475569] leading-tight">{t.category}</div>
              </button>
            );
          })}
        </div>
      </Card>
      )}

      {designPane === 'customize' && (
      <>
      {/* Sticky customize jump pills */}
      <div className="sticky top-[46px] z-20 flex flex-wrap gap-1 rounded-full bg-[#F1F3F5] p-1 w-fit">
        {([
          { id: 'layout' as const, label: 'Layout' },
          { id: 'typography' as const, label: 'Typography' },
          { id: 'colors' as const, label: 'Colors' },
          { id: 'elements' as const, label: 'Elements' },
          { id: 'sections' as const, label: 'Sections' },
        ]).map((group) => (
          <button
            key={group.id}
            onClick={() => {
              setOpenCustomizeGroup(group.id);
              window.setTimeout(() => document.getElementById(`customize-${group.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30);
            }}
            className={`px-3 py-1.5 rounded-full text-[11px] font-semibold transition-colors ${
              openCustomizeGroup === group.id ? 'bg-[#0F172A] text-white' : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            {group.label}
          </button>
        ))}
      </div>

      {/* Layout */}
      <Card id="customize-layout" title="LAYOUT" open={openCustomizeGroup === 'layout'} onToggle={() => setOpenCustomizeGroup('layout')}>
        <div className="grid grid-cols-2 gap-3 mb-3.5">
          <SegRow
            label="COLUMNS"
            value={d.columns}
            onChange={(v) => set({ columns: v })}
            options={[
              { id: 'one', label: 'One' },
              { id: 'two', label: 'Two' },
              { id: 'mix', label: 'Mix' },
            ]}
          />
          <SegRow
            label="HEADER POSITION"
            value={d.headerPosition}
            onChange={(v) => set({ headerPosition: v })}
            options={[
              { id: 'top', label: 'Top' },
              { id: 'left', label: 'Left' },
              { id: 'right', label: 'Right' },
            ]}
          />
        </div>
        <div className="mb-3.5">
          <SegRow
            label="SIDEBAR SIDE"
            value={d.sidebarSide ?? 'left'}
            onChange={(v) => set({ sidebarSide: v })}
            options={[
              { id: 'left', label: 'Left' },
              { id: 'right', label: 'Right' },
            ]}
          />
        </div>
        <DiscreteStepper
          label="COLUMN SPLIT"
          value={d.leftColumnPct}
          display={`Left ${d.leftColumnPct}% / Right ${100 - d.leftColumnPct}%`}
          min={28} max={48} step={1}
          onChange={(v) => set({ leftColumnPct: v })}
        />
      </Card>

      {/* Typography */}
      <Card id="customize-typography" title="TYPOGRAPHY" open={openCustomizeGroup === 'typography'} onToggle={() => setOpenCustomizeGroup('typography')}>
        <div className="mb-3">
          <span className="font-mono text-[11px] tracking-widest text-[#475569] block mb-1.5">BODY FONT</span>
          <div className="grid grid-cols-4 gap-1.5">
            {BODY_FONTS.map((f) => (
              <button
                key={f}
                onClick={() => set({ fontFamily: f })}
                className={`px-1.5 py-1.5 rounded-lg border text-[11px] leading-tight transition-colors ${
                  d.fontFamily === f ? 'border-[#0052CC] bg-[#0052CC]/[0.06] text-[#0052CC] font-medium' : 'border-[#E2E8F0] text-[#475569] hover:bg-[#F1F3F5]'
                }`}
                style={{ fontFamily: `'${f}', sans-serif` }}
              >
                {f}
              </button>
            ))}
          </div>
        </div>
        <div className="mb-3.5">
          <span className="font-mono text-[11px] tracking-widest text-[#475569] block mb-1.5">HEADING FONT</span>
          <div className="grid grid-cols-4 gap-1.5">
            {HEADING_FONTS.map((f) => (
              <button
                key={f}
                onClick={() => set({ headingFontFamily: f })}
                className={`px-1.5 py-1.5 rounded-lg border text-[11px] leading-tight transition-colors ${
                  (d.headingFontFamily ?? 'DM Sans') === f ? 'border-[#0052CC] bg-[#0052CC]/[0.06] text-[#0052CC] font-medium' : 'border-[#E2E8F0] text-[#475569] hover:bg-[#F1F3F5]'
                }`}
                style={{ fontFamily: `'${f}', serif` }}
              >
                {f}
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-3.5">
          <DiscreteStepper label="BASE FONT SIZE" value={d.baseFontPt} display={`${d.baseFontPt}pt`} min={8.5} max={12} step={0.5} onChange={(v) => set({ baseFontPt: v })} />
          <DiscreteStepper label="NAME SIZE OFFSET" value={d.nameOffsetPt} display={`+${d.nameOffsetPt}pt`} min={8} max={18} step={1} onChange={(v) => set({ nameOffsetPt: v })} />
          <DiscreteStepper label="HEADING SIZE OFFSET" value={d.headingOffsetPt} display={`+${d.headingOffsetPt}pt`} min={1} max={5} step={0.5} onChange={(v) => set({ headingOffsetPt: v })} />
        </div>
      </Card>

      {/* Colors */}
      <Card id="customize-colors" title="COLORS" open={openCustomizeGroup === 'colors'} onToggle={() => setOpenCustomizeGroup('colors')}>
        <div className="flex items-center justify-between mb-1.5">
          <span className="font-mono text-[11px] tracking-widest text-[#475569]">ACCENT COLOR</span>
          <span
            className={`px-1.5 py-0.5 rounded font-mono text-[11px] tabular-nums ${
              ratio >= 4.5 ? 'bg-emerald-600/10 text-[#10B981] border border-[#10B981]/30' : 'bg-[#D97706]/10 text-[#D97706] border border-[#D97706]/30'
            }`}
            title={`Contrast ratio ${ratio.toFixed(2)}:1 with auto ink ${inkOnAccent}`}
          >
            WCAG AA {ratio >= 4.5 ? '✓' : '!'} {ratio.toFixed(1)}:1
          </span>
        </div>
        <span className="font-mono text-[11px] tracking-widest text-[#475569] block mb-1.5">CURATED PALETTES</span>
        <div className="flex items-center gap-1.5 flex-wrap mb-3">
          {CURATED_ACCENT_SWATCHES.map((sw) => (
            <button
              key={sw.id}
              onClick={() => set({ accentColor: sw.hex })}
              className={`w-8 h-8 rounded-lg transition-all flex items-end justify-center pb-0.5 ${
                d.accentColor.toLowerCase() === sw.hex.toLowerCase()
                  ? 'ring-2 ring-[#0052CC] ring-offset-2 ring-offset-white scale-110'
                  : 'ring-1 ring-black/10 hover:scale-105'
              }`}
              style={{ background: sw.hex }}
              title={`${sw.label} · ${sw.hex}`}
            >
              <span className="text-[8px] font-mono text-white/90 leading-none drop-shadow-sm">{sw.label.split(' ')[0]}</span>
            </button>
          ))}
        </div>
        <span className="font-mono text-[11px] tracking-widest text-[#475569] block mb-1.5">STUDIO SWATCHES</span>
        <div className="flex items-center gap-1.5 flex-wrap mb-3.5">
          {STUDIO_ACCENT_SWATCHES.map((hex) => (
            <button
              key={hex}
              onClick={() => set({ accentColor: hex })}
              className={`w-7 h-7 rounded-lg transition-all ${
                d.accentColor.toLowerCase() === hex.toLowerCase()
                  ? 'ring-2 ring-[#0052CC] ring-offset-2 ring-offset-white scale-110'
                  : 'ring-1 ring-black/10 hover:scale-105'
              }`}
              style={{ background: hex }}
              title={hex}
            />
          ))}
          <label className="relative w-7 h-7 rounded-lg ring-1 ring-black/10 overflow-hidden cursor-pointer hover:scale-105 transition-transform" title="Custom color">
            <input
              type="color"
              value={d.accentColor}
              onChange={(e) => set({ accentColor: e.target.value })}
              className="absolute inset-0 opacity-0 cursor-pointer"
            />
            <span className="absolute inset-0 bg-gradient-to-br from-pink-500 via-amber-400 to-cyan-400" />
          </label>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <SegRow
            label="COLOR MODE"
            value={d.colorMode ?? 'accent'}
            onChange={(v) => set({ colorMode: v })}
            options={[
              { id: 'accent', label: 'Accent' },
              { id: 'banner', label: 'Banner' },
              { id: 'soft-tint', label: 'Soft Tint' },
            ]}
          />
          <SegRow
            label="PAPER"
            value={d.paperTint ?? 'pure-white'}
            onChange={(v) => set({ paperTint: v })}
            options={[
              { id: 'pure-white', label: 'Pure White' },
              { id: 'warm-ivory', label: 'Warm Ivory' },
            ]}
          />
        </div>
      </Card>

      {/* Visual details */}
      <Card id="customize-elements" title="VISUAL DETAILS" open={openCustomizeGroup === 'elements'} onToggle={() => setOpenCustomizeGroup('elements')}>
        <div className="space-y-3">
          <SegRow
            label="HEADING STYLE"
            value={d.headingStyle ?? 'underline'}
            onChange={(v) => set({ headingStyle: v })}
            options={[
              { id: 'underline', label: 'Underline' },
              { id: 'left-bar', label: 'Left Bar' },
              { id: 'pill', label: 'Pill' },
              { id: 'boxed', label: 'Boxed' },
              { id: 'thick-rule', label: 'Thick Rule' },
              { id: 'double-rule', label: 'Double Rule' },
              { id: 'dotted', label: 'Dotted' },
              { id: 'minimal', label: 'Minimal' },
              { id: 'none', label: 'None' },
            ]}
          />
          <div className="grid grid-cols-2 gap-3">
            <SegRow
              label="HEADING CASE"
              value={d.headingUppercase ? 'upper' : 'title'}
              onChange={(v) => set({ headingUppercase: v === 'upper' })}
              options={[
                { id: 'upper', label: 'UPPER' },
                { id: 'title', label: 'Title' },
              ]}
            />
            <SegRow
              label="HEADING ICONS"
              value={d.headingIconStyle}
              onChange={(v) => set({ headingIconStyle: v })}
              options={[
                { id: 'none', label: 'None' },
                { id: 'outline', label: 'Outline' },
                { id: 'filled', label: 'Filled' },
              ]}
            />
          </div>
          <SegRow
            label="SKILLS STYLE"
            value={d.skillStyle ?? 'soft-pills'}
            onChange={(v) => set({ skillStyle: v })}
            options={[
              { id: 'soft-pills', label: 'Soft Pills' },
              { id: 'outline-tags', label: 'Outline Tags' },
              { id: 'inline-dots', label: 'Inline Dots' },
              { id: 'compact-list', label: 'Compact List' },
            ]}
          />
          <div className="grid grid-cols-2 gap-3">
            <SegRow
              label="BULLETS"
              value={d.bulletStyle ?? 'disc'}
              onChange={(v) => set({ bulletStyle: v })}
              options={[
                { id: 'disc', label: 'Disc' },
                { id: 'timeline', label: 'Timeline' },
                { id: 'dash', label: 'Dash' },
                { id: 'none', label: 'None' },
              ]}
            />
            <SegRow
              label="DATES"
              value={d.datePosition ?? 'right'}
              onChange={(v) => set({ datePosition: v })}
              options={[
                { id: 'right', label: 'Right' },
                { id: 'below', label: 'Below' },
              ]}
            />
          </div>
          <div>
            <span className="font-mono text-[11px] tracking-widest text-[#475569] block mb-1.5">APPLY ACCENT COLOR TO</span>
            <div className="flex flex-wrap gap-1.5">
              {([
                ['bullets', 'Bullet markers'],
                ['headings', 'Section headings'],
                ['entryTitle', 'Entry titles'],
                ['dates', 'Dates'],
                ['name', 'Your name'],
              ] as const).map(([key, label]) => {
                const on = (d.accentTargets ?? { bullets: true })[key] ?? false;
                return (
                  <button
                    key={key}
                    data-testid={`accent-target-${key}`}
                    onClick={() => set({ accentTargets: { ...(d.accentTargets ?? {}), [key]: !on } })}
                    className={`px-2.5 py-1 rounded-full text-[11px] border transition-colors ${on ? 'bg-[#0052CC] border-[#0052CC] text-white' : 'border-[#E2E8F0] text-[#475569] hover:border-[#0052CC] hover:text-[#0052CC]'}`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <SegRow
              label="PHOTO SIZE"
              value={d.photoSize ?? 'medium'}
              onChange={(v) => set({ photoSize: v })}
              options={[
                { id: 'small', label: 'Small' },
                { id: 'medium', label: 'Medium' },
                { id: 'large', label: 'Large' },
              ]}
            />
            <SegRow
              label="PHOTO FILTER"
              value={d.photoGrayscale ? 'gray' : 'color'}
              onChange={(v) => set({ photoGrayscale: v === 'gray' })}
              options={[
                { id: 'color', label: 'Color' },
                { id: 'gray', label: 'Grayscale' },
              ]}
            />
          </div>
        </div>
      </Card>

      {/* Spacing & sections */}
      <Card id="customize-sections" title="SPACING & SECTIONS" open={openCustomizeGroup === 'sections'} onToggle={() => setOpenCustomizeGroup('sections')}>
        <div className="space-y-3.5 mb-4">
          <DiscreteStepper label="LINE HEIGHT" value={d.lineHeight} display={d.lineHeight.toFixed(2)} min={1.15} max={1.6} step={0.05} onChange={(v) => set({ lineHeight: v })} />
          <DiscreteStepper label="ENTRY & SECTION SPACING" value={d.spacingFactor ?? 1} display={`${Math.round((d.spacingFactor ?? 1) * 100)}%`} min={0.8} max={1.25} step={0.05} onChange={(v) => set({ spacingFactor: v })} />
          <DiscreteStepper label="MARGINS X (L/R)" value={d.marginXMm} display={`${d.marginXMm}mm`} min={10} max={24} step={2} onChange={(v) => set({ marginXMm: v })} />
          <DiscreteStepper label="MARGINS Y (T/B)" value={d.marginYMm} display={`${d.marginYMm}mm`} min={10} max={24} step={2} onChange={(v) => set({ marginYMm: v })} />
          <SegRow
            label="PAGE FORMAT"
            value={d.pageFormat ?? 'A4'}
            onChange={(v) => set({ pageFormat: v })}
            options={[
              { id: 'A4', label: 'A4 (210×297mm)' },
              { id: 'Letter', label: 'US Letter' },
            ]}
          />
        </div>
        <span className="font-mono text-[11px] tracking-widest text-[#475569] block mb-1.5">SECTION ORDER & VISIBILITY</span>
        <div className="space-y-1">
          {sectionOrder.map((key, idx) => {
            const isHidden = hidden.has(key);
            const hasBreak = (d.pageBreakBefore ?? []).includes(key);
            return (
              <div key={key} className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border transition-colors ${isHidden ? 'border-[#E2E8F0] bg-[#F1F3F5] opacity-60' : 'border-[#E2E8F0] bg-white'}`}>
                <ResumeIcon name={SECTION_LABELS[key].icon} variant="outline" size={12} className="text-[#475569]" />
                <span className={`text-[11px] flex-1 ${isHidden ? 'text-[#475569] line-through' : 'text-[#0F172A]'}`}>{SECTION_LABELS[key].label}</span>
                <button
                  data-testid={`pagebreak-${key}`}
                  onClick={() => {
                    const cur = d.pageBreakBefore ?? [];
                    set({ pageBreakBefore: hasBreak ? cur.filter((k) => k !== key) : [...cur, key] });
                  }}
                  className={`p-0.5 transition-colors ${hasBreak ? 'text-[#0052CC]' : 'text-[#CBD5E1] hover:text-[#0052CC]'}`}
                  title={hasBreak ? 'Remove page break before this section' : 'Start this section on a fresh page'}
                >
                  <FileDown size={11} />
                </button>
                <button
                  onClick={() => toggleHidden(key)}
                  className={`p-0.5 transition-colors ${isHidden ? 'text-[#D97706]' : 'text-[#10B981]'} hover:text-[#0052CC]`}
                  title={isHidden ? 'Show section' : 'Hide section'}
                >
                  {isHidden ? <EyeOff size={11} /> : <Eye size={11} />}
                </button>
                <button
                  onClick={() => moveSection(key, -1)}
                  disabled={idx === 0}
                  className="p-0.5 text-[#475569] hover:text-[#0052CC] disabled:opacity-30 disabled:hover:text-[#475569]"
                >
                  <ArrowUp size={11} />
                </button>
                <button
                  onClick={() => moveSection(key, 1)}
                  disabled={idx === sectionOrder.length - 1}
                  className="p-0.5 text-[#475569] hover:text-[#0052CC] disabled:opacity-30 disabled:hover:text-[#475569]"
                >
                  <ArrowDown size={11} />
                </button>
              </div>
            );
          })}
        </div>
      </Card>

      {/* Footer — page numbers, name and custom text in the bottom margin */}
      <Card id="customize-footer" title="FOOTER" open={openCustomizeGroup === 'footer'} onToggle={() => setOpenCustomizeGroup('footer')}>
        <div className="space-y-3">
          <SegRow
            label="FOOTER BAND"
            value={(d.footer?.show ?? false) ? 'on' : 'off'}
            onChange={(v) => set({ footer: { ...(d.footer ?? {}), show: v === 'on' } })}
            options={[
              { id: 'off', label: 'Hidden' },
              { id: 'on', label: 'Visible' },
            ]}
          />
          {(d.footer?.show ?? false) && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <SegRow
                  label="PAGE NUMBERS"
                  value={(d.footer?.pageNumbers ?? true) ? 'on' : 'off'}
                  onChange={(v) => set({ footer: { ...(d.footer ?? {}), pageNumbers: v === 'on' } })}
                  options={[
                    { id: 'on', label: 'Page X of N' },
                    { id: 'off', label: 'Hidden' },
                  ]}
                />
                <SegRow
                  label="YOUR NAME"
                  value={(d.footer?.includeName ?? false) ? 'on' : 'off'}
                  onChange={(v) => set({ footer: { ...(d.footer ?? {}), includeName: v === 'on' } })}
                  options={[
                    { id: 'on', label: 'Shown left' },
                    { id: 'off', label: 'Hidden' },
                  ]}
                />
              </div>
              <div>
                <span className="font-mono text-[11px] tracking-widest text-[#475569] block mb-1.5">CENTER TEXT (OPTIONAL)</span>
                <input
                  data-testid="footer-text-input"
                  className="w-full px-2.5 py-1.5 rounded-md border border-[#E2E8F0] text-[12px] text-[#0F172A] bg-white focus:outline-none focus:border-[#0052CC]"
                  value={d.footer?.text ?? ''}
                  placeholder="e.g. References available on request"
                  onChange={(e) => set({ footer: { ...(d.footer ?? {}), text: e.target.value } })}
                />
              </div>
            </>
          )}
        </div>
      </Card>
      </>
      )}
    </div>
  );
}
