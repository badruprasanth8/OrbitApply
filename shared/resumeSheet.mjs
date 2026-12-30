/**
 * Parametric resume sheet engine — ONE renderer for live preview, direct
 * print, and the headless-Chromium PDF. Pure ESM, zero dependencies, shared
 * verbatim by the vite client and the node server.
 *
 * Design contract:
 *  - every content element carries 100% inline styles (colors, mm margins,
 *    pt font sizes, % column splits) — no external CSS classes inside the
 *    resume canvas, so the DOM renders identically in editor, print and PDF.
 *  - the document is SELF-LAYING-OUT: an inline bootstrap script measures
 *    each block off-screen (position:absolute; left:-10000px), then packs
 *    blocks into discrete 210mm × 297mm .resumePage containers, never
 *    orphaning a section heading at a page bottom.
 *  - the same document HTML fed to headless Chromium therefore produces the
 *    same pagination — page parity is structural, not hopeful.
 */

export const A4_WIDTH_MM = 210;
export const A4_HEIGHT_MM = 297;

/** physical page dimensions per format — A4 and US-Letter */
export const PAGE_FORMATS = {
  A4: { widthMm: 210, heightMm: 297 },
  Letter: { widthMm: 215.9, heightMm: 279.4 },
};

export function pageDims(c) {
  return PAGE_FORMATS[c?.pageFormat] ?? PAGE_FORMATS.A4;
}

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/* Lucide-style stroke icons for the contact bar — pure inline SVG so they
 * print/PDF identically. aria-hidden: the adjacent text stays the real
 * semantic content, so ATS text extraction is unaffected. */
const CONTACT_ICONS = {
  email: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>',
  phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>',
  location: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
  linkedin: '<path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z"/><rect x="2" y="9" width="4" height="12"/><circle cx="4" cy="4" r="2"/>',
  github: '<path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4"/><path d="M9 18c-4.51 2-5-2-7-2"/>',
  web: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
};
function contactIcon(kind, px) {
  const path = CONTACT_ICONS[kind];
  if (!path) return '';
  return `<svg width="${px}" height="${px}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex:none;display:block;">${path}</svg>`;
}

/**
 * Inline rich text — a safe markdown-lite subset for bullets, summaries and
 * descriptions: **bold**, *italic*, __underline__, [label](https://url).
 * Input is HTML-escaped FIRST, so no injection vector exists; only these
 * four markers are then expanded into styled inline elements. This is the
 * WYSIWYG contract: what the editor toolbar inserts is what the A4 renders.
 */
export function richText(s) {
  let out = esc(s);
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
    '<a href="$2" style="color:inherit;text-decoration:underline;">$1</a>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/__([^_]+)__/g, '<u>$1</u>');
  out = out.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  return out;
}

function fontStack(name) {
  const serif = ['Georgia', 'Source Serif 4', 'Playfair Display', 'Merriweather', 'Libre Baskerville', 'Shippori Mincho', 'Alegreya', 'Zilla Slab', 'Crimson Pro', 'Crimson Text', 'Amiri', 'Lora', 'PT Serif'].includes(name);
  const mono = name === 'JetBrains Mono';
  return `'${name}', ${mono ? 'monospace' : serif ? 'Georgia, serif' : "'Segoe UI', 'Helvetica Neue', sans-serif"}`;
}

function styleTokens(c) {
  return c.styleTokens ?? {};
}

function luminanceInk(hex) {
  const c = String(hex).replace('#', '').slice(0, 6);
  const r = parseInt(c.slice(0, 2), 16) / 255;
  const g = parseInt(c.slice(2, 4), 16) / 255;
  const b = parseInt(c.slice(4, 6), 16) / 255;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) > 0.55 ? '#0F172A' : '#FFFFFF';
}

function relativeLuminance(hex) {
  const c = String(hex).replace('#', '').slice(0, 6);
  if (!/^[0-9a-fA-F]{6}$/.test(c)) return 0;
  const channel = (v) => {
    const x = parseInt(v, 16) / 255;
    return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(c.slice(0, 2)) + 0.7152 * channel(c.slice(2, 4)) + 0.0722 * channel(c.slice(4, 6));
}

export function contrastRatioHex(a, b) {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Decorative accent colors are often pastels/metallics. They are
 * beautiful for rules, chips and bullets, but many do not meet WCAG text
 * contrast on white/washi paper. Text accents therefore fall back to the
 * palette's dark primary unless the accent itself is readable. */
function mixHexColors(a, b, bWeight) {
  const pa = String(a).replace('#', '').slice(0, 6);
  const pb = String(b).replace('#', '').slice(0, 6);
  const channel = (i) => Math.round(parseInt(pa.slice(i, i + 2), 16) * (1 - bWeight) + parseInt(pb.slice(i, i + 2), 16) * bWeight);
  return `#${[0, 2, 4].map((i) => channel(i).toString(16).padStart(2, '0')).join('')}`;
}

export function accentTextColor(c, bg = null) {
  const paper = bg ?? c.colors.pageBg ?? '#FFFFFF';
  if (contrastRatioHex(c.colors.accent, paper) >= 4.5) return c.colors.accent;
  // Preserve the colorway's hue by darkening the decorative accent toward
  // its harmonic primary just enough for AA text contrast.
  for (const weight of [0.5, 0.65, 0.8]) {
    const mixed = mixHexColors(c.colors.accent, c.colors.primary, weight);
    if (contrastRatioHex(mixed, paper) >= 4.5) return mixed;
  }
  for (const weight of [0.35, 0.5, 0.65, 0.8]) {
    const darkened = mixHexColors(c.colors.accent, '#000000', weight);
    if (contrastRatioHex(darkened, paper) >= 4.5) return darkened;
  }
  return contrastRatioHex(c.colors.primary, paper) >= 4.5 ? c.colors.primary : '#111111';
}

/** pt → px at browser reference density (96px/in, 72pt/in) */
const pt = (n) => (n * 96) / 72;

/* ------------------------------------------------------------------ */
/* block builders — each returns one atomic measurable HTML block      */
/* ------------------------------------------------------------------ */

/** vertical spacing scaled by spacingFactor (0.8 compact … 1.25 airy) */
const sp = (c, mm) => (mm * (c.spacingFactor ?? 1)).toFixed(2);

/** granular accent targets — which elements pick up the accent color */
function accentOn(c, key) {
  return Boolean((c.accentTargets ?? {})[key]);
}

function sectionIcon(key, px, ink) {
  const common = `width="${px}" height="${px}" viewBox="0 0 24 24" fill="none" stroke="${ink}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"`;
  switch (key) {
    case 'summary': return `<svg ${common}><path d="M20 21a8 8 0 0 0-16 0"/><circle cx="12" cy="7" r="4"/></svg>`;
    case 'experience': return `<svg ${common}><rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`;
    case 'education': return `<svg ${common}><path d="m2 9 10-5 10 5-10 5z"/><path d="M6 11v5c0 1.5 2.7 3 6 3s6-1.5 6-3v-5"/></svg>`;
    case 'skills': return `<svg ${common}><path d="m12 2 2.1 5.8L20 10l-5.9 2.2L12 18l-2.1-5.8L4 10l5.9-2.2z"/></svg>`;
    case 'languages': return `<svg ${common}><circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2c2.5 2.6 4 6.2 4 10s-1.5 7.4-4 10c-2.5-2.6-4-6.2-4-10s1.5-7.4 4-10"/></svg>`;
    case 'awards': return `<svg ${common}><circle cx="12" cy="8" r="5"/><path d="m8 12-2 9 6-3 6 3-2-9"/></svg>`;
    case 'certificates': return `<svg ${common}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M9 15l2 2 4-4"/></svg>`;
    case 'projects': return `<svg ${common}><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>`;
    default: return `<svg ${common}><circle cx="12" cy="12" r="8"/></svg>`;
  }
}

function headingBlockHtml(title, c, widthMm, sectionKey, zone = 'main') {
  const t = c.typography;
  const col = c.colors;
  const st = styleTokens(c);
  const exactPt = st.sectionHeadingFontPt;
  const size = pt(exactPt ?? (t.baseFontSizePt + t.sectionHeadingOffsetPt + 1.5)).toFixed(2);
  const text = esc(t.headingUppercase ? title.toUpperCase() : title);
  const ink = accentOn(c, 'headings')
    ? accentTextColor(c)
    : zone === 'side'
      ? (c.sidebarFill === 'accent' ? col.sidebarText : col.bodyText)
      : col.bodyText;
  const ruleColor = accentOn(c, 'headingLine') ? col.primary : col.bodyText;
  const font = `font-family:${fontStack(t.headingFont)};font-size:${size}px;font-weight:700;letter-spacing:0.04em;color:${ink};`;
  const secAttr = sectionKey ? ` data-section="${esc(sectionKey)}"` : '';
  const base = `width:${widthMm}mm;box-sizing:border-box;margin:0 0 ${sp(c, 2.2)}mm 0;padding-top:${sp(c, 2.2)}mm;`;
  const align = st.headingAlign === 'center' ? 'center' : 'left';
  const icon = c.headingIconStyle !== 'none'
    ? `<span style="flex:none;display:inline-flex;color:inherit;margin-top:-0.2mm;">${sectionIcon(sectionKey, Math.max(9, Math.round(Number(size) * 0.82)), 'currentColor')}</span>`
    : '';
  const label = `<span style="display:inline-flex;align-items:center;gap:1.8mm;${align === 'center' ? 'justify-content:center;' : ''}">${icon}<span>${text}</span></span>`;
  const zigzagPath = (() => {
    const pts = [];
    for (let x = 0; x <= 120; x += 6) pts.push(`${x === 0 ? 'M' : 'L'}${x} ${x % 12 === 0 ? 2.8 : 0.8}`);
    return pts.join(' ');
  })();
  const zigzag = `<div aria-hidden="true" style="width:100%;height:1.6mm;margin-top:0.5mm;"><svg width="100%" height="100%" viewBox="0 0 120 4" preserveAspectRatio="none"><path d="${zigzagPath}" fill="none" stroke="${ruleColor}" stroke-width="0.9"/></svg></div>`;
  const shortRule = `<div aria-hidden="true" style="width:11mm;height:1.05mm;background:${ruleColor};margin-top:1mm;"></div>`;
  const boxBg = zone === 'side' ? (st.sidebarHeadingBoxBg ?? st.headingBoxBg ?? col.primary) : (st.headingBoxBg ?? col.primary);
  const boxInk = zone === 'side' ? (st.sidebarHeadingBoxText ?? st.headingBoxText ?? luminanceInk(boxBg)) : (st.headingBoxText ?? luminanceInk(boxBg));
  if (st.headingVariant === 'simple') {
    return `<div data-block="heading"${secAttr} style="${base}text-align:${align};${font}">${label}</div>`;
  }
  if (st.headingVariant === 'thinLine') {
    return `<div data-block="heading"${secAttr} style="${base}border-bottom:0.55px solid ${ruleColor};padding-bottom:1mm;text-align:${align};${font}">${label}</div>`;
  }
  if (st.headingVariant === 'topBottomLine') {
    return `<div data-block="heading"${secAttr} style="${base}border-top:0.55px solid ${ruleColor};border-bottom:0.55px solid ${ruleColor};padding-bottom:1mm;text-align:${align};${font}">${label}</div>`;
  }
  if (st.headingVariant === 'thickShortUnderline') {
    return `<div data-block="heading"${secAttr} style="${base}text-align:${align};${font}">${label}${shortRule}</div>`;
  }
  if (st.headingVariant === 'zigZagLine') {
    return `<div data-block="heading"${secAttr} style="${base}text-align:${align};${font}">${label}${zigzag}</div>`;
  }
  switch (c.headingStyle) {
    case 'left-bar':
      return `<div data-block="heading"${secAttr} style="${base}border-left:3.5px solid ${ruleColor};padding-left:2.4mm;text-align:${align};${font}">${label}</div>`;
    case 'pill':
      return `<div data-block="heading"${secAttr} style="${base}text-align:${align};"><span style="background:${col.primary};color:${luminanceInk(col.primary)};padding:1mm 3mm;border-radius:999px;${font}color:${luminanceInk(col.primary)};display:inline-flex;align-items:center;gap:1.8mm;">${icon}<span>${text}</span></span></div>`;
    case 'boxed':
      return `<div data-block="heading"${secAttr} style="${base}background:${boxBg};color:${boxInk};padding:1.25mm 3mm;text-align:${align};${font}color:${boxInk};display:flex;${align === 'center' ? 'justify-content:center;' : ''}">${label}</div>`;
    case 'thick-rule':
      return `<div data-block="heading"${secAttr} style="${base}border-bottom:3px solid ${ruleColor};padding-bottom:1.2mm;text-align:${align};${font}">${label}</div>`;
    case 'dotted':
      return `<div data-block="heading"${secAttr} style="${base}border-bottom:1.5px dotted ${ruleColor};padding-bottom:1mm;text-align:${align};${font}">${label}</div>`;
    case 'none':
      return `<div data-block="heading"${secAttr} style="${base}text-align:${align};${font}">${label}</div>`;
    case 'double-rule':
      return `<div data-block="heading"${secAttr} style="${base}border-top:0.5px solid ${ruleColor};border-bottom:2px solid ${ruleColor};padding-bottom:1.2mm;text-align:${align};${font}">${label}</div>`;
    case 'minimal':
      return `<div data-block="heading"${secAttr} style="${base}text-align:${align};${font}color:${col.mutedText};">${label}</div>`;
    case 'centered-rules':
      return `<div data-block="heading"${secAttr} style="${base}display:flex;align-items:center;gap:2.8mm;"><span style="flex:1;border-top:1px solid ${col.primary}66;"></span><span style="${font}text-align:center;display:inline-flex;align-items:center;gap:1.8mm;">${icon}<span>${text}</span></span><span style="flex:1;border-top:1px solid ${col.primary}66;"></span></div>`;
    default:
      return `<div data-block="heading"${secAttr} style="${base}border-bottom:1.2px solid ${ruleColor};padding-bottom:1mm;text-align:${align};${font}">${label}</div>`;
  }
}

function bulletsHtml(items, c, ink = null) {
  const t = c.typography;
  const col = c.colors;
  const size = pt(t.baseFontSizePt).toFixed(2);
  const lh = t.lineHeight;
  const mark = c.bulletStyle === 'dash' ? '–' : c.bulletStyle === 'timeline' ? '│' : c.bulletStyle === 'none' ? '' : '•';
  const markCol = accentOn(c, 'bullets') ? accentTextColor(c) : col.bodyText;
  const indent = mark ? 'padding-left:3.2mm;text-indent:-3.2mm;' : '';
  return items.filter(Boolean).map((b) =>
    `<div style="font-family:${fontStack(t.bodyFont)};font-size:${size}px;line-height:${lh};color:${ink ?? col.bodyText};${indent}margin-top:${sp(c, 0.9)}mm;">${mark ? `<span style="color:${markCol};">${mark}</span> ` : ''}${richText(b)}</div>`
  ).join('');
}

function entryBlockHtml(entry, c, widthMm, kind, ink = null) {
  const t = c.typography;
  const col = c.colors;
  const st = styleTokens(c);
  const bodyInk = ink ?? col.bodyText;
  const mutedInk = ink ? (String(ink).toLowerCase() === '#ffffff' ? 'rgba(255,255,255,0.78)' : ink) : col.mutedText;
  const size = pt(t.baseFontSizePt).toFixed(2);
  const titlePt = st.entryTitleFontPt ?? (t.baseFontSizePt + 0.8);
  const roleSize = pt(titlePt).toFixed(2);
  const dateInk = accentOn(c, 'dates') ? accentTextColor(c) : mutedInk;
  const dateText = entry.duration ?? entry.date ?? '';
  const mode = st.entryDisplayMode ?? (c.datePosition === 'left-gutter' ? 'dateLocationLeft' : c.datePosition === 'below' ? 'dateLocationBelow' : 'dateLocationRight');
  const role = esc(entry.role ?? '');
  const company = esc(entry.company ?? '');
  const extraTitle = esc(entry.heading ?? '') + (entry.subheading ? ` — ${esc(entry.subheading)}` : '');
  const employerFirst = st.jobTitleBeforeEmployer === false;
  const primary = kind === 'extra' ? extraTitle : (employerFirst ? company : role);
  const secondary = kind === 'extra' ? '' : (employerFirst ? role : company);
  const titleInk = accentOn(c, 'entryTitle') ? accentTextColor(c) : bodyInk;
  const rawBody = kind === 'extra'
    ? (entry.description ? `<div style="font-family:${fontStack(t.bodyFont)};font-size:${size}px;line-height:${t.lineHeight};color:${bodyInk};margin-top:${sp(c, 0.9)}mm;">${richText(entry.description)}</div>` : '')
    : bulletsHtml((entry.highlights ?? []).filter((_, hi) => !(Array.isArray(entry.excludedHighlights) ? entry.excludedHighlights : []).includes(hi)), c, ink);
  const bodyIndent = Number(st.entryBodyIndentMm ?? 0);
  const body = bodyIndent > 0 && rawBody ? `<div style="margin-left:${bodyIndent}mm;">${rawBody}</div>` : rawBody;
  const secondaryHtml = secondary ? `<div style="font-family:${fontStack(t.bodyFont)};font-size:${size}px;line-height:1.25;color:${bodyInk};font-style:${st.entrySubtitleStyle === 'italic' ? 'italic' : 'normal'};font-weight:${st.entrySubtitleStyle === 'bold' ? '650' : '400'};">${secondary}</div>` : '';
  const dateLine = dateText ? `<div style="font-family:${fontStack(t.bodyFont)};font-size:${size}px;line-height:1.25;color:${dateInk};">${esc(dateText)}</div>` : '';
  const mainTitle = `<div style="font-family:${fontStack(t.headingFont)};font-size:${roleSize}px;font-weight:700;line-height:1.22;color:${titleInk};overflow-wrap:anywhere;word-break:break-word;">${primary}</div>`;
  const dateParts = String(dateText).split('|').map((part) => part.trim()).filter(Boolean);
  const dateOnly = dateParts[0] ?? '';
  const locationOnly = dateParts.slice(1).join(' | ');

  if (mode === 'dateContentLocation' && widthMm >= 95) {
    return `<div data-block="entry" style="width:${widthMm}mm;box-sizing:border-box;margin:0 0 ${sp(c, 2.6)}mm 0;break-inside:avoid;display:flex;gap:3mm;align-items:flex-start;">` +
      `<div style="flex:0 0 22%;min-width:0;font-family:${fontStack(t.bodyFont)};font-size:${size}px;line-height:1.3;color:${dateInk};overflow-wrap:anywhere;">${esc(dateOnly || dateText)}</div>` +
      `<div style="flex:1;min-width:0;">${mainTitle}${secondaryHtml}${body}</div>` +
      `<div style="flex:0 0 20%;min-width:0;font-family:${fontStack(t.bodyFont)};font-size:${size}px;line-height:1.3;color:${dateInk};text-align:right;overflow-wrap:anywhere;">${esc(locationOnly)}</div></div>`;
  }
  if (mode === 'dateLocationLeft' && widthMm >= 120) {
    // wide single-column gutter form: metadata rail left, title/body right
    return `<div data-block="entry" style="width:${widthMm}mm;box-sizing:border-box;margin:0 0 ${sp(c, 2.6)}mm 0;break-inside:avoid;display:flex;gap:5mm;">` +
      `<div style="flex:0 0 27mm;font-family:${fontStack(t.bodyFont)};font-size:${size}px;line-height:1.3;color:${dateInk};">${esc(dateOnly || dateText)}${locationOnly ? `<br>${esc(locationOnly)}` : ''}</div>` +
      `<div style="flex:1;min-width:0;">${mainTitle}${secondaryHtml}${body}</div></div>`;
  }
  if (mode === 'dateLocationLeft' || mode === 'dateLocationBelow' || c.datePosition === 'below') {
    return `<div data-block="entry" style="width:${widthMm}mm;box-sizing:border-box;margin:0 0 ${sp(c, 2.6)}mm 0;break-inside:avoid;">` +
      `${mainTitle}${secondaryHtml}${dateLine}${body}</div>`;
  }
  const secondaryInline = secondary
    ? `<span style="font-weight:400;font-style:${st.entrySubtitleStyle === 'italic' ? 'italic' : 'normal'};">${secondary}</span>`
    : '';
  const primaryInline = mode === 'fullWidth' && secondary
    ? `<span style="font-family:${fontStack(t.headingFont)};font-size:${roleSize}px;font-weight:700;line-height:1.22;color:${titleInk};overflow-wrap:anywhere;word-break:break-word;">${primary}, ${secondaryInline}</span>`
    : `<span style="min-width:0;flex:1;font-family:${fontStack(t.headingFont)};font-size:${roleSize}px;font-weight:700;line-height:1.22;color:${titleInk};overflow-wrap:anywhere;word-break:break-word;">${primary}</span>`;
  const rightMeta = mode === 'fullWidth'
    ? esc(dateText)
    : `${esc(dateOnly || dateText)}${locationOnly ? `<br>${esc(locationOnly)}` : ''}`;
  const headingLine = dateText
    ? `<div style="display:flex;align-items:baseline;justify-content:space-between;gap:4mm;">${mode === 'fullWidth' ? `<span style="min-width:0;flex:1;">${primaryInline}</span>` : primaryInline}<span style="flex:none;font-family:${fontStack(t.bodyFont)};font-size:${size}px;color:${dateInk};font-weight:400;text-align:right;line-height:1.25;">${rightMeta}</span></div>`
    : mode === 'fullWidth' && secondary
      ? `<div style="min-width:0;">${primaryInline}</div>`
      : mainTitle;
  return `<div data-block="entry" style="width:${widthMm}mm;box-sizing:border-box;margin:0 0 ${sp(c, 2.6)}mm 0;break-inside:avoid;">` +
    `${headingLine}${mode === 'fullWidth' ? '' : secondaryHtml}${body}</div>`;
}

function paragraphBlockHtml(text, c, widthMm, blockKind, ink = null) {
  const t = c.typography;
  const col = c.colors;
  return `<div data-block="${blockKind}" style="width:${widthMm}mm;box-sizing:border-box;margin:0 0 ${sp(c, 2.4)}mm 0;font-family:${fontStack(t.bodyFont)};font-size:${pt(t.baseFontSizePt).toFixed(2)}px;line-height:${t.lineHeight};color:${ink ?? col.bodyText};">${richText(text)}</div>`;
}

function skillsBlockHtml(skills, c, widthMm, ink) {
  const t = c.typography;
  const size = pt(t.baseFontSizePt).toFixed(2);
  const textCol = ink ?? c.colors.bodyText;
  let inner;
  if (c.skillDisplay === 'comma-list') {
    inner = `<div style="font-family:${fontStack(t.bodyFont)};font-size:${size}px;line-height:${t.lineHeight};color:${textCol};">` + skills.map((s, i) =>
      `<span data-split-item="skill">${esc(s)}${i < skills.length - 1 ? ' · ' : ''}</span>`).join('') + `</div>`;
  } else if (c.skillDisplay === 'grid') {
    const configuredSkillCols = styleTokens(c).skillGridColumns ?? 2;
    const responsiveSkillCols = widthMm < 95 ? 1 : widthMm < 130 ? Math.min(configuredSkillCols, 2) : configuredSkillCols;
    inner = `<div style="display:grid;grid-template-columns:repeat(${responsiveSkillCols},1fr);gap:1mm 3mm;">` + skills.map((s) =>
      `<div data-split-item="skill" style="font-family:${fontStack(t.bodyFont)};font-size:${size}px;color:${textCol};">${esc(s)}</div>`).join('') + `</div>`;
  } else if (c.skillDisplay === 'bars') {
    inner = skills.map((s) =>
      `<div data-split-item="skill" style="padding-top:1.4mm;"><div style="font-family:${fontStack(t.bodyFont)};font-size:${size}px;color:${textCol};">${esc(s)}</div>` +
      `<div style="height:1.6mm;background:${ink ? 'rgba(255,255,255,0.25)' : c.colors.mutedText + '33'};border-radius:2px;margin-top:0.6mm;"><div style="width:78%;height:100%;background:${c.colors.accent};border-radius:2px;"></div></div></div>`).join('');
  } else if (c.skillDisplay === 'dots') {
    // stylistic proficiency dots — uniform fill level (no per-skill proficiency
    // data exists in the profile, so dots never fabricate differing levels)
    const dotRow = Array.from({ length: 5 }).map((_, i) =>
      `<span style="display:inline-block;width:1.7mm;height:1.7mm;border-radius:50%;margin-left:0.7mm;background:${i < 4 ? c.colors.accent : (ink ? 'rgba(255,255,255,0.25)' : c.colors.mutedText + '44')};"></span>`).join('');
    inner = skills.map((s) =>
      `<div data-split-item="skill" style="display:flex;align-items:center;justify-content:space-between;padding-top:1.2mm;"><span style="font-family:${fontStack(t.bodyFont)};font-size:${size}px;color:${textCol};">${esc(s)}</span><span style="white-space:nowrap;">${dotRow}</span></div>`).join('');
  } else {
    const solidBubble = styleTokens(c).skillBubbleStyle === 'solid';
    const bubbleBg = solidBubble ? c.colors.accent : (ink ? 'rgba(255,255,255,0.12)' : c.colors.accent + '0F');
    const bubbleInk = solidBubble ? luminanceInk(c.colors.accent) : textCol;
    inner = skills.map((s) =>
      `<span data-split-item="skill" style="display:inline-block;font-family:${fontStack(t.bodyFont)};font-size:${size}px;color:${bubbleInk};border:1px solid ${solidBubble ? c.colors.accent : (ink ? 'rgba(255,255,255,0.4)' : c.colors.accent + '55')};background:${bubbleBg};border-radius:999px;padding:0.6mm 2.6mm;margin:0 1.2mm 1.4mm 0;">${esc(s)}</span>`).join('');
  }
  return `<div data-block="skills" data-splittable="line-items" style="width:${widthMm}mm;box-sizing:border-box;margin:0 0 2.4mm 0;">${inner}</div>`;
}

function contactBlockHtml(parts, c, widthMm, ink) {
  const t = c.typography;
  const col = ink ?? c.colors.mutedText;
  const iconPx = Math.max(8, Math.round(pt(t.baseFontSizePt - 1.4)));
  return `<div data-block="contact" style="width:${widthMm}mm;box-sizing:border-box;margin:0 0 2mm 0;">` +
    parts.map((p) =>
      `<div style="display:flex;align-items:flex-start;gap:1.3mm;font-family:${fontStack(t.bodyFont)};font-size:${pt(t.baseFontSizePt - 0.4).toFixed(2)}px;line-height:1.5;color:${col};word-break:break-word;">` +
      `${styleTokens(c).contactDisplay === 'icon' || !styleTokens(c).contactDisplay ? `<span style="flex:none;margin-top:0.9mm;color:${col};">${contactIcon(p.kind, iconPx)}</span>` : ''}<span>${esc(p.text)}</span></div>`
    ).join('') + `</div>`;
}

function usablePhotoUrl(url) {
  if (typeof url !== 'string' || !url.trim()) return false;
  if (!/^data:/i.test(url)) return true;
  const comma = url.indexOf(',');
  if (comma < 0) return false;
  const header = url.slice(5, comma).toLowerCase();
  const parts = header.split(';').filter(Boolean);
  const mime = parts[0] ?? '';
  if (!mime.startsWith('image/')) return false;
  const payload = url.slice(comma + 1);
  const isBase64 = parts.includes('base64');
  if (mime === 'image/svg+xml') {
    try {
      const source = isBase64 ? atob(payload.replace(/\s/g, '')) : decodeURIComponent(payload);
      return /<svg[\s>]/i.test(source);
    } catch {
      return false;
    }
  }
  if (!isBase64 || !/^[A-Za-z0-9+/=\s]+$/.test(payload)) return false;
  let binary;
  try {
    binary = atob(payload.replace(/\s/g, ''));
  } catch {
    return false;
  }
  const byte = (i) => binary.charCodeAt(i);
  if (mime === 'image/png') return binary.length > 8 && byte(0) === 0x89 && byte(1) === 0x50 && byte(2) === 0x4e && byte(3) === 0x47;
  if (mime === 'image/jpeg' || mime === 'image/jpg') return binary.length > 3 && byte(0) === 0xff && byte(1) === 0xd8 && byte(2) === 0xff;
  if (mime === 'image/webp') return binary.length > 12 && binary.slice(0, 4) === 'RIFF' && binary.slice(8, 12) === 'WEBP';
  if (mime === 'image/gif') return binary.length > 6 && (binary.startsWith('GIF87a') || binary.startsWith('GIF89a'));
  return true;
}

function photoHtml(profile, c, sizeMm) {
  if (!c.showPhoto || !usablePhotoUrl(profile.photoUrl)) return '';
  const st = styleTokens(c);
  const scale = c.photoSize === 'large' ? 1.55 : c.photoSize === 'small' ? 0.75 : 1.2;
  const mm = (st.photoSizeMm ?? (sizeMm * scale)).toFixed(1);
  const shape = st.photoShape ?? c.photoShape;
  const radius = shape === 'circle' ? '50%' : shape === 'rounded' || shape === 'portrait' ? '1.2mm' : '0';
  const gray = c.photoGrayscale ? 'filter:grayscale(1);' : '';
  if (shape === 'portrait') {
    const longSide = (Number(mm) * 0.78).toFixed(1);
    const width = (Number(longSide) * 0.78).toFixed(1);
    return `<img src="${esc(profile.photoUrl)}" alt="" style="width:${width}mm;height:${longSide}mm;object-fit:cover;border-radius:${radius};display:block;${gray}" />`;
  }
  return `<img src="${esc(profile.photoUrl)}" alt="" style="width:${mm}mm;height:${mm}mm;object-fit:cover;border-radius:${radius};display:block;${gray}" />`;
}

/** full-width banner / centered / left-aligned header for single & two-column */
function headerBlockHtml(profile, c, widthMm) {
  const t = c.typography;
  const col = c.colors;
  const st = styleTokens(c);
  const nameSize = pt(st.nameFontPt ?? (t.baseFontSizePt + t.nameSizeOffsetPt)).toFixed(2);
  const jobTitleSize = pt(st.jobTitleFontPt ?? (t.baseFontSizePt + 1.2)).toFixed(2);
  const contactParts = contactPartsOf(profile, c);
  const banner = c.headerStyle === 'banner';
  const explicitBg = st.headerBg && st.headerBg !== 'transparent' ? st.headerBg : null;
  const bg = banner ? (explicitBg ?? col.primary) : 'transparent';
  const ink = banner
    ? (st.headerText ?? luminanceInk(bg))
    : (accentOn(c, 'name') ? accentTextColor(c) : col.bodyText);
  const sub = banner
    ? (st.headerSubtext ?? (ink === '#FFFFFF' ? 'rgba(255,255,255,0.85)' : 'rgba(15,23,42,0.72)'))
    : col.mutedText;
  const align = st.headerAlign === 'center' || c.headerStyle === 'centered' ? 'center' : 'left';
  const pad = banner ? `padding:10mm ${c.marginsMm.right}mm 9mm ${c.marginsMm.left}mm;` : 'padding:0 0 3mm 0;';
  const rule = !banner && st.headerShowRule === true ? `border-bottom:2.5px solid ${col.primary};` : '';
  const photo = photoHtml(profile, c, 30);
  const photoPos = st.headerPhotoPosition ?? 'right';
  const nameText = `<div style="font-family:${fontStack(st.nameFontFamily ?? t.headingFont)};font-size:${nameSize}px;font-weight:700;letter-spacing:-0.01em;line-height:1.08;color:${ink};overflow-wrap:anywhere;word-break:break-word;">${esc(profile.fullName ?? '')}</div>`;
  const headline = profile.headline
    ? `<div style="font-family:${fontStack(t.bodyFont)};font-size:${jobTitleSize}px;font-weight:${st.jobTitleStyle === 'italic' ? '500' : '600'};font-style:${st.jobTitleStyle === 'italic' ? 'italic' : 'normal'};color:${sub};margin-top:${st.jobTitlePosition === 'sameLine' ? '0' : '1mm'};">${esc(profile.headline)}</div>`
    : '';
  const titleLine = st.jobTitlePosition === 'sameLine' && profile.headline
    ? `<div style="display:flex;align-items:baseline;gap:3mm;flex-wrap:wrap;${align === 'center' ? 'justify-content:center;' : ''}">${nameText}${headline}</div>`
    : `${nameText}${headline}`;
  const contactLayout = st.contactArrangement === 'grid'
    ? 'display:grid;grid-template-columns:1fr 1fr;gap:1.1mm 4mm;'
    : st.contactArrangement === 'column'
      ? 'display:flex;flex-direction:column;gap:1mm;align-items:flex-start;'
      : `display:flex;flex-wrap:wrap;gap:0.7mm 3mm;${align === 'center' ? 'justify-content:center;' : ''}`;
  const contactMarker = (kind) => {
    const mode = st.contactDisplay ?? 'icon';
    if (mode === 'icon') return contactIcon(kind, Math.max(8, Math.round(pt(t.baseFontSizePt - 1.4))));
    if (mode === 'bullet') return '<span style="flex:none;">•</span>';
    if (mode === 'verticalBar') return '<span style="flex:none;opacity:0.65;">|</span>';
    return '';
  };
  const contact = `<div style="font-family:${fontStack(t.bodyFont)};font-size:${pt(t.baseFontSizePt - 0.4).toFixed(2)}px;color:${sub};margin-top:1.6mm;${contactLayout}">` +
    contactParts.map((p) =>
      `<span style="display:inline-flex;align-items:center;gap:1mm;max-width:100%;min-width:0;">${contactMarker(p.kind)}<span style="min-width:0;overflow-wrap:anywhere;word-break:break-word;">${esc(p.text)}</span></span>`
    ).join('') + `</div>`;
  const mergedProfile = st.mergeProfileWithHeader && !c.hiddenSections.includes('summary') && profile.summary
    ? `<div style="font-family:${fontStack(t.bodyFont)};font-size:${pt(t.baseFontSizePt).toFixed(2)}px;line-height:${t.lineHeight};color:${banner ? sub : col.bodyText};margin-top:2.4mm;">${richText(profile.summary)}</div>`
    : '';
  const textCol = `<div style="flex:1;min-width:0;text-align:${align};">${titleLine}${contact}${mergedProfile}</div>`;
  let inner;
  if (photo && photoPos === 'left') {
    inner = `<div style="display:flex;align-items:center;gap:5mm;"><div style="flex:none;">${photo}</div>${textCol}</div>`;
  } else if (photo && photoPos === 'center' && align === 'center') {
    inner = `<div style="display:flex;flex-direction:column;align-items:center;gap:3mm;"><div>${photo}</div>${textCol}</div>`;
  } else if (photo) {
    inner = `<div style="display:flex;align-items:center;gap:5mm;${align === 'center' ? 'justify-content:center;' : ''}">${textCol}<div style="flex:none;">${photo}</div></div>`;
  } else {
    inner = textCol;
  }
  return `<div data-block="header" style="width:${widthMm}mm;box-sizing:border-box;background:${bg};${pad}${rule}margin:0 0 3mm 0;text-align:${align};">${inner}</div>`;
}

function contactPartsOf(profile, c = null) {
  const parts = [
    ['email', profile.email], ['phone', profile.phone], ['location', profile.location],
    ['linkedin', profile.linkedInUrl], ['github', profile.githubUrl], ['web', profile.portfolioUrl],
  ].filter(([, v]) => Boolean(v)).map(([kind, text]) => ({ kind, text }));
  const order = c ? styleTokens(c).contactOrder : null;
  if (!Array.isArray(order) || !order.length) return parts;
  const rank = new Map(order.map((kind, i) => [kind, i]));
  return [...parts].sort((a, b) => (rank.get(a.kind) ?? order.length + parts.indexOf(a)) - (rank.get(b.kind) ?? order.length + parts.indexOf(b)));
}

function languageLevelScore(levelText) {
  const text = String(levelText ?? '').trim().toLowerCase();
  if (!text) return null;
  const scoreOf = (token) => {
    const normalized = token.trim().toLowerCase().replace(/\s+/g, ' ');
    if (normalized === 'native' || normalized === 'c2' || normalized === 'fluent') return 5;
    if (normalized === 'advanced' || normalized === 'c1') return 4;
    if (normalized === 'conversational' || normalized === 'intermediate' || normalized === 'b2' || normalized === 'b1') return 3;
    if (normalized === 'basic' || normalized === 'a1' || normalized === 'a2' || normalized === 'beginner') return 2;
    return null;
  };
  const direct = scoreOf(text);
  if (direct != null) return direct;
  if (!/[\/,;|-]/.test(text)) return null;
  const parts = text.split(/[\/,;|-]+/).map((part) => part.trim()).filter(Boolean);
  if (!parts.length || parts.some((part) => scoreOf(part) == null)) return null;
  const scores = new Set(parts.map(scoreOf));
  return scores.size === 1 ? [...scores][0] : null;
}

function languageLevelDots(levelText, ink) {
  const score = languageLevelScore(levelText);
  if (score == null) return '';
  return `<span style="display:inline-flex;gap:1mm;align-items:center;margin-left:auto;">` + Array.from({ length: 5 }, (_, i) =>
    `<span style="width:1.35mm;height:1.35mm;border-radius:50%;background:${i < score ? ink : ink + '33'};"></span>`
  ).join('') + `</span>`;
}

function simpleDisplayBlockHtml(extra, key, profile, c, widthMm, ink = null) {
  const st = styleTokens(c);
  const items = extra.items ?? [];
  if (!items.length) return '';
  const bodyInk = ink ?? c.colors.bodyText;
  const muted = ink ?? c.colors.mutedText;
  const prefix = key === 'language' ? 'language' : key === 'certificate' ? 'certificate' : 'interest';
  const mode = st[`${prefix}DisplayMode`] ?? 'grid';
  const configuredCols = st[`${prefix}GridColumns`] ?? 2;
  const cols = widthMm < 70 ? 1 : widthMm < 115 ? Math.min(configuredCols, 2) : configuredCols;
  const fontSize = pt(c.typography.baseFontSizePt).toFixed(2);
  const subSize = pt(c.typography.baseFontSizePt - 0.3).toFixed(2);
  const separatorMode = st[`${prefix}SubinfoSeparator`] ?? 'dash';
  const joinSubinfo = (heading, subheading) => {
    if (!subheading) return heading;
    if (separatorMode === 'colon') return `${heading}: ${subheading}`;
    if (separatorMode === 'bracket') return `${heading} (${subheading})`;
    return `${heading} — ${subheading}`;
  };
  const detailOf = (it) => [it.subheading, it.date, it.description].filter(Boolean).join(' — ');
  const textOf = (it) => [joinSubinfo(it.heading ?? '', it.subheading ?? ''), it.date, it.description].filter(Boolean).join(' — ');
  if (mode === 'text') {
    const sep = key === 'interest' ? (st.interestTextSeparator ?? ', ') : ' • ';
    return `<div data-block="${key}" style="width:${widthMm}mm;box-sizing:border-box;margin:0 0 ${sp(c, 3.2)}mm 0;font-family:${fontStack(c.typography.bodyFont)};font-size:${fontSize}px;line-height:${c.typography.lineHeight};color:${bodyInk};overflow-wrap:anywhere;">${esc(items.map(textOf).join(sep))}</div>`;
  }
  const cell = (it) => {
    const title = esc(it.heading ?? '');
    const detail = esc(detailOf(it));
    if (mode === 'level') {
      const subheadingLevel = String(it.subheading ?? '').trim();
      const descriptionLevel = String(it.description ?? '').trim();
      const scoredLevel = subheadingLevel || descriptionLevel;
      const dots = languageLevelDots(scoredLevel, bodyInk);
      const customText = subheadingLevel || descriptionLevel;
      const customLevel = !dots && customText
        ? `<span style="margin-left:auto;color:${muted};font-size:${subSize}px;">${esc(customText)}</span>`
        : '';
      const dateHtml = it.date ? `<span style="color:${muted};font-size:${subSize}px;">${esc(it.date)}</span>` : '';
      return `<div data-split-item style="display:flex;align-items:center;gap:2mm;min-width:0;padding:0.7mm 0;font-family:${fontStack(c.typography.bodyFont)};font-size:${fontSize}px;line-height:${c.typography.lineHeight};color:${bodyInk};"><span style="font-weight:600;min-width:0;overflow-wrap:anywhere;">${title}</span>${dateHtml}${dots}${customLevel}</div>`;
    }
    return `<div data-split-item style="min-width:0;padding:0.55mm 0;font-family:${fontStack(c.typography.bodyFont)};font-size:${fontSize}px;line-height:${c.typography.lineHeight};color:${bodyInk};overflow-wrap:anywhere;"><span style="color:${muted};">•</span> <span style="font-weight:600;">${title}</span>${detail ? `<div style="font-size:${subSize}px;color:${muted};margin-left:2.2mm;">${detail}</div>` : ''}</div>`;
  };
  return `<div data-block="${key}" style="width:${widthMm}mm;box-sizing:border-box;margin:0 0 ${sp(c, 3.2)}mm 0;display:grid;grid-template-columns:repeat(${cols},1fr);gap:0.5mm 4mm;">${items.map(cell).join('')}</div>`;
}

/* ------------------------------------------------------------------ */
/* section assembly                                                    */
/* ------------------------------------------------------------------ */

const SECTION_TITLES = {
  summary: 'Summary', experience: 'Experience', skills: 'Skills', education: 'Education',
  projects: 'Projects', certificates: 'Certifications', languages: 'Languages', awards: 'Awards',
  interests: 'Interests', courses: 'Courses', publications: 'Publications', references: 'References',
};

function sectionBlocks(key, profile, c, widthMm, zone = 'main') {
  if (c.hiddenSections.includes(key)) return [];
  const blocks = [];
  const title = SECTION_TITLES[key] ?? key;
  const isSide = zone === 'side';
  const ink = isSide ? c.colors.sidebarText : null;
  if (key === 'summary' && profile.summary) {
    blocks.push(headingBlockHtml(title, c, widthMm, key, zone));
    blocks.push(paragraphBlockHtml(profile.summary, c, widthMm, 'para', ink));
  } else if (key === 'experience' && (profile.experience ?? []).some((e) => !e.excluded)) {
    blocks.push(headingBlockHtml(title, c, widthMm, key, zone));
    for (const e of profile.experience) {
      if (!e.excluded) blocks.push(entryBlockHtml(e, c, widthMm, 'exp', ink));
    }
  } else if (key === 'skills' && (profile.skills ?? []).length) {
    blocks.push(headingBlockHtml(title, c, widthMm, key, zone));
    blocks.push(skillsBlockHtml(profile.skills, c, widthMm, ink));
  } else if (key === 'education' && profile.education) {
    blocks.push(headingBlockHtml(title, c, widthMm, key, zone));
    blocks.push(paragraphBlockHtml(profile.education, c, widthMm, 'para', ink));
  } else {
    const extra = (profile.extraSections ?? []).find((s) => s.key === key);
    if (extra && (extra.items ?? []).some((it) => !it.excluded)) {
      blocks.push(headingBlockHtml(extra.title ?? title, c, widthMm, key, zone));
      if (['languages', 'certificates', 'interests'].includes(key)) {
        const singular = key === 'languages' ? 'language' : key === 'certificates' ? 'certificate' : 'interest';
        blocks.push(simpleDisplayBlockHtml(extra, singular, profile, c, widthMm, ink));
      } else {
        for (const it of extra.items) {
          if (!it.excluded) blocks.push(entryBlockHtml(it, c, widthMm, 'extra', ink));
        }
      }
    }
  }
  return blocks;
}

/** FlowCV mixed layouts are full-width flows with localized side-by-side
 * section zones. The zone is one atomic row; references use it for short
 * bottom sections such as languages/certificates, so independent multi-page
 * column packing is unnecessary there. */
function mixedColumnsBlockHtml(leftKeys, rightKeys, profile, c, widthMm) {
  const gapMm = 5;
  const colWidth = Math.round(((widthMm - gapMm) / 2) * 10) / 10;
  const render = (keys) => keys.map((key) => sectionBlocks(key, profile, c, colWidth, 'main').join('')).join('');
  return `<div data-block="mixed-columns" style="width:${widthMm}mm;box-sizing:border-box;display:flex;gap:${gapMm}mm;align-items:flex-start;margin:0 0 ${sp(c, 2)}mm 0;">` +
    `<div style="width:${colWidth}mm;min-width:0;">${render(leftKeys)}</div>` +
    `<div style="width:${colWidth}mm;min-width:0;">${render(rightKeys)}</div>` +
    `</div>`;
}

/** rail-column blocks: split sidebars own identity/contact; top two-column
 * layouts use the rail as a plain measured content column. Section assignment
 * comes from styleTokens so each template reproduces its measured reference. */
function sidebarBlocks(profile, c, widthMm) {
  const st = styleTokens(c);
  const isSplitSidebar = c.layout === 'sidebar-left' || c.layout === 'sidebar-right';
  const ink = isSplitSidebar && c.sidebarFill === 'accent' ? c.colors.sidebarText : null;
  const blocks = [];
  const t = c.typography;
  const col = ink ?? c.colors.primary;
  const zone = isSplitSidebar ? 'side' : 'main';
  if (isSplitSidebar) {
    const nameSize = pt(st.nameFontPt ?? (t.baseFontSizePt + t.nameSizeOffsetPt)).toFixed(2);
    const jobTitleSize = pt(st.jobTitleFontPt ?? (t.baseFontSizePt + 1)).toFixed(2);
    const sub = ink ? 'rgba(255,255,255,0.84)' : c.colors.mutedText;
    if (profile.fullName || profile.headline) {
      blocks.push(
        `<div data-block="sidebar-header" style="width:${widthMm}mm;box-sizing:border-box;margin:0 0 3mm 0;">` +
        `<div style="font-family:${fontStack(st.nameFontFamily ?? t.headingFont)};font-size:${nameSize}px;font-weight:700;line-height:1.08;color:${col};overflow-wrap:anywhere;word-break:break-word;">${esc(profile.fullName ?? '')}</div>` +
        (profile.headline ? `<div style="font-family:${fontStack(t.bodyFont)};font-size:${jobTitleSize}px;font-weight:500;line-height:1.25;color:${sub};margin-top:1.2mm;">${esc(profile.headline)}</div>` : '') +
        `</div>`,
      );
    }
    const photo = photoHtml(profile, c, 30);
    if (photo) {
      blocks.push(`<div data-block="photo" style="width:${widthMm}mm;box-sizing:border-box;margin:0 0 4mm 0;text-align:center;">${photo.replace('display:block', 'display:inline-block')}</div>`);
    }
    const parts = contactPartsOf(profile, c);
    if (parts.length) blocks.push(contactBlockHtml(parts, c, widthMm, ink ?? c.colors.mutedText));
  }

  const assigned = Array.isArray(st.railSections) && st.railSections.length
    ? st.railSections
    : ['skills', 'education'];
  const seen = new Set();
  for (const key of assigned) {
    if (st.mergeProfileWithHeader && key === 'summary') continue;
    if (seen.has(key)) continue;
    seen.add(key);
    blocks.push(...sectionBlocks(key, profile, c, widthMm, zone));
  }
  return blocks;
}

/* ------------------------------------------------------------------ */
/* document assembly                                                   */
/* ------------------------------------------------------------------ */

/**
 * Build the measurement payload: ordered main-flow blocks + sidebar blocks,
 * each carrying data-block/data-col markers, plus the layout constants the
 * bootstrap packer needs. Everything is inline-styled.
 */
export function buildMeasurePayload(profile, c) {
  const main = [];
  const side = [];
  const st = styleTokens(c);
  const isSidebar = c.layout === 'sidebar-left' || c.layout === 'sidebar-right';
  const isTwoCol = c.layout === 'two-column';
  const dims = pageDims(c);
  const contentWidth = Math.round((dims.widthMm - c.marginsMm.left - c.marginsMm.right) * 10) / 10;
  // Multi-column references are full-bleed compositions: column percentages are
  // physical page proportions, not proportions inside the margin box. Subtract
  // the exact internal padding geometry the packer uses below so measurement
  // and paint agree.
  const twoColGapMm = 5;
  const mainWidthMm = !isSidebar && !isTwoCol
    ? contentWidth
    : isTwoCol
      ? Math.round(((dims.widthMm * c.columnSplit[1]) / 100 - twoColGapMm / 2 - c.marginsMm.right) * 10) / 10
      : Math.round(((dims.widthMm * c.columnSplit[1]) / 100 - c.marginsMm.left - c.marginsMm.right) * 10) / 10;
  const sideWidthMm = !isSidebar && !isTwoCol
    ? contentWidth
    : isTwoCol
      ? Math.round(((dims.widthMm * c.columnSplit[0]) / 100 - c.marginsMm.left - twoColGapMm / 2) * 10) / 10
      : Math.round(((dims.widthMm * c.columnSplit[0]) / 100 - c.marginsMm.left - c.marginsMm.right) * 10) / 10;

  if (c.layout === 'single') main.push(headerBlockHtml(profile, c, c.headerStyle === 'banner' ? dims.widthMm : contentWidth));
  if (isTwoCol) main.push(headerBlockHtml(profile, c, c.headerStyle === 'banner' ? dims.widthMm : contentWidth)); // masthead measures at its true rendered width

  if (c.layout === 'single' && Array.isArray(st.mixSequence) && st.mixSequence.length) {
    for (const item of st.mixSequence) {
      if (item.type === 'full') {
        if (!(st.mergeProfileWithHeader && item.section === 'summary')) {
          main.push(...sectionBlocks(item.section, profile, c, mainWidthMm, 'main'));
        }
      } else if (item.type === 'columns') {
        const left = st.mergeProfileWithHeader ? item.left.filter((k) => k !== 'summary') : item.left;
        const right = st.mergeProfileWithHeader ? item.right.filter((k) => k !== 'summary') : item.right;
        if (left.length || right.length) main.push(mixedColumnsBlockHtml(left, right, profile, c, mainWidthMm));
      }
    }
    const sequenced = new Set();
    for (const item of st.mixSequence) {
      if (item.type === 'full') sequenced.add(item.section);
      if (item.type === 'columns') for (const key of [...item.left, ...item.right]) sequenced.add(key);
    }
    for (const key of c.sectionOrder) {
      if (!sequenced.has(key) && !(st.mergeProfileWithHeader && key === 'summary')) {
        main.push(...sectionBlocks(key, profile, c, mainWidthMm, 'main'));
      }
    }
    return { main, side, contentWidth, mainWidthMm, sideWidthMm };
  }
  if (isSidebar || isTwoCol) side.push(...sidebarBlocks(profile, c, sideWidthMm));

  const exactMain = Array.isArray(st.mainSections) && st.mainSections.length ? st.mainSections : null;
  const assignedRail = new Set(Array.isArray(st.railSections) ? st.railSections : []);
  const fallbackMain = c.sectionOrder.filter((k) => {
    if (!(isSidebar || isTwoCol)) return true;
    if (assignedRail.has(k)) return false;
    return !(side.length && ['skills', 'education'].includes(k));
  });
  const flowOrder = (exactMain
    ? [...exactMain, ...fallbackMain.filter((k) => !exactMain.includes(k))]
    : fallbackMain
  ).filter((k) => !(st.mergeProfileWithHeader && k === 'summary'));
  const seen = new Set();
  for (const key of flowOrder) {
    if (seen.has(key)) continue;
    seen.add(key);
    if ((isSidebar || isTwoCol) && assignedRail.has(key)) continue;
    main.push(...sectionBlocks(key, profile, c, mainWidthMm, 'main'));
  }

  return { main, side, contentWidth, mainWidthMm, sideWidthMm };
}

/** the bootstrap packer — stringified into the document so client print,
 *  preview iframe and server-side Chromium run byte-identical logic */
export const PACKER_SOURCE = `
function bootResumePacker() {
  var measureRoot = document.getElementById('measure-root');
  var pagesRoot = document.getElementById('pages');
  if (!measureRoot || !pagesRoot) return;
  var cfg = JSON.parse(document.getElementById('resume-layout-config').textContent);

  function escHtml(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function measure(el) {
    // border-box height PLUS vertical margins — getBoundingClientRect alone
    // excludes margins, which silently undercounts every block by ~10px and
    // overflows the page (the first smoke-test bug this packer caught)
    var cs = window.getComputedStyle(el);
    return el.getBoundingClientRect().height + (parseFloat(cs.marginTop) || 0) + (parseFloat(cs.marginBottom) || 0);
  }

  function pack() {
    // reference page shell: measuring it yields the exact px height of one
    // page in this browser — no hardcoded conversion anywhere. dimensions
    // come from the embedded config so A4 and US-Letter share this logic.
    var pageW = cfg.widthMm || 210;
    var pageH = cfg.heightMm || 297;
    var ref = document.createElement('div');
    ref.style.cssText = 'position:absolute;left:-10000px;top:0;width:' + pageW + 'mm;height:' + pageH + 'mm;visibility:hidden;';
    document.body.appendChild(ref);
    var pagePxH = ref.getBoundingClientRect().height;
    document.body.removeChild(ref);

    var marginPx = pagePxH * (cfg.marginsMm.top + cfg.marginsMm.bottom) / pageH;
    var usableH = pagePxH - marginPx - 2; // 2px rounding guard

    var breaksBefore = cfg.pageBreakBefore || [];

    // Oversized splittable blocks (notably long skill inventories) are divided
    // into visual line slices BEFORE packing. Without this a single atomic
    // block taller than one page would be clipped by the fixed physical sheet.
    function lineSlices(el) {
      var children = Array.prototype.slice.call(el.querySelectorAll('[data-split-item]'));
      if (children.length < 2) return [el];
      var rows = [];
      children.forEach(function (child) {
        var top = child.getBoundingClientRect().top;
        var row = null;
        for (var r = 0; r < rows.length; r++) {
          if (Math.abs(rows[r].top - top) < 2) { row = rows[r]; break; }
        }
        if (!row) { row = { top: top, items: [] }; rows.push(row); }
        row.items.push(child);
      });
      rows.sort(function (a, b) { return a.top - b.top; });
      if (rows.length < 2) return [el];
      return rows.map(function (row, rowIndex) {
        var clone = el.cloneNode(false);
        clone.removeAttribute('data-splittable');
        var parent = row.items[0].parentElement;
        if (parent && parent !== el) {
          var wrap = parent.cloneNode(false);
          wrap.innerHTML = row.items.map(function (child) { return child.outerHTML; }).join('');
          clone.appendChild(wrap);
        } else {
          clone.innerHTML = row.items.map(function (child) { return child.outerHTML; }).join('');
        }
        if (rowIndex < rows.length - 1) clone.style.marginBottom = '0mm';
        return clone;
      });
    }

    function expandItems(blockEls) {
      var out = [];
      blockEls.forEach(function (el) {
        var base = { kind: el.getAttribute('data-block'), section: el.getAttribute('data-section') };
        var h = measure(el);
        if (h <= usableH || el.getAttribute('data-splittable') !== 'line-items') {
          out.push({ html: el.outerHTML, h: h, kind: base.kind, section: base.section });
          return;
        }
        var pieces = lineSlices(el);
        if (pieces.length < 2) {
          out.push({ html: el.outerHTML, h: h, kind: base.kind, section: base.section });
          return;
        }
        pieces.forEach(function (piece) {
          measureRoot.appendChild(piece);
          out.push({ html: piece.outerHTML, h: measure(piece), kind: base.kind, section: base.section });
        });
        if (el.parentNode) el.parentNode.removeChild(el);
      });
      return out;
    }

    var mainBlocks = Array.prototype.slice.call(measureRoot.querySelectorAll('[data-col="main"]'));
    var items = expandItems(mainBlocks);

    // editorial masthead geometry: for the two-column family the header block
    // is measured at full content width — it is the page-spanning masthead and
    // must render ABOVE the column grid on page 1, never squeezed inside the
    // narrow main column (the bug that made editorial look like plain text)
    var mastheadHtml = '';
    var mastheadH = 0;
    if ((cfg.layout === 'two-column' || (cfg.layout === 'single' && cfg.headerStyle === 'banner')) && items.length && items[0].kind === 'header') {
      mastheadHtml = items[0].html;
      mastheadH = items[0].h;
      items = items.slice(1);
    }

    function packColumn(inputItems, firstPageOffset) {
      var packed = [];
      var cur = [];
      var curH = firstPageOffset || 0;
      var pendingHeading = null;
      function flush() { packed.push(cur); cur = []; curH = 0; }
      for (var i = 0; i < inputItems.length; i++) {
        var it = inputItems[i];
        if (it.kind === 'heading') {
          // manual page break: this section starts on a fresh sheet
          if (it.section && breaksBefore.indexOf(it.section) !== -1 && (cur.length || curH > 0)) flush();
          pendingHeading = it; continue;
        }
        var needH = it.h + (pendingHeading ? pendingHeading.h : 0);
        if (curH > 0 && curH + needH > usableH) flush();
        if (pendingHeading) {
          cur.push(pendingHeading.html);
          curH += pendingHeading.h;
          pendingHeading = null;
        }
        cur.push(it.html);
        curH += it.h;
      }
      if (pendingHeading) cur.push(pendingHeading.html);
      if (cur.length || !packed.length) flush();

      // orphan-heading guard: a heading must never be the last block on a page
      for (var p = 0; p < packed.length - 1; p++) {
        var pg = packed[p];
        if (pg.length && pg[pg.length - 1].indexOf('data-block="heading"') !== -1) {
          packed[p + 1].unshift(pg.pop());
        }
      }
      return packed;
    }

    var pages = packColumn(items, mastheadH);

    // Sidebar content is an independent column flow, not page-one-only chrome:
    // contact/skills/education continue onto later sheets while the colored
    // sidebar shell remains behind them. The first two-column page reserves
    // the same masthead height as the main column; later pages use full height.
    var sideBlocks = Array.prototype.slice.call(measureRoot.querySelectorAll('[data-col="side"]'));
    var sideItems = expandItems(sideBlocks);
    var sidePages = sideItems.length ? packColumn(sideItems, cfg.layout === 'two-column' ? mastheadH : 0) : [];
    var pageCount = Math.max(pages.length, sidePages.length, 1);
    while (pages.length < pageCount) pages.push([]);
    while (sidePages.length < pageCount) sidePages.push([]);

    pagesRoot.innerHTML = '';

    // footer — absolutely positioned inside the bottom margin zone of every
    // page, so it never disturbs pagination. slots: left = name, center =
    // custom text, right = Page N of M.
    function footerHtml(pageNum) {
      var f = cfg.footer || {};
      if (!f.show) return '';
      var cellStyle = 'font-family:' + (cfg.footerFont || 'inherit') + ';font-size:' + (cfg.footerFontSizePx || 9) + 'px;color:' + (cfg.footerColor || '#6B7280') + ';';
      var left = f.includeName && cfg.fullName ? escHtml(cfg.fullName) : '';
      var center = f.text ? escHtml(f.text) : '';
      var right = f.pageNumbers ? (pageCount > 1 ? 'Page ' + pageNum + ' of ' + pageCount : 'Page ' + pageNum) : '';
      if (!left && !center && !right) return '';
      return '<div style="position:absolute;left:' + cfg.marginsMm.left + 'mm;right:' + cfg.marginsMm.right + 'mm;bottom:5mm;display:flex;justify-content:space-between;align-items:center;pointer-events:none;">' +
        '<span style="' + cellStyle + 'width:33%;text-align:left;">' + left + '</span>' +
        '<span style="' + cellStyle + 'width:34%;text-align:center;">' + center + '</span>' +
        '<span style="' + cellStyle + 'width:33%;text-align:right;">' + right + '</span></div>';
    }

    // decorative edge band — sits in the margin zone, never affects layout
    var band = cfg.edgeBand && cfg.edgeBand !== 'none'
      ? '<div style="position:absolute;top:0;bottom:0;' + (cfg.edgeBand === 'right' ? 'right' : 'left') + ':0;width:7mm;background:' + (cfg.edgeBandColor || '#111827') + ';"></div>'
      : '';

    function decorativeFrameHtml() {
      var kind = cfg.decorativeBorder || 'none';
      var color = cfg.decorativeBorderColor || cfg.accentColor || '#111827';
      if (kind === 'neon-frame') {
        return '<div style="position:absolute;inset:3mm;border:1.1mm solid ' + color + ';pointer-events:none;box-sizing:border-box;"></div>';
      }
      if (kind === 'vivid-frame') {
        return '<div style="position:absolute;inset:0;pointer-events:none;background:' +
          'linear-gradient(90deg,' + color + ' 0 4mm,transparent 4mm calc(100% - 4mm),' + color + ' calc(100% - 4mm)),' +
          'linear-gradient(0deg,' + color + ' 0 4mm,transparent 4mm calc(100% - 4mm),' + color + ' calc(100% - 4mm));"></div>' +
          '<div style="position:absolute;left:0;right:0;bottom:0;height:24mm;background:#123247;clip-path:polygon(0 38%,38% 0,100% 22%,100% 100%,0 100%);pointer-events:none;"></div>' +
          '<div style="position:absolute;left:0;right:0;bottom:0;height:4mm;background:#123247;pointer-events:none;"></div>';
      }
      if (kind === 'botanical-left') {
        return '<div style="position:absolute;top:0;bottom:0;left:0;width:11mm;background:' + color + ';pointer-events:none;"></div>' +
          '<div style="position:absolute;top:0;bottom:0;left:0;width:15mm;pointer-events:none;opacity:0.38;background:' +
          'radial-gradient(ellipse 7mm 12mm at 4mm 10%,#617c68 0 45%,transparent 48%),' +
          'radial-gradient(ellipse 6mm 13mm at 8mm 30%,#234236 0 45%,transparent 48%),' +
          'radial-gradient(ellipse 7mm 12mm at 3mm 52%,#617c68 0 45%,transparent 48%),' +
          'radial-gradient(ellipse 6mm 13mm at 8mm 76%,#234236 0 45%,transparent 48%),' +
          'radial-gradient(ellipse 7mm 12mm at 4mm 96%,#617c68 0 45%,transparent 48%);"></div>';
      }
      if (kind === 'botanical-full') {
        var leaf = function (x, y, w, h, rot, tone, opacity) {
          var pieces = '';
          for (var i = 0; i < 18; i++) {
            var lx = ((i % 6) / 6) * Math.max(1, w - 9) + ((i * 7) % 5);
            var ly = (Math.floor(i / 6) / 3) * Math.max(1, h - 15) + ((i * 5) % 7);
            var lw = 4.5 + (i % 3);
            var lh = 9 + ((i * 2) % 7);
            var lr = -42 + ((i * 31) % 84);
            var leafTone = i % 3 === 0 ? '#203f2e' : tone;
            pieces += '<span style="position:absolute;left:' + lx.toFixed(1) + 'mm;top:' + ly.toFixed(1) + 'mm;width:' + lw.toFixed(1) + 'mm;height:' + lh.toFixed(1) + 'mm;border-radius:72% 0 72% 0;transform:rotate(' + lr + 'deg);background:linear-gradient(115deg,' + leafTone + ' 0 48%,#4f7356 50%,' + leafTone + ' 52% 100%);"></span>';
          }
          return '<div style="position:absolute;left:' + x + 'mm;top:' + y + 'mm;width:' + w + 'mm;height:' + h + 'mm;transform:rotate(' + rot + 'deg);opacity:' + opacity + ';pointer-events:none;">' + pieces + '</div>';
        };
        return '<div style="position:absolute;inset:0;background:#18291f;pointer-events:none;"></div>' +
          '<div style="position:absolute;inset:0;opacity:0.22;background:' +
          'radial-gradient(ellipse at 10% 8%,#31543f 0 9%,transparent 10%),radial-gradient(ellipse at 27% 4%,#234733 0 8%,transparent 9%),' +
          'radial-gradient(ellipse at 88% 8%,#31543f 0 9%,transparent 10%),radial-gradient(ellipse at 74% 2%,#234733 0 8%,transparent 9%),' +
          'radial-gradient(ellipse at 8% 92%,#31543f 0 9%,transparent 10%),radial-gradient(ellipse at 28% 98%,#234733 0 8%,transparent 9%),' +
          'radial-gradient(ellipse at 86% 94%,#31543f 0 10%,transparent 11%),radial-gradient(ellipse at 68% 98%,#234733 0 8%,transparent 9%);pointer-events:none;"></div>' +
          leaf(0, 0, 56, 38, -18, '#355c43', 0.58) + leaf(134, 0, 60, 40, 16, '#355c43', 0.58) +
          leaf(0, 248, 60, 42, 14, '#355c43', 0.58) + leaf(132, 245, 62, 42, -16, '#355c43', 0.58);
      }
      if (kind === 'botanical-corners') {
        return '<div style="position:absolute;inset:7mm;border:0.3mm solid rgba(70,90,75,0.16);pointer-events:none;"></div>' +
          '<div style="position:absolute;top:0;left:0;width:30mm;height:24mm;pointer-events:none;opacity:0.42;background:radial-gradient(ellipse 11mm 20mm at 18mm 17mm,#7b967d 0 35%,transparent 38%),radial-gradient(ellipse 8mm 18mm at 8mm 9mm,#425c47 0 35%,transparent 38%);transform:rotate(-24deg);"></div>' +
          '<div style="position:absolute;top:0;right:0;width:28mm;height:23mm;pointer-events:none;opacity:0.35;background:radial-gradient(ellipse 10mm 19mm at 15mm 16mm,#7b967d 0 35%,transparent 38%);transform:rotate(28deg);"></div>';
      }
      if (kind === 'simple-frame') {
        return '<div style="position:absolute;inset:4mm;border:0.7mm solid ' + color + ';pointer-events:none;box-sizing:border-box;"></div>';
      }
      return '';
    }
    var decorativeFrame = decorativeFrameHtml();

    for (var n = 0; n < pageCount; n++) {
      var pg = document.createElement('div');
      pg.className = 'resumePage';
      pg.setAttribute('data-page', String(n + 1));
      var content = pages[n].join('');
      var foot = footerHtml(n + 1);
      if (cfg.layout === 'single') {
        var singleMasthead = n === 0 && cfg.headerStyle === 'banner' ? mastheadHtml : '';
        pg.innerHTML = band + decorativeFrame + singleMasthead + '<div style="position:relative;z-index:1;padding:' + (n === 0 && cfg.headerStyle === 'banner' ? 4 : cfg.marginsMm.top) + 'mm ' + cfg.marginsMm.right + 'mm ' + cfg.marginsMm.bottom + 'mm ' + cfg.marginsMm.left + 'mm;box-sizing:border-box;">' + content + '</div>' + foot;
      } else {
        var sideFirst = cfg.layout !== 'sidebar-right';
        var isMastheadColumns = cfg.layout === 'two-column';
        var colGap = 5;
        var topPad = n === 0 && isMastheadColumns ? 3 : cfg.marginsMm.top;
        // Split sidebars are full-bleed colored rails. Top masthead columns are
        // plain content columns inside the measured page margins. Both need
        // their own padding geometry; conflating them is what made replicas look
        // like generic sidebar templates.
        var sidePad = isMastheadColumns
          ? topPad + 'mm ' + (colGap / 2) + 'mm 6mm ' + cfg.marginsMm.left + 'mm'
          : cfg.marginsMm.top + 'mm ' + cfg.marginsMm.right + 'mm 8mm ' + cfg.marginsMm.left + 'mm';
        var mainPad = isMastheadColumns
          ? topPad + 'mm ' + cfg.marginsMm.right + 'mm 0 ' + (colGap / 2) + 'mm'
          : cfg.marginsMm.top + 'mm ' + cfg.marginsMm.right + 'mm 8mm ' + cfg.marginsMm.left + 'mm';
        if (isMastheadColumns && cfg.edgeBand === 'left') {
          sidePad = topPad + 'mm ' + (colGap / 2) + 'mm 6mm ' + (cfg.marginsMm.left + 7) + 'mm';
        }
        if (isMastheadColumns && cfg.edgeBand === 'right') {
          mainPad = topPad + 'mm ' + (cfg.marginsMm.right + 7) + 'mm 0 ' + (colGap / 2) + 'mm';
        }
        var sideShell = isMastheadColumns ? '' : 'min-height:' + pageH + 'mm;';
        var sideCol = '<div style="width:' + cfg.columnSplit[0] + '%;box-sizing:border-box;background:' + cfg.sidebarBg + ';color:' + cfg.sidebarText + ';padding:' + sidePad + ';' + sideShell + '">' + (sidePages[n] || []).join('') + '</div>';
        var mainCol = '<div style="width:' + cfg.columnSplit[1] + '%;box-sizing:border-box;padding:' + mainPad + ';">' + content + '</div>';
        var masthead = '';
        if (n === 0 && isMastheadColumns) {
          masthead = cfg.headerStyle === 'banner'
            ? mastheadHtml
            : '<div style="padding:0 ' + cfg.marginsMm.right + 'mm 0 ' + cfg.marginsMm.left + 'mm;box-sizing:border-box;">' + mastheadHtml + '</div>';
        }
        var cols = '<div style="display:flex;flex-direction:row;align-items:stretch;">' + (sideFirst ? sideCol + mainCol : mainCol + sideCol) + '</div>';
        pg.innerHTML = band + decorativeFrame + '<div style="padding:0;box-sizing:border-box;">' + masthead + cols + '</div>' + foot;
      }
      pagesRoot.appendChild(pg);
    }
    // the measurement root has done its job — remove it entirely. leaving a
    // tall absolutely-positioned subtree in the document leaks extra blank
    // pages into print/PDF pagination (the parity bug this line prevents)
    if (measureRoot.parentNode) measureRoot.parentNode.removeChild(measureRoot);

    document.title = 'resume-' + pageCount + '-pages';
    document.body.setAttribute('data-page-count', String(pageCount));
    window.__resumePageCount = pageCount;
  }

  var packed = false;
  function packOnce() {
    if (packed) return;
    packed = true;
    pack();
  }
  if (document.fonts && document.fonts.ready) {
    var fontFallback = setTimeout(function () {
      // If font loading stalls, freeze the fallback metrics before measuring.
      // Otherwise a late font swap can invalidate the already-computed page
      // breaks and clip text inside fixed-height sheets.
      if (!document.getElementById('resume-font-fallback')) {
        var fallbackStyle = document.createElement('style');
        fallbackStyle.id = 'resume-font-fallback';
        fallbackStyle.textContent = '#measure-root, #measure-root *, #pages, #pages * { font-family: Arial, Helvetica, sans-serif !important; }';
        document.head.appendChild(fallbackStyle);
      }
      packOnce();
    }, 1200);
    document.fonts.ready.then(function () {
      clearTimeout(fontFallback);
      requestAnimationFrame(packOnce);
    }).catch(packOnce);
  } else {
    packOnce();
  }
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootResumePacker);
else bootResumePacker();
`;

export function sidebarBackgroundFor(c) {
  const hasRail = c.layout.startsWith('sidebar') || c.layout === 'two-column';
  if (!hasRail) return 'transparent';
  // Measured masthead/two-column replicas use the rail as a plain content
  // column. The strong color belongs to the masthead, not a full-height rail.
  if (c.layout === 'two-column' && c.styleTokens) return 'transparent';
  if (c.sidebarFill === 'accent' || c.sidebarFill === 'soft-tint') return c.colors.sidebarBg;
  // Legacy two-column accent mode keeps a faint harmonic wash; split sidebars
  // in white mode must stay light because their ink is dark.
  return c.layout === 'two-column' ? c.colors.accent + '12' : 'transparent';
}

/**
 * Build the complete self-contained, self-laying-out A4 document.
 * Shell rules (@page, .resumePage print behavior) live in one embedded style
 * tag; every content element inside the canvas is 100% inline-styled.
 */
export function buildSheetDocumentHtml(profile, c) {
  const payload = buildMeasurePayload(profile, c);
  const dims = pageDims(c);
  const f = c.footer ?? {};
  const cfg = {
    layout: c.layout,
    headerStyle: c.headerStyle,
    accentColor: c.colors.primary,
    columnSplit: c.columnSplit,
    marginsMm: c.marginsMm,
    widthMm: dims.widthMm,
    heightMm: dims.heightMm,
    sidebarBg: sidebarBackgroundFor(c),
    sidebarText: c.colors.sidebarText,
    footer: { show: Boolean(f.show), pageNumbers: f.pageNumbers !== false, text: f.text ?? '', includeName: Boolean(f.includeName) },
    footerColor: c.colors.mutedText,
    footerFontSizePx: Math.max(8, pt(c.typography.baseFontSizePt - 1.5)),
    fullName: profile.fullName ?? '',
    pageBreakBefore: c.pageBreakBefore ?? [],
    edgeBand: c.edgeBand ?? 'none',
    edgeBandColor: c.colors.primary,
    decorativeBorder: c.styleTokens?.decorativeBorder ?? 'none',
    decorativeBorderColor: c.colors.primary,
  };
  const measureBlocks =
    payload.main.map((h) => h.replace('data-block="', 'data-col="main" data-block="')).join('\n') +
    payload.side.map((h) => h.replace('data-block="', 'data-col="side" data-block="')).join('\n');

  return `<!DOCTYPE html>
<html><head>
<meta charset="utf-8" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Playfair+Display:wght@600;700&family=Source+Serif+4:wght@400;600;700&family=Source+Serif+Pro:wght@400;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700&family=IBM+Plex+Sans:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&family=Source+Sans+3:wght@400;600;700&family=Source+Sans+Pro:wght@400;600;700&family=Lato:wght@400;700&family=Merriweather:wght@400;700&family=Libre+Baskerville:wght@400;700&family=Shippori+Mincho:wght@400;500;600;700&family=Zen+Kaku+Gothic+New:wght@400;500;700;900&family=Comfortaa:wght@500;600;700&family=Alegreya:wght@400;500;600;700&family=Zilla+Slab:wght@400;500;600;700&family=Open+Sans:wght@400;600;700&family=Crimson+Pro:wght@400;600;700&family=Amiri:wght@400;700&family=Lora:wght@400;600;700&family=Jost:wght@400;500;600;700&family=Mulish:wght@400;600;700&family=PT+Serif:wght@400;700&family=Titillium+Web:wght@400;600;700&family=Crimson+Text:wght@400;600;700&family=Work+Sans:wght@400;500;600;700&family=Nunito:wght@400;600;700&family=Asap:wght@400;500;600;700&family=Roboto:wght@400;500;700&family=Barlow:wght@400;500;600;700&display=swap" rel="stylesheet" />
<style>
  html, body { margin: 0; padding: 0; background: ${esc(c.colors.pageBg)}; }
  @page { size: ${dims.widthMm}mm ${dims.heightMm}mm; margin: 0; }
  .resumePage {
    width: ${dims.widthMm}mm; height: ${dims.heightMm}mm; box-sizing: border-box;
    position: relative; overflow: hidden;
    background: ${esc(c.colors.pageBg)};
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
    break-after: page; page-break-after: always;
  }
  .resumePage:last-child { break-after: auto; page-break-after: auto; }
  @media screen {
    .resumePage { margin: 0 auto 5mm auto; box-shadow: 0 1px 4mm rgba(15,23,42,0.14); }
  }
</style>
</head>
<body>
<div id="measure-root" style="position:absolute;left:-10000px;top:0;width:${payload.mainWidthMm}mm;">
${measureBlocks}
</div>
<div id="pages"></div>
<script type="application/json" id="resume-layout-config">${JSON.stringify(cfg)}</script>
<script>${PACKER_SOURCE}</script>
</body></html>`;
}
