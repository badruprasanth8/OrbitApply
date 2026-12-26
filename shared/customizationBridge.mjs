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
  /** decorative accent strip along a page edge, inside the margin zone */
  edgeBand: 'none',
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
  return Math.max(20, Math.min(75, Math.round(n)));
}

export function customizationFromLegacy(design, showPhoto = false) {
  const d = design ?? {};
  const c = JSON.parse(JSON.stringify(DEFAULT_CUSTOMIZATION));
  const columns = d.columns ?? 'one';
  const modeForHeader = d.colorMode ?? 'accent';
  if (columns === 'one') {
    c.layout = 'single';
    c.headerStyle = modeForHeader === 'banner' ? 'banner' : 'left-aligned';
  } else if (columns === 'mix') {
    // modern two-column/mixed compositions keep a page-spanning top masthead.
    // colorMode controls whether that masthead is a filled banner, never the
    // mere fact of choosing a two-column body.
    c.layout = 'two-column';
    c.headerStyle = modeForHeader === 'banner' ? 'banner' : 'left-aligned';
  } else if ((d.headerPosition ?? 'left') === 'top') {
    c.layout = 'two-column';
    c.headerStyle = modeForHeader === 'banner' ? 'banner' : 'left-aligned';
  } else {
    c.layout = (d.sidebarSide ?? d.headerPosition ?? 'left') === 'right' ? 'sidebar-right' : 'sidebar-left';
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
  c.paperTint = d.paperTint === 'warm-ivory' ? 'warm-ivory' : 'pure-white';

  // harmonic palette override — a Sanzo Wada palette click carries the full
  // five-role color system verbatim through the legacy design object, the
  // same round-trip pattern as accentTargets/footer. When present it wins
  // over the derived single-accent colors above; tintedBg feeds soft-tint
  // sidebar fills so the quiet ground harmonizes with the pair.
  const pc = d.paletteColors;
  // staleness gate — the palette swatch atomically sets accentColor =
  // palette.primary. A DIVERGENT accentColor means the user has since
  // overridden the accent directly (curated swatch, Orbit AI edit, or a
  // compile-time accent request), and the most recent explicit choice must
  // win: a stale palette never silently vetoes it.
  const paletteActive = typeof d.accentColor === 'string'
    && typeof pc?.primary === 'string'
    && d.accentColor.toLowerCase() === pc.primary.toLowerCase();
  if (pc && typeof pc === 'object' && paletteActive) {
    const hex = (v) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : null);
    if (hex(pc.primary)) { c.colors.primary = pc.primary; }
    if (hex(pc.accent)) { c.colors.accent = pc.accent; }
    if (hex(pc.sidebarBg)) {
      c.colors.sidebarBg = pc.sidebarBg;
      if (mode === 'banner') c.sidebarFill = 'accent';
    }
    if (hex(pc.sidebarText) && mode !== 'soft-tint') { c.colors.sidebarText = pc.sidebarText; }
    if (hex(pc.tintedBg) && mode === 'soft-tint') {
      c.colors.sidebarBg = pc.tintedBg;
      // tintedBg is a light washi-like panel, not the dark banner ground the
      // palette's sidebarText role was designed for — keep ink dark here.
      c.colors.sidebarText = '#0F172A';
    }
  }

  c.headingStyle = d.headingStyle ?? 'underline';
  c.headingIconStyle = d.headingIconStyle ?? 'outline';
  c.bulletStyle = d.bulletStyle ?? 'disc';
  c.datePosition = d.datePosition ?? 'right';
  c.edgeBand = ['none', 'left', 'right'].includes(d.edgeBand) ? d.edgeBand : 'none';
  c.sectionOrder = [...(d.sectionOrder ?? DEFAULT_CUSTOMIZATION.sectionOrder)];
  c.hiddenSections = [...(d.hiddenSections ?? [])];

  const skillMap = {
    'soft-pills': 'pills',
    'outline-tags': 'pills',
    'inline-dots': 'comma-list',
    'compact-list': 'comma-list',
    'grid': 'grid',
    'bars': 'bars',
    'dots': 'dots',
  };
  c.skillDisplay = skillMap[d.skillStyle ?? 'soft-pills'] ?? 'pills';
  c.showPhoto = Boolean(showPhoto) && (d.photoLayout ?? 'none') !== 'none';
  c.photoShape = d.photoLayout === 'header-right' ? 'rounded' : 'circle';
  // palette colors round-trip verbatim — they are the only way the legacy
  // shape can carry a distinct five-role harmonic color system
  if (d.paletteColors && typeof d.paletteColors === 'object') {
    c.paletteColors = { ...d.paletteColors };
  }

  // exact parametric render tokens — template presets use these for measured
  // catalog fidelity (header/photo/entry geometry, zone colors, column section
  // assignment). They round-trip verbatim through the legacy design object.
  if (d.styleTokens && typeof d.styleTokens === 'object') {
    c.styleTokens = JSON.parse(JSON.stringify(d.styleTokens));
    const hex = (v) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.trim()) ? v.trim() : null);
    if (hex(c.styleTokens.pageBg)) c.colors.pageBg = hex(c.styleTokens.pageBg);
    if (hex(c.styleTokens.bodyText)) c.colors.bodyText = hex(c.styleTokens.bodyText);
    if (hex(c.styleTokens.mutedText)) c.colors.mutedText = hex(c.styleTokens.mutedText);
  }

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
    headingIconStyle: c.headingIconStyle,
    bulletStyle: c.bulletStyle,
    datePosition: c.datePosition,
    edgeBand: c.edgeBand ?? 'none',
    skillStyle: c.skillDisplay === 'pills' ? 'soft-pills' : c.skillDisplay === 'grid' ? 'grid' : c.skillDisplay === 'bars' ? 'bars' : c.skillDisplay === 'dots' ? 'dots' : 'inline-dots',
    ...(c.paletteColors ? { paletteColors: { ...c.paletteColors } } : {}),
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
    ...(c.styleTokens ? { styleTokens: JSON.parse(JSON.stringify(c.styleTokens)) } : {}),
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
  out.styleTokens = { ...(base.styleTokens ?? {}), ...(patch?.styleTokens ?? {}) };
  if (!Object.keys(out.styleTokens).length) delete out.styleTokens;
  return out;
}
