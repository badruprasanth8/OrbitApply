/**
 * Customization bridge — plain-ESM implementation shared verbatim by the
 * vite client (through the typed wrapper in src/types/resumeCustomization.ts)
 * and the node server. One conversion logic, zero duplication.
 */

export const DEFAULT_CUSTOMIZATION = {
  schemaVersion: 1,
  layout: 'single',
  columnSplit: [34, 66],
  pageFormat: 'A4',
  marginsMm: { top: 14, right: 14, bottom: 14, left: 14 },
  typography: {
    headingFont: 'DM Sans',
    bodyFont: 'Inter',
    baseFontSizePt: 9.5,
    lineHeight: 1.45,
    nameSizeOffsetPt: 14.5,
    sectionHeadingOffsetPt: 0,
    headingUppercase: true,
  },
  colors: {
    primary: '#111827',
    accent: '#111827',
    sidebarBg: '#111827',
    sidebarText: '#FFFFFF',
    bodyText: '#1F2937',
    mutedText: '#6B7280',
    pageBg: '#FFFFFF',
  },
  headerStyle: 'left-aligned',
  showPhoto: false,
  photoShape: 'circle',
  skillDisplay: 'pills',
  sectionOrder: ['summary', 'experience', 'skills', 'education', 'projects', 'certificates', 'languages', 'awards'],
  headingStyle: 'underline',
  bulletStyle: 'disc',
  datePosition: 'right',
  hiddenSections: [],
  sidebarFill: 'accent',
  paperTint: 'pure-white',
  /** global vertical rhythm multiplier — 0.8 compact … 1.25 airy */
  spacingFactor: 1,
  /** granular accent application — which elements pick up the accent color */
  accentTargets: { bullets: true, headings: false, dates: false, entryTitle: false, name: false },
  photoSize: 'medium',
  photoGrayscale: false,
  /** footer band inside the bottom margin of every page */
  footer: { show: false, pageNumbers: true, text: '', includeName: false },
  /** section keys that always start on a fresh page */
  pageBreakBefore: [],
};

function clampPct(n) {
  return Math.max(20, Math.min(48, Math.round(n)));
}

export function customizationFromLegacy(design, showPhoto = false) {
  const d = design ?? {};
  const c = JSON.parse(JSON.stringify(DEFAULT_CUSTOMIZATION));
  const columns = d.columns ?? 'one';
  if (columns === 'one') {
    c.layout = 'single';
    c.headerStyle = 'left-aligned';
  } else if (columns === 'mix') {
    c.layout = 'two-column';
    c.headerStyle = 'banner';
  } else {
    c.layout = (d.sidebarSide ?? 'left') === 'right' ? 'sidebar-right' : 'sidebar-left';
    c.headerStyle = 'split';
  }
  const pct = clampPct(d.leftColumnPct ?? 34);
  c.columnSplit = [pct, 100 - pct];
  c.marginsMm = {
    top: d.marginYMm ?? 14,
    bottom: d.marginYMm ?? 14,
    left: d.marginXMm ?? 14,
    right: d.marginXMm ?? 14,
  };
  c.typography.bodyFont = d.fontFamily ?? 'Inter';
  c.typography.headingFont = d.headingFontFamily ?? d.fontFamily ?? 'DM Sans';
  c.typography.baseFontSizePt = d.baseFontPt ?? 9.5;
  c.typography.lineHeight = d.lineHeight ?? 1.45;
  c.typography.nameSizeOffsetPt = d.nameOffsetPt ?? 14.5;
  c.typography.sectionHeadingOffsetPt = d.headingOffsetPt ?? 0;
  c.typography.headingUppercase = d.headingUppercase ?? true;

  const accent = d.accentColor ?? '#111827';
  const mode = d.colorMode ?? 'accent';
  c.colors.primary = accent;
  c.colors.accent = accent;
  c.colors.sidebarBg = mode === 'banner' ? accent : mode === 'soft-tint' ? `${accent}1A` : '#FFFFFF';
  c.colors.sidebarText = mode === 'banner' ? '#FFFFFF' : '#0F172A';
  c.colors.pageBg = d.paperTint === 'warm-ivory' ? '#FDFBF7' : '#FFFFFF';
  c.sidebarFill = mode === 'banner' ? 'accent' : mode === 'soft-tint' ? 'soft-tint' : 'white';

  c.headingStyle = d.headingStyle ?? 'underline';
  c.bulletStyle = d.bulletStyle ?? 'disc';
  c.datePosition = d.datePosition ?? 'right';
  c.sectionOrder = [...(d.sectionOrder ?? DEFAULT_CUSTOMIZATION.sectionOrder)];
  c.hiddenSections = [...(d.hiddenSections ?? [])];

  const skillMap = {
    'soft-pills': 'pills',
    'outline-tags': 'pills',
    'inline-dots': 'comma-list',
    'compact-list': 'comma-list',
  };
  c.skillDisplay = skillMap[d.skillStyle ?? 'soft-pills'] ?? 'pills';
  c.showPhoto = Boolean(showPhoto) && (d.photoLayout ?? 'none') !== 'none';
  c.photoShape = d.photoLayout === 'header-right' ? 'rounded' : 'circle';

  // extended parametric keys — these have no legacy representation of their
  // own, so they round-trip through the design object verbatim
  if (d.pageFormat === 'Letter') c.pageFormat = 'Letter';
  c.spacingFactor = typeof d.spacingFactor === 'number' ? d.spacingFactor : 1;
  c.accentTargets = { ...c.accentTargets, ...(d.accentTargets ?? {}) };
  c.photoSize = d.photoSize ?? 'medium';
  c.photoGrayscale = Boolean(d.photoGrayscale);
  c.footer = { ...c.footer, ...(d.footer ?? {}) };
  c.pageBreakBefore = [...(d.pageBreakBefore ?? [])];
  if (d.bulletStyle === 'none') c.bulletStyle = 'none';
  return c;
}

export function legacyFromCustomization(c) {
  return {
    columns: c.layout === 'single' ? 'one' : c.layout === 'two-column' ? 'mix' : 'two',
    sidebarSide: c.layout === 'sidebar-right' ? 'right' : 'left',
    headerPosition: c.layout === 'sidebar-right' ? 'right' : c.layout === 'sidebar-left' ? 'left' : 'top',
    leftColumnPct: c.columnSplit[0],
    marginXMm: c.marginsMm.left,
    marginYMm: c.marginsMm.top,
    fontFamily: c.typography.bodyFont,
    headingFontFamily: c.typography.headingFont,
    baseFontPt: c.typography.baseFontSizePt,
    lineHeight: c.typography.lineHeight,
    nameOffsetPt: c.typography.nameSizeOffsetPt,
    headingOffsetPt: c.typography.sectionHeadingOffsetPt,
    headingUppercase: c.typography.headingUppercase,
    accentColor: c.colors.primary,
    colorMode: c.sidebarFill === 'accent' ? 'banner' : c.sidebarFill === 'soft-tint' ? 'soft-tint' : 'accent',
    paperTint: c.paperTint,
    headingStyle: c.headingStyle,
    bulletStyle: c.bulletStyle,
    datePosition: c.datePosition,
    skillStyle: c.skillDisplay === 'pills' ? 'soft-pills' : 'inline-dots',
    sectionOrder: [...c.sectionOrder],
    hiddenSections: [...c.hiddenSections],
    photoLayout: c.showPhoto ? (c.photoShape === 'rounded' ? 'header-right' : 'sidebar-circle') : 'none',
    pageFormat: c.pageFormat,
    spacingFactor: c.spacingFactor,
    accentTargets: { ...(c.accentTargets ?? {}) },
    photoSize: c.photoSize,
    photoGrayscale: Boolean(c.photoGrayscale),
    footer: { ...(c.footer ?? {}) },
    pageBreakBefore: [...(c.pageBreakBefore ?? [])],
  };
}

export function mergeCustomization(base, patch) {
  const out = { ...base, ...(patch ?? {}) };
  out.marginsMm = { ...base.marginsMm, ...(patch?.marginsMm ?? {}) };
  out.typography = { ...base.typography, ...(patch?.typography ?? {}) };
  out.colors = { ...base.colors, ...(patch?.colors ?? {}) };
  out.sectionOrder = patch?.sectionOrder ? [...patch.sectionOrder] : [...base.sectionOrder];
  out.hiddenSections = patch?.hiddenSections ? [...patch.hiddenSections] : [...base.hiddenSections];
  out.columnSplit = patch?.columnSplit ? [...patch.columnSplit] : [...base.columnSplit];
  out.accentTargets = { ...(base.accentTargets ?? {}), ...(patch?.accentTargets ?? {}) };
  out.footer = { ...(base.footer ?? {}), ...(patch?.footer ?? {}) };
  out.pageBreakBefore = patch?.pageBreakBefore ? [...patch.pageBreakBefore] : [...(base.pageBreakBefore ?? [])];
  return out;
}
