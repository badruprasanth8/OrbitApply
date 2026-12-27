/**
 * Granular Design Control Panel — composable fine-grained design controls
 * surfaced inside CustomizeStudio (Profiles › Resume Templates and
 * AI Editor › Design & UI share that surface). Every control writes the
 * same parametric design keys the sheet engine, print path, PDF and DOCX
 * exporters consume — nothing here is cosmetic-only.
 *
 * Pieces:
 *   HarmonicPaletteGrid  — 36 Sanzo Wada two/three-color palettes
 *   FontPairingPresets   — curated heading+body pairs in one click
 *   ColumnSplitSlider    — continuous 25–45% sidebar width control
 *   TypographySliders    — base size / heading scale / line height sliders
 *   SpacingSliders       — margins + rhythm sliders
 *   SkillDisplayPicker   — pills / grid / dots / bars / comma-list
 *   PageBreakControls    — pin any section to start a fresh page
 */
import { useState } from 'react';
import type { ResumeDesignConfig } from '../types';
import { clampDesignConfig } from '../lib/resumeDesign';
import { HARMONIC_PALETTES, paletteToDesignColors, type HarmonicPalette } from '../data/colorPalettes';

type PanelProps = {
  design: ResumeDesignConfig;
  onChange: (d: ResumeDesignConfig) => void;
};

function useSet(design: ResumeDesignConfig, onChange: (d: ResumeDesignConfig) => void) {
  const d = clampDesignConfig(design);
  return [d, (patch: Partial<ResumeDesignConfig>) => onChange(clampDesignConfig({ ...d, ...patch }))] as const;
}

/* ---------- continuous slider — the stepper's continuous sibling ---------- */
export function Slider({
  label,
  value,
  display,
  min,
  max,
  step,
  onChange,
  testId,
}: {
  label: string;
  value: number;
  display: string;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  testId?: string;
}) {
  return (
    <div className="mb-3" data-testid={testId}>
      <div className="flex items-center justify-between mb-1">
        <span className="font-mono text-[11px] tracking-widest text-[#475569]">{label}</span>
        <span className="text-[11px] font-semibold text-[#0F172A] tabular-nums">{display}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full h-1.5 rounded-full appearance-none cursor-pointer accent-[#0052CC] bg-[#E2E8F0]"
        aria-label={label}
      />
    </div>
  );
}

/* ---------- 1. Sanzo Wada harmonic palette grid ---------- */
export function HarmonicPaletteGrid({ design, onChange }: PanelProps) {
  const [d, set] = useSet(design, onChange);
  const activePrimary = d.paletteColors?.primary?.toLowerCase();

  const apply = (p: HarmonicPalette) => {
    const colors = paletteToDesignColors(p);
    set({
      accentColor: p.primary, // legacy single-accent surfaces stay coherent
      paletteColors: colors,
    });
  };

  return (
    <div className="mb-4" data-testid="harmonic-palette-grid">
      <div className="flex items-center justify-between mb-1.5">
        <span className="font-mono text-[11px] tracking-widest text-[#475569]">HARMONIC PALETTES</span>
        <span className="text-[10px] text-[#94A3B8]">Sanzo Wada · {HARMONIC_PALETTES.length} combinations</span>
      </div>
      <div className="grid grid-cols-4 gap-1.5 max-h-[220px] overflow-y-auto pr-0.5">
        {HARMONIC_PALETTES.map((p) => {
          const active = activePrimary === p.primary.toLowerCase() && d.paletteColors?.accent?.toLowerCase() === p.accent.toLowerCase();
          return (
            <button
              key={p.id}
              title={p.name}
              data-testid={`palette-${p.id}`}
              onClick={() => apply(p)}
              className={`group rounded-lg border p-1.5 text-left transition-all ${
                active
                  ? 'border-[#0052CC] ring-1 ring-[#0052CC]/40 bg-[#0052CC]/[0.04]'
                  : 'border-[#E2E8F0] hover:border-[#94A3B8] bg-white'
              }`}
            >
              <span className="flex h-6 w-full overflow-hidden rounded-md border border-black/[0.06]">
                <span className="h-full" style={{ flex: 2, background: p.primary }} />
                <span className="h-full" style={{ flex: 1.4, background: p.accent }} />
                <span className="h-full" style={{ flex: 1, background: p.tintedBg }} />
              </span>
              <span className={`mt-1 block truncate text-[9.5px] leading-tight ${active ? 'text-[#0052CC] font-semibold' : 'text-[#475569]'}`}>
                {p.name}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- 2. curated font pairings ---------- */
const FONT_PAIRINGS: Array<{ id: string; name: string; heading: ResumeDesignConfig['headingFontFamily']; body: ResumeDesignConfig['fontFamily']; blurb: string }> = [
  { id: 'inter-inter', name: 'Inter + Inter', heading: 'Inter', body: 'Inter', blurb: 'clean geometric sans throughout' },
  { id: 'playfair-source', name: 'Playfair + Source Sans', heading: 'Playfair Display', body: 'Source Sans 3', blurb: 'editorial serif headlines' },
  { id: 'merriweather-lato', name: 'Merriweather + Lato', heading: 'Merriweather', body: 'Lato', blurb: 'warm literary rhythm' },
  { id: 'jetbrains-inter', name: 'JetBrains Mono + Inter', heading: 'JetBrains Mono', body: 'Inter', blurb: 'technical monospace accents' },
  { id: 'baskerville-dmsans', name: 'Libre Baskerville + DM Sans', heading: 'Libre Baskerville', body: 'DM Sans', blurb: 'classic book typography' },
  { id: 'mincho-gothic', name: 'Shippori Mincho + Zen Gothic', heading: 'Shippori Mincho', body: 'Zen Kaku Gothic New', blurb: 'Japanese book typography with crisp body text' },
  { id: 'zen-gothic', name: 'Zen Gothic + Zen Gothic', heading: 'Zen Kaku Gothic New', body: 'Zen Kaku Gothic New', blurb: 'clean contemporary Japanese sans voice' },
];

export function FontPairingPresets({ design, onChange }: PanelProps) {
  const [d, set] = useSet(design, onChange);
  return (
    <div className="mb-3.5" data-testid="font-pairing-presets">
      <span className="font-mono text-[11px] tracking-widest text-[#475569] block mb-1.5">CURATED PAIRINGS</span>
      <div className="grid grid-cols-1 gap-1.5">
        {FONT_PAIRINGS.map((pair) => {
          const active = (d.headingFontFamily ?? 'DM Sans') === pair.heading && d.fontFamily === pair.body;
          return (
            <button
              key={pair.id}
              data-testid={`pairing-${pair.id}`}
              onClick={() => set({ headingFontFamily: pair.heading, fontFamily: pair.body })}
              className={`flex items-baseline justify-between rounded-lg border px-2.5 py-1.5 text-left transition-colors ${
                active
                  ? 'border-[#0052CC] bg-[#0052CC]/[0.06]'
                  : 'border-[#E2E8F0] hover:bg-[#F8FAFC]'
              }`}
            >
              <span className={`text-[11.5px] font-semibold ${active ? 'text-[#0052CC]' : 'text-[#0F172A]'}`} style={{ fontFamily: `'${pair.heading}', serif` }}>
                {pair.name}
              </span>
              <span className="text-[9.5px] text-[#94A3B8] ml-2 truncate">{pair.blurb}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- 3. layout sliders ---------- */
export function ColumnSplitSlider({ design, onChange }: PanelProps) {
  const [d, set] = useSet(design, onChange);
  return (
    <Slider
      label="COLUMN SPLIT WIDTH"
      testId="column-split-slider"
      value={d.leftColumnPct}
      display={`${d.leftColumnPct}% / ${100 - d.leftColumnPct}%`}
      min={25}
      max={45}
      step={1}
      onChange={(v) => set({ leftColumnPct: v })}
    />
  );
}

/* ---------- 4. typography sliders ---------- */
export function TypographySliders({ design, onChange }: PanelProps) {
  const [d, set] = useSet(design, onChange);
  // heading scale is presented as a ratio of base size — the engine consumes
  // the additive offset, so the slider converts honestly in both directions
  const scale = 1 + d.headingOffsetPt / Math.max(1, d.baseFontPt);
  return (
    <div data-testid="typography-sliders">
      <Slider label="BASE FONT SIZE" value={d.baseFontPt} display={`${d.baseFontPt.toFixed(1)}pt`} min={8.5} max={11.5} step={0.5} onChange={(v) => set({ baseFontPt: v })} />
      <Slider
        label="HEADING SCALE"
        value={Number(scale.toFixed(2))}
        display={`${scale.toFixed(2)}×`}
        min={1.1}
        max={1.5}
        step={0.05}
        onChange={(v) => set({ headingOffsetPt: Math.round((v - 1) * d.baseFontPt * 2) / 2 })}
      />
      <Slider label="LINE HEIGHT" value={d.lineHeight} display={d.lineHeight.toFixed(2)} min={1.15} max={1.55} step={0.05} onChange={(v) => set({ lineHeight: v })} />
    </div>
  );
}

/* ---------- 5. spacing sliders ---------- */
export function SpacingSliders({ design, onChange }: PanelProps) {
  const [d, set] = useSet(design, onChange);
  return (
    <div data-testid="spacing-sliders">
      <Slider label="PAGE MARGINS (L/R)" value={d.marginXMm} display={`${d.marginXMm}mm`} min={10} max={24} step={1} onChange={(v) => set({ marginXMm: v })} />
      <Slider label="PAGE MARGINS (T/B)" value={d.marginYMm} display={`${d.marginYMm}mm`} min={10} max={24} step={1} onChange={(v) => set({ marginYMm: v })} />
      <Slider
        label="SECTION & ENTRY RHYTHM"
        testId="spacing-rhythm-slider"
        value={d.spacingFactor ?? 1}
        display={`${((d.spacingFactor ?? 1) * 100).toFixed(0)}%`}
        min={0.8}
        max={1.25}
        step={0.05}
        onChange={(v) => set({ spacingFactor: v })}
      />
    </div>
  );
}

/* ---------- 6. skill display mode picker ---------- */
const SKILL_MODES: Array<{ id: NonNullable<ResumeDesignConfig['skillStyle']>; label: string; preview: string }> = [
  { id: 'soft-pills', label: 'Pills', preview: '⬭ ⬭ ⬭' },
  { id: 'grid', label: '2-Column Grid', preview: '• •' },
  { id: 'dots', label: 'Proficiency Dots', preview: '●●●●○' },
  { id: 'bars', label: 'Progress Bars', preview: '▰▰▰▱' },
  { id: 'compact-list', label: 'Comma List', preview: 'a, b, c' },
];

export function SkillDisplayPicker({ design, onChange }: PanelProps) {
  const [d, set] = useSet(design, onChange);
  return (
    <div className="mb-3" data-testid="skill-display-picker">
      <span className="font-mono text-[11px] tracking-widest text-[#475569] block mb-1.5">SKILL DISPLAY</span>
      <div className="grid grid-cols-5 gap-1.5">
        {SKILL_MODES.map((m) => (
          <button
            key={m.id}
            data-testid={`skill-mode-${m.id}`}
            onClick={() => set({ skillStyle: m.id })}
            className={`rounded-lg border px-1 py-1.5 text-center transition-colors ${
              (d.skillStyle ?? 'soft-pills') === m.id
                ? 'border-[#0052CC] bg-[#0052CC]/[0.06] text-[#0052CC]'
                : 'border-[#E2E8F0] text-[#475569] hover:bg-[#F1F3F5]'
            }`}
          >
            <span className="block text-[10px] leading-none mb-0.5">{m.preview}</span>
            <span className="block text-[9px] font-medium leading-tight">{m.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/* ---------- 7. pagination — pin sections to fresh pages ---------- */
const BREAKABLE_SECTIONS = [
  { id: 'experience', label: 'Experience' },
  { id: 'skills', label: 'Skills' },
  { id: 'projects', label: 'Projects' },
  { id: 'education', label: 'Education' },
  { id: 'certificates', label: 'Certificates' },
  { id: 'publications', label: 'Publications' },
  { id: 'references', label: 'References' },
] as const;

export function PageBreakControls({ design, onChange }: PanelProps) {
  const [d, set] = useSet(design, onChange);
  const breaks = new Set(d.pageBreakBefore ?? []);
  const toggle = (id: string) => {
    const next = new Set(breaks);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    set({ pageBreakBefore: Array.from(next) });
  };
  return (
    <div className="mb-3" data-testid="page-break-controls">
      <div className="flex items-center justify-between mb-1.5">
        <span className="font-mono text-[11px] tracking-widest text-[#475569]">PAGE BREAKS</span>
        <span className="text-[9.5px] text-[#94A3B8]">section starts a fresh page</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {BREAKABLE_SECTIONS.map((s) => (
          <button
            key={s.id}
            data-testid={`break-${s.id}`}
            onClick={() => toggle(s.id)}
            className={`rounded-full border px-2.5 py-1 text-[10.5px] font-medium transition-colors ${
              breaks.has(s.id)
                ? 'border-[#0052CC] bg-[#0052CC] text-white'
                : 'border-[#E2E8F0] text-[#475569] hover:border-[#94A3B8]'
            }`}
          >
            {breaks.has(s.id) ? '✓ ' : '+ '}{s.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/* ---------- standalone collapsible composition ---------- */
function Group({ title, children, defaultOpen = false }: { title: string; children: React.ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border border-[#E2E8F0] rounded-xl bg-white overflow-hidden">
      <button
        className="w-full flex items-center justify-between px-3.5 py-2.5 text-left hover:bg-[#F8FAFC] transition-colors"
        onClick={() => setOpen(!open)}
      >
        <span className="font-mono text-[11px] tracking-widest text-[#0F172A] font-semibold">{title}</span>
        <span className={`text-[#64748B] text-xs transition-transform ${open ? 'rotate-180' : ''}`}>▾</span>
      </button>
      {open && <div className="px-3.5 pb-3.5 pt-1 border-t border-[#F1F5F9]">{children}</div>}
    </div>
  );
}

/**
 * Standalone collapsible panel — used where the full CustomizeStudio is not
 * mounted (tray Design Studio deep-link target surfaces, compact sidebars).
 */
export function DesignControlPanel({ design, onChange }: PanelProps) {
  return (
    <div className="space-y-2" data-testid="design-control-panel">
      <Group title="HARMONIC PALETTES" defaultOpen>
        <HarmonicPaletteGrid design={design} onChange={onChange} />
      </Group>
      <Group title="TYPOGRAPHY">
        <FontPairingPresets design={design} onChange={onChange} />
        <TypographySliders design={design} onChange={onChange} />
      </Group>
      <Group title="LAYOUT & COLUMNS">
        <ColumnSplitSlider design={design} onChange={onChange} />
      </Group>
      <Group title="SPACING & MARGINS">
        <SpacingSliders design={design} onChange={onChange} />
      </Group>
      <Group title="SKILLS & PAGINATION">
        <SkillDisplayPicker design={design} onChange={onChange} />
        <PageBreakControls design={design} onChange={onChange} />
      </Group>
    </div>
  );
}
