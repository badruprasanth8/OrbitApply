import type { ResumeDesignConfig, ResumeProfile, ResumeSectionKey, ResumeTemplateCategory, ResumeTemplateId } from '../types';
import { GENERATED_TEMPLATE_CATALOG } from './generated/templateCatalog.generated';

export const ALL_SECTION_KEYS: ResumeSectionKey[] = [
  'summary', 'experience', 'skills', 'projects', 'education', 'certificates', 'languages', 'awards',
  'interests', 'courses', 'publications', 'references', 'custom',
];

export interface ResumeTemplateMeta {
  id: ResumeTemplateId;
  name: string;
  tagline: string;
  category: ResumeTemplateCategory;
  badge?: string;
  colorway?: string;
  archetype?: string;
  voice?: string;
  density?: 'compact' | 'regular' | 'airy';
  photoCapable?: boolean;
  legacyId?: string | null;
  designNotes?: string[];
  config: ResumeDesignConfig;
}

/**
 * Top-50 measured FlowCV replica template catalog. The normalized source
 * matrix lives in templates/design-system/flowcv-replica-matrix.json; this
 * generated static copy keeps the browser bundle synchronous and filesystem-free.
 */
export const RESUME_TEMPLATES: ResumeTemplateMeta[] = GENERATED_TEMPLATE_CATALOG as unknown as ResumeTemplateMeta[];

/* ---------- photo & archetype helpers ---------- */

/** Two-letter uppercase monogram for photo-free fallback slots. */
export function initialsFor(name: string): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** Whether the template renders a headshot slot at all. */
export function templateIsPhotoCapable(tpl: ResumeTemplateMeta): boolean {
  return (tpl.config.photoLayout ?? 'none') !== 'none';
}

/** Archetype filter tags used by the Step 3 gallery. */
export function templateArchetypeTags(tpl: ResumeTemplateMeta): Array<'photo' | 'ats-pure' | 'sidebar' | 'minimal' | 'executive'> {
  const tags: Array<'photo' | 'ats-pure' | 'sidebar' | 'minimal' | 'executive'> = [];
  const layout = tpl.config.photoLayout ?? 'none';
  if (layout !== 'none') tags.push('photo');
  else tags.push('ats-pure');
  if (tpl.config.columns === 'two' && tpl.config.headerPosition === 'left') tags.push('sidebar');
  if (tpl.category === 'Simple') tags.push('minimal');
  if (tpl.category === 'Executive') tags.push('executive');
  return tags;
}

/* ---------- overflow auto-fit ---------- */

/**
 * Steps the design down one discrete notch (margins first, then line height,
 * then base font) toward fitting a single A4 page. Respects minimums:
 * 10mm margins, 1.2 line-height, 8.5pt base font. Returns null when already
 * at minimums (no further fit possible).
 */
export function computeAutoFitConfig(config: ResumeDesignConfig): ResumeDesignConfig | null {
  const d = clampDesignConfig(config);
  const next = { ...d };
  let stepped = false;
  if (next.marginXMm > 10) {
    next.marginXMm = Math.max(10, next.marginXMm - 2);
    stepped = true;
  }
  if (next.marginYMm > 10) {
    next.marginYMm = Math.max(10, next.marginYMm - 2);
    stepped = true;
  }
  if (!stepped && next.lineHeight > 1.2) {
    next.lineHeight = Math.max(1.2, Number((next.lineHeight - 0.05).toFixed(2)));
    stepped = true;
  }
  if (!stepped && next.baseFontPt > 8.5) {
    next.baseFontPt = Math.max(8.5, Number((next.baseFontPt - 0.5).toFixed(1)));
    stepped = true;
  }
  if (!stepped) return null;
  return clampDesignConfig(next);
}

/* ---------- curated accent palettes ---------- */

export interface CuratedSwatch {
  id: string;
  label: string;
  hex: string;
}

export const CURATED_ACCENT_SWATCHES: CuratedSwatch[] = [
  { id: 'deep-slate', label: 'Deep Slate', hex: '#1E293B' },
  { id: 'royal-indigo', label: 'Royal Indigo', hex: '#4338CA' },
  { id: 'forest-pine', label: 'Forest Pine', hex: '#14532D' },
  { id: 'warm-terracotta', label: 'Warm Terracotta', hex: '#9A3412' },
  { id: 'plum-noir', label: 'Plum Noir', hex: '#4C1D95' },
  { id: 'classic-mono', label: 'Classic Monochrome', hex: '#111827' },
];

export const STUDIO_ACCENT_SWATCHES = [
  '#1E293B', '#4338CA', '#14532D', '#9A3412', '#4C1D95', '#111827', '#334155', '#1E3A8A', '#065F46', '#7C2D3E',
];

export const DEFAULT_RESUME_DESIGN: ResumeDesignConfig = RESUME_TEMPLATES.find((t) => t.id === 'atlantic-split')!.config;

/* ---------- WCAG contrast ---------- */

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((ch) => ch + ch).join('') : h;
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function computeContrastRatio(hex1: string, hex2: string): number {
  const l1 = relativeLuminance(hex1);
  const l2 = relativeLuminance(hex2);
  const [hi, lo] = l1 >= l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}

export function getAutoContrastInk(hexBg: string): '#FFFFFF' | '#0F172A' {
  const whiteRatio = computeContrastRatio(hexBg, '#FFFFFF');
  const inkRatio = computeContrastRatio(hexBg, '#0F172A');
  return whiteRatio >= inkRatio ? '#FFFFFF' : '#0F172A';
}

/* ---------- clamping ---------- */

function clamp(v: number, min: number, max: number, step: number): number {
  const snapped = Math.round((v - min) / step) * step + min;
  return Math.min(max, Math.max(min, Number(snapped.toFixed(2))));
}

const FLOWCV_REPLICA_FONTS = ['Comfortaa','Alegreya','Zilla Slab','Open Sans','Source Serif 4','Source Serif Pro','Source Sans 3','Source Sans Pro','Crimson Pro','Amiri','Lora','Jost','Mulish','PT Serif','Titillium Web','Crimson Text','Work Sans','Nunito','Asap','Roboto','Barlow'] as const;
const HEADING_FONTS = ['DM Sans', 'Playfair Display', 'Source Serif 4','Source Serif Pro', 'Plus Jakarta Sans', 'Space Grotesk', 'Georgia', 'JetBrains Mono', 'IBM Plex Sans', 'Merriweather', 'Libre Baskerville', 'Inter', 'Shippori Mincho', 'Zen Kaku Gothic New', ...FLOWCV_REPLICA_FONTS] as const;
const BODY_FONTS = ['DM Sans', 'Inter', 'Plus Jakarta Sans', 'IBM Plex Sans', 'Space Grotesk', 'Source Serif 4','Source Serif Pro', 'Georgia', 'JetBrains Mono', 'Source Sans 3','Source Sans Pro', 'Lato', 'Merriweather', 'Libre Baskerville', 'Shippori Mincho', 'Zen Kaku Gothic New', ...FLOWCV_REPLICA_FONTS] as const;

export function clampDesignConfig(cfg: Partial<ResumeDesignConfig>): ResumeDesignConfig {
  const merged: ResumeDesignConfig = { ...DEFAULT_RESUME_DESIGN, ...cfg };
  const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
    allowed.includes(v as T) ? (v as T) : fallback;
  merged.headingFontFamily = pick(merged.headingFontFamily, HEADING_FONTS, 'DM Sans');
  merged.fontFamily = pick(merged.fontFamily, BODY_FONTS, 'Inter');
  merged.colorMode = pick(merged.colorMode, ['accent', 'banner', 'soft-tint'] as const, 'accent');
  merged.paperTint = pick(merged.paperTint, ['pure-white', 'warm-ivory'] as const, 'pure-white');
  merged.headingStyle = pick(merged.headingStyle, ['underline', 'left-bar', 'pill', 'double-rule', 'minimal', 'boxed', 'thick-rule', 'dotted', 'none', 'centered-rules'] as const, 'underline');
  merged.skillStyle = pick(merged.skillStyle, ['soft-pills', 'outline-tags', 'inline-dots', 'compact-list', 'grid', 'bars', 'dots'] as const, 'soft-pills');
  merged.photoLayout = pick(merged.photoLayout, ['sidebar-circle', 'header-right', 'none'] as const, 'none');
  merged.bulletStyle = pick(merged.bulletStyle, ['disc', 'timeline', 'dash', 'none'] as const, 'disc');
  merged.datePosition = pick(merged.datePosition, ['right', 'below', 'left-gutter'] as const, 'right');
  merged.edgeBand = pick(merged.edgeBand, ['none', 'left', 'right'] as const, 'none');
  merged.sidebarSide = pick(merged.sidebarSide, ['left', 'right'] as const, 'left');
  merged.hiddenSections = Array.isArray(merged.hiddenSections)
    ? merged.hiddenSections.filter((s): s is ResumeSectionKey => ALL_SECTION_KEYS.includes(s as ResumeSectionKey))
    : [];
  if (!/^#[0-9a-fA-F]{6}$/.test(merged.accentColor)) merged.accentColor = '#16324F';
  return {
    ...merged,
    leftColumnPct: clamp(merged.leftColumnPct, 20, 75, 1),
    baseFontPt: clamp(merged.baseFontPt, 8.5, 12, 0.5),
    nameOffsetPt: clamp(merged.nameOffsetPt, 8, 18, 1),
    headingOffsetPt: clamp(merged.headingOffsetPt, 0, 5, 0.5),
    lineHeight: clamp(merged.lineHeight, 1.15, 1.6, 0.05),
    marginXMm: clamp(merged.marginXMm, 10, 26, 2),
    marginYMm: clamp(merged.marginYMm, 10, 26, 2),
    spacingFactor: clamp(merged.spacingFactor ?? 1, 0.8, 1.25, 0.05),
  };
}

/* ---------- A4 page fill estimation ---------- */

export function estimateA4PageFillPct(
  profile: ResumeProfile,
  design: ResumeDesignConfig
): { fillPct: number; pages: number; status: 'optimal' | 'light' | 'overflow' } {
  const words = (t: string) => (t.trim() ? t.trim().split(/\s+/).length : 0);
  let units = 0;
  units += words(profile.summary) * 1.0;
  units += profile.skills.length * 1.6;
  for (const e of profile.experience) {
    units += 7; // role/company/duration block
    for (const h of e.highlights) units += 2 + words(h) * 0.55;
  }
  units += words(profile.education) * 0.8 + 4;
  for (const sec of profile.extraSections ?? []) {
    units += 5;
    for (const item of sec.items) units += 4 + words(item.description) * 0.55;
  }
  // header/contact block
  units += 10;

  // capacity: usable area depends on font size, line height, margins, columns
  const usableHeightMm = 297 - design.marginYMm * 2;
  const lineHeightMm = design.baseFontPt * 0.3528 * design.lineHeight;
  const linesPerPage = usableHeightMm / Math.max(1, lineHeightMm);
  // ~2.6 content units per line in single column; two-column layouts pack ~15% more
  const colFactor = design.columns === 'one' ? 6 : 7;
  const capacity = linesPerPage * colFactor;
  const fillPct = Math.round((units / Math.max(1, capacity)) * 100);
  const pages = Math.max(1, Math.ceil(fillPct / 100));
  const status = fillPct > 100 ? 'overflow' : fillPct < 35 ? 'light' : 'optimal';
  return { fillPct, pages, status };
}

/* ---------- inline AI bullet enhancers ---------- */

const WEAK_OPENINGS: Array<[RegExp, string]> = [
  [/^worked on\b/i, 'Engineered'],
  [/^helped with\b/i, 'Accelerated'],
  [/^helped\b/i, 'Accelerated'],
  [/^responsible for\b/i, 'Spearheaded'],
  [/^did\b/i, 'Delivered'],
  [/^made\b/i, 'Architected'],
  [/^was responsible for\b/i, 'Spearheaded'],
  [/^assisted with\b/i, 'Accelerated'],
];

const STRONG_VERBS = ['Architected', 'Spearheaded', 'Engineered', 'Accelerated', 'Delivered'];

const FILLER_PATTERNS: Array<[RegExp, string]> = [
  [/\bin order to\b/gi, 'to'],
  [/\bbasically\b[,]?\s*/gi, ''],
  [/\bwas able to\b/gi, 'could'],
  [/\bvarious different\b/gi, 'various'],
  [/\bvarious\b/gi, 'multiple'],
  [/\bvery\b\s/gi, ''],
  [/\breally\b\s/gi, ''],
  [/\butilize\b/gi, 'use'],
  [/\bin terms of\b[,]?\s*/gi, ''],
  [/\s{2,}/g, ' '],
];

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function lowerFirst(s: string): string {
  return s.charAt(0).toLowerCase() + s.slice(1);
}

function hasMetric(text: string): boolean {
  return /\d+%|\$\d|\d+x|\d+\+|\d/.test(text);
}

export function enhanceBulletWithAi(
  text: string,
  mode: 'quantify' | 'verbs' | 'keywords' | 'concise',
  skills: string[]
): string {
  const clean = text.trim().replace(/^[•\-\*]\s*/, '');
  if (!clean) return clean;

  if (mode === 'verbs') {
    for (const [re, verb] of WEAK_OPENINGS) {
      if (re.test(clean)) {
        return `${verb} ${lowerFirst(clean.replace(re, '').trim())}`;
      }
    }
    // Already starts with a strong verb or capitalized word — if it starts lowercase/generic, boost it
    if (!STRONG_VERBS.some((v) => clean.startsWith(v)) && !/^\d/.test(clean)) {
      const firstWord = clean.split(' ')[0];
      if (/^(built|developed|created|worked|managed|led|wrote|designed|implemented)$/i.test(firstWord)) {
        const upgraded = firstWord.replace(/^(built|developed|created)$/i, 'Engineered')
          .replace(/^managed$/i, 'Spearheaded')
          .replace(/^led$/i, 'Spearheaded')
          .replace(/^wrote$/i, 'Authored')
          .replace(/^designed$/i, 'Architected')
          .replace(/^implemented$/i, 'Delivered')
          .replace(/^worked$/i, 'Collaborated');
        return `${upgraded}${clean.slice(firstWord.length)}`;
      }
    }
    return clean;
  }

  if (mode === 'quantify') {
    if (hasMetric(clean)) return clean;
    const base = clean.replace(/\.$/, '');
    return `${base}, improving team throughput and delivering measurable business impact (quantify: add %, time saved, or scale)`;
  }

  if (mode === 'keywords') {
    const lower = clean.toLowerCase();
    const missing = skills.filter((s) => !lower.includes(s.toLowerCase())).slice(0, 2);
    if (missing.length === 0) return clean;
    const base = clean.replace(/\.$/, '');
    return `${base} using ${missing.join(' and ')}`;
  }

  // concise
  let out = clean;
  for (const [re, rep] of FILLER_PATTERNS) out = out.replace(re, rep);
  out = out.replace(/\s+([,.])/g, '$1').trim();
  return cap(out.replace(/\.$/, ''));
}

/* ---------- undo/redo history ---------- */

export interface HistoryStack<T> {
  present: T;
  push(next: T): HistoryStack<T>;
  undo(): HistoryStack<T>;
  redo(): HistoryStack<T>;
  canUndo: boolean;
  canRedo: boolean;
}

export function createHistoryStack<T>(initial: T): HistoryStack<T> {
  function make(past: T[], present: T, future: T[]): HistoryStack<T> {
    return {
      present,
      canUndo: past.length > 0,
      canRedo: future.length > 0,
      push(next: T) {
        return make([...past, present], next, []);
      },
      undo() {
        if (past.length === 0) return make(past, present, future);
        return make(past.slice(0, -1), past[past.length - 1], [present, ...future]);
      },
      redo() {
        if (future.length === 0) return make(past, present, future);
        return make([...past, present], future[0], future.slice(1));
      },
    };
  }
  return make([], initial, []);
}

/* ---------- standalone HTML export ---------- */

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function exportResumeAsStandaloneHtml(profile: ResumeProfile, design: ResumeDesignConfig): string {
  const esc = escapeHtml;
  const cfg = clampDesignConfig(design);
  const nameSize = cfg.baseFontPt + cfg.nameOffsetPt;
  const headSize = cfg.baseFontPt + cfg.headingOffsetPt;
  const hidden = new Set(cfg.hiddenSections ?? []);
  const ink = getAutoContrastInk(cfg.accentColor);
  const paper = cfg.paperTint === 'warm-ivory' ? '#FCFBF7' : '#FFFFFF';
  const tintBg = cfg.accentColor + '1A';
  const headFont = cfg.headingFontFamily ?? 'DM Sans';

  const contact = [profile.email, profile.phone, profile.location, profile.linkedInUrl, profile.portfolioUrl, profile.githubUrl]
    .filter((v): v is string => Boolean(v))
    .map((v) => esc(v))
    .join(' &middot; ');

  const headCase = cfg.headingUppercase ? 'text-transform:uppercase;' : '';
  const headingStyleCss = ((): string => {
    switch (cfg.headingStyle) {
      case 'left-bar':
        return 'border-left:3pt solid ' + esc(cfg.accentColor) + ';padding-left:6pt;';
      case 'pill':
        return 'background:' + tintBg + ';border-radius:8pt;padding:2pt 7pt;display:inline-block;';
      case 'double-rule':
        return 'border-top:0.5pt solid #cbd5e1;border-bottom:0.5pt solid #cbd5e1;padding:2.5pt 0;';
      case 'minimal':
        return 'letter-spacing:0.14em;border:none;';
      case 'underline':
      default:
        return 'border-bottom:1pt solid ' + esc(cfg.accentColor) + ';padding-bottom:2pt;';
    }
  })();

  const sectionTitle = (t: string) =>
    '<h2 style="font-family:' + esc(headFont) + ',serif;font-size:' + headSize + 'pt;letter-spacing:0.08em;' + headCase + 'color:' + esc(cfg.accentColor) + ';margin:10pt 0 4pt;font-weight:700;' + headingStyleCss + '">' + esc(t) + '</h2>';

  const bulletMarker = cfg.bulletStyle === 'dash' ? '&mdash;' : cfg.bulletStyle === 'timeline' ? '&#9679;' : '&bull;';

  const dateSpan = (date: string) =>
    cfg.datePosition === 'below'
      ? '<div style="color:#64748b;font-size:' + Math.max(8, cfg.baseFontPt - 0.5) + 'pt;">' + esc(date) + '</div>'
      : '<span style="font-weight:400;color:#64748b;float:right;">' + esc(date) + '</span>';

  const experienceHtml = profile.experience
    .map((e) => {
      const bullets = e.highlights
        .filter(Boolean)
        .map((h) => '<div style="margin-bottom:1.5pt;padding-left:10pt;text-indent:-10pt;">' + bulletMarker + ' ' + esc(h) + '</div>')
        .join('');
      return '<div style="margin-bottom:6pt;overflow:hidden;">' +
        '<div style="font-weight:700;">' + esc(e.role) + (e.company ? ' &mdash; ' + esc(e.company) : '') + ' ' + dateSpan(e.duration) + '</div>' +
        '<div style="margin-top:2pt;">' + bullets + '</div></div>';
    })
    .join('');

  const skillsHtml = (() => {
    if (profile.skills.length === 0) return '';
    if (cfg.skillStyle === 'inline-dots') return '<p>' + profile.skills.map(esc).join(' &middot; ') + '</p>';
    if (cfg.skillStyle === 'compact-list')
      return '<div style="column-count:2;column-gap:12pt;">' + profile.skills.map((s) => '<div style="margin-bottom:1pt;">' + esc(s) + '</div>').join('') + '</div>';
    const pillCss =
      cfg.skillStyle === 'outline-tags'
        ? 'border:0.75pt solid ' + esc(cfg.accentColor) + ';color:' + esc(cfg.accentColor) + ';'
        : 'background:' + tintBg + ';color:#200E32;';
    return '<div>' + profile.skills.map((s) => '<span style="display:inline-block;' + pillCss + 'border-radius:10pt;padding:1pt 6pt;margin:0 3pt 3pt 0;font-size:' + Math.max(8, cfg.baseFontPt - 0.5) + 'pt;">' + esc(s) + '</span>').join('') + '</div>';
  })();

  const extraHtml = (profile.extraSections ?? [])
    .filter((sec) => !hidden.has(sec.key))
    .map(
      (sec) =>
        sectionTitle(sec.title) +
        sec.items
          .map(
            (item) =>
              '<div style="margin-bottom:4pt;overflow:hidden;"><div style="font-weight:700;">' + esc(item.heading) +
              (item.subheading ? ' &mdash; ' + esc(item.subheading) : '') + ' ' + dateSpan(item.date) + '</div>' +
              (item.description ? '<div>' + esc(item.description) + '</div>' : '') + '</div>'
          )
          .join('')
    )
    .join('');

  const photoImg = (() => {
    if (!profile.photoUrl || profile.showPhoto === false || (cfg.photoLayout ?? 'none') === 'none') return '';
    const round = cfg.photoLayout === 'sidebar-circle';
    const size = round ? 76 : 72;
    const radius = round ? '50%' : '10%';
    return '<img src="' + profile.photoUrl + '" alt="" style="width:' + size + 'px;height:' + size + 'px;border-radius:' + radius + ';object-fit:cover;float:right;margin:0 0 6pt 12pt;" />';
  })();

  const useBanner = cfg.colorMode === 'banner';
  const useTint = cfg.colorMode === 'soft-tint';
  const headerBlock = useBanner
    ? '<div class="band">' + photoImg + '<h1 style="color:' + ink + ';">' + esc(profile.fullName || 'Your Name') + '</h1><div class="headline" style="color:' + ink + ';opacity:0.85;">' + esc(profile.headline) + '</div><div class="contact" style="color:' + ink + ';opacity:0.75;">' + contact + '</div></div>'
    : useTint
      ? '<div class="tintband">' + photoImg + '<h1 style="color:' + esc(cfg.accentColor) + ';">' + esc(profile.fullName || 'Your Name') + '</h1><div class="headline">' + esc(profile.headline) + '</div><div class="contact">' + contact + '</div></div>'
      : photoImg + '<h1 style="color:' + esc(cfg.accentColor) + ';">' + esc(profile.fullName || 'Your Name') + '</h1><div class="headline">' + esc(profile.headline) + '</div><div class="contact">' + contact + '</div>';

  const sidebarOrder = cfg.sidebarSide === 'right' ? 'direction:rtl;' : '';

  const bandMargin = 'margin:-' + cfg.marginYMm + 'mm -' + cfg.marginXMm + 'mm 8pt;padding:' + cfg.marginYMm + 'mm ' + cfg.marginXMm + 'mm;';
  const cssLines = [
    '@page { size: A4; margin: 0; }',
    '* { box-sizing: border-box; margin: 0; padding: 0; }',
    "body { font-family: '" + esc(cfg.fontFamily) + "', sans-serif; color: #0f172a; }",
    '.page { width: 210mm; min-height: 297mm; padding: ' + cfg.marginYMm + 'mm ' + cfg.marginXMm + 'mm; font-size: ' + cfg.baseFontPt + 'pt; line-height: ' + cfg.lineHeight + '; background: ' + paper + ';' + sidebarOrder + ' }',
    "h1 { font-family: '" + esc(headFont) + "', serif; font-size: " + nameSize + 'pt; letter-spacing: -0.01em; }',
    '.headline { color: #475569; font-weight: 600; }',
    '.contact { color: #64748b; font-size: ' + Math.max(8, cfg.baseFontPt - 1) + 'pt; }',
    '.band { background: ' + esc(cfg.accentColor) + '; color: ' + ink + '; ' + bandMargin + ' }',
    '.tintband { background: ' + tintBg + '; border-bottom: 1.5pt solid ' + esc(cfg.accentColor) + '; padding: 8pt 10pt; border-radius: 4pt; margin-bottom: 8pt; }',
    '@media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }',
  ].join('\n');

  const bodyInner = [
    headerBlock,
    profile.summary && !hidden.has('summary') ? sectionTitle('Summary') + '<p>' + esc(profile.summary) + '</p>' : '',
    profile.experience.length > 0 && !hidden.has('experience') ? sectionTitle('Experience') + experienceHtml : '',
    profile.skills.length > 0 && !hidden.has('skills') ? sectionTitle('Skills') + skillsHtml : '',
    profile.education && !hidden.has('education') ? sectionTitle('Education') + '<p>' + esc(profile.education) + '</p>' : '',
    extraHtml,
  ].filter(Boolean).join('\n    ');

  return [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8" />',
    '<title>' + esc(profile.fullName || 'Resume') + ' &mdash; resume-scan Export</title>',
    '<style>',
    cssLines,
    '</style>',
    '</head>',
    '<body>',
    '  <div class="page">',
    '    ' + bodyInner,
    '  </div>',
    '</body>',
    '</html>',
  ].join('\n');
}
