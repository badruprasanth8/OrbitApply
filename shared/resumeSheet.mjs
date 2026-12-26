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
  const serif = ['Georgia', 'Source Serif 4', 'Playfair Display', 'Merriweather', 'Libre Baskerville', 'Shippori Mincho'].includes(name);
  const mono = name === 'JetBrains Mono';
  return `'${name}', ${mono ? 'monospace' : serif ? 'Georgia, serif' : "'Segoe UI', 'Helvetica Neue', sans-serif"}`;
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

/** Sanzo Wada accent colors are often decorative pastels/metallics. They are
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
  return c.colors.primary;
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

function headingBlockHtml(title, c, widthMm, sectionKey) {
  const t = c.typography;
  const col = c.colors;
  const size = pt(t.baseFontSizePt + t.sectionHeadingOffsetPt + 1.5).toFixed(2);
  const text = esc(t.headingUppercase ? title.toUpperCase() : title);
  const ink = accentOn(c, 'headings') ? accentTextColor(c) : col.primary;
  const font = `font-family:${fontStack(t.headingFont)};font-size:${size}px;font-weight:700;letter-spacing:0.04em;color:${ink};`;
  const secAttr = sectionKey ? ` data-section="${esc(sectionKey)}"` : '';
  const base = `width:${widthMm}mm;box-sizing:border-box;margin:0 0 ${sp(c, 2.2)}mm 0;padding-top:${sp(c, 2.6)}mm;`;
  switch (c.headingStyle) {
    case 'left-bar':
      return `<div data-block="heading"${secAttr} style="${base}border-left:3.5px solid ${col.primary};padding-left:2.4mm;${font}">${text}</div>`;
    case 'pill':
      return `<div data-block="heading"${secAttr} style="${base}"><span style="background:${col.primary};color:${luminanceInk(col.primary)};padding:1mm 3mm;border-radius:999px;${font}color:${luminanceInk(col.primary)};">${text}</span></div>`;
    case 'boxed':
      return `<div data-block="heading"${secAttr} style="${base}background:${col.primary};color:${luminanceInk(col.primary)};padding:1.6mm 3mm;${font}color:${luminanceInk(col.primary)};">${text}</div>`;
    case 'thick-rule':
      return `<div data-block="heading"${secAttr} style="${base}border-bottom:3px solid ${col.primary};padding-bottom:1.2mm;${font}">${text}</div>`;
    case 'dotted':
      return `<div data-block="heading"${secAttr} style="${base}border-bottom:1.5px dotted ${col.primary};padding-bottom:1mm;${font}">${text}</div>`;
    case 'none':
      return `<div data-block="heading"${secAttr} style="${base}${font}">${text}</div>`;
    case 'double-rule':
      return `<div data-block="heading"${secAttr} style="${base}border-top:0.5px solid ${col.primary};border-bottom:2px solid ${col.primary};padding-bottom:1.2mm;${font}">${text}</div>`;
    case 'minimal':
      return `<div data-block="heading"${secAttr} style="${base}${font}color:${col.mutedText};">${text}</div>`;
    case 'centered-rules':
      return `<div data-block="heading"${secAttr} style="${base}display:flex;align-items:center;gap:2.8mm;"><span style="flex:1;border-top:1px solid ${col.primary}66;"></span><span style="${font}text-align:center;">${text}</span><span style="flex:1;border-top:1px solid ${col.primary}66;"></span></div>`;
    default:
      return `<div data-block="heading"${secAttr} style="${base}border-bottom:1.2px solid ${col.primary};padding-bottom:1mm;${font}">${text}</div>`;
  }
}

function bulletsHtml(items, c) {
  const t = c.typography;
  const col = c.colors;
  const size = pt(t.baseFontSizePt).toFixed(2);
  const lh = t.lineHeight;
  const mark = c.bulletStyle === 'dash' ? '–' : c.bulletStyle === 'timeline' ? '│' : c.bulletStyle === 'none' ? '' : '•';
  const markCol = accentOn(c, 'bullets') ? accentTextColor(c) : col.bodyText;
  const indent = mark ? 'padding-left:3.2mm;text-indent:-3.2mm;' : '';
  return items.filter(Boolean).map((b) =>
    `<div style="font-family:${fontStack(t.bodyFont)};font-size:${size}px;line-height:${lh};color:${col.bodyText};${indent}margin-top:${sp(c, 0.9)}mm;">${mark ? `<span style="color:${markCol};">${mark}</span> ` : ''}${richText(b)}</div>`
  ).join('');
}

function entryBlockHtml(entry, c, widthMm, kind) {
  const t = c.typography;
  const col = c.colors;
  const size = pt(t.baseFontSizePt).toFixed(2);
  const roleSize = pt(t.baseFontSizePt + 0.8).toFixed(2);
  const dateInk = accentOn(c, 'dates') ? accentTextColor(c) : col.mutedText;
  const dateText = entry.duration ?? entry.date ?? '';
  const dateBelow = c.datePosition === 'below' && dateText
    ? `<div style="font-family:${fontStack(t.bodyFont)};font-size:${size}px;color:${dateInk};">${esc(dateText)}</div>` : '';
  const title = kind === 'extra'
    ? esc(entry.heading ?? '') + (entry.subheading ? ` — ${esc(entry.subheading)}` : '')
    : esc(entry.role ?? '') + (entry.company ? ` — ${esc(entry.company)}` : '');
  const titleInk = accentOn(c, 'entryTitle') ? accentTextColor(c) : col.bodyText;
  const body = kind === 'extra'
    ? (entry.description ? `<div style="font-family:${fontStack(t.bodyFont)};font-size:${size}px;line-height:${t.lineHeight};color:${col.bodyText};margin-top:${sp(c, 0.9)}mm;">${richText(entry.description)}</div>` : '')
    : bulletsHtml(entry.highlights ?? [], c);
  if (c.datePosition === 'left-gutter') {
    // Mercury-Flow pattern: dates live in a narrow left rail, title/body right
    return `<div data-block="entry" style="width:${widthMm}mm;box-sizing:border-box;margin:0 0 ${sp(c, 2.6)}mm 0;break-inside:avoid;display:flex;gap:4mm;">` +
      `<div style="flex:0 0 24mm;font-family:${fontStack(t.bodyFont)};font-size:${pt(t.baseFontSizePt - 0.3).toFixed(2)}px;line-height:1.3;color:${dateInk};">${esc(dateText)}</div>` +
      `<div style="flex:1;min-width:0;"><div style="font-family:${fontStack(t.headingFont)};font-size:${roleSize}px;font-weight:600;color:${titleInk};">${title}</div>${body}</div></div>`;
  }
  const headingLine = c.datePosition === 'right' && dateText
    ? `<div style="display:flex;align-items:baseline;justify-content:space-between;gap:4mm;font-family:${fontStack(t.headingFont)};font-size:${roleSize}px;font-weight:600;color:${titleInk};"><span style="min-width:0;flex:1;overflow-wrap:anywhere;word-break:break-word;">${title}</span><span style="flex:none;font-family:${fontStack(t.bodyFont)};font-size:${size}px;color:${dateInk};font-weight:400;text-align:right;">${esc(dateText)}</span></div>`
    : `<div style="font-family:${fontStack(t.headingFont)};font-size:${roleSize}px;font-weight:600;color:${titleInk};">${title}</div>`;
  return `<div data-block="entry" style="width:${widthMm}mm;box-sizing:border-box;margin:0 0 ${sp(c, 2.6)}mm 0;break-inside:avoid;">` +
    `${headingLine}${dateBelow}${body}</div>`;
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
    inner = `<div style="display:grid;grid-template-columns:1fr 1fr;gap:1mm 3mm;">` + skills.map((s) =>
      `<div data-split-item="skill" style="font-family:${fontStack(t.bodyFont)};font-size:${size}px;color:${textCol};">• ${esc(s)}</div>`).join('') + `</div>`;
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
    inner = skills.map((s) =>
      `<span data-split-item="skill" style="display:inline-block;font-family:${fontStack(t.bodyFont)};font-size:${size}px;color:${textCol};border:1px solid ${ink ? 'rgba(255,255,255,0.4)' : c.colors.accent + '55'};background:${ink ? 'rgba(255,255,255,0.12)' : c.colors.accent + '0F'};border-radius:999px;padding:0.6mm 2.6mm;margin:0 1.2mm 1.4mm 0;">${esc(s)}</span>`).join('');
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
      `<span style="flex:none;margin-top:0.9mm;color:${col};">${contactIcon(p.kind, iconPx)}</span><span>${esc(p.text)}</span></div>`
    ).join('') + `</div>`;
}

function photoHtml(profile, c, sizeMm) {
  if (!c.showPhoto || !profile.photoUrl) return '';
  const scale = c.photoSize === 'large' ? 1.3 : c.photoSize === 'small' ? 0.75 : 1;
  const mm = (sizeMm * scale).toFixed(1);
  const radius = c.photoShape === 'circle' ? '50%' : c.photoShape === 'rounded' ? '4mm' : '0';
  const gray = c.photoGrayscale ? 'filter:grayscale(1);' : '';
  return `<img src="${esc(profile.photoUrl)}" alt="" style="width:${mm}mm;height:${mm}mm;object-fit:cover;border-radius:${radius};display:block;${gray}" />`;
}

/** full-width banner / centered / left-aligned header for single & two-column */
function headerBlockHtml(profile, c, widthMm) {
  const t = c.typography;
  const col = c.colors;
  const nameSize = pt(t.baseFontSizePt + t.nameSizeOffsetPt).toFixed(2);
  const contactParts = contactPartsOf(profile);
  const banner = c.headerStyle === 'banner';
  const bg = banner ? col.primary : 'transparent';
  const ink = banner ? luminanceInk(col.primary) : (accentOn(c, 'name') ? accentTextColor(c) : col.primary);
  const sub = banner ? (ink === '#FFFFFF' ? 'rgba(255,255,255,0.85)' : 'rgba(15,23,42,0.72)') : col.mutedText;
  const align = c.headerStyle === 'centered' ? 'center' : 'left';
  const pad = banner ? 'padding:7mm 8mm 5.5mm 8mm;' : 'padding:0 0 3mm 0;';
  const rule = !banner && c.headerStyle !== 'centered' ? `border-bottom:2.5px solid ${col.primary};` : '';
  const photo = photoHtml(profile, c, 20);
  const nameRow = photo
    ? `<div style="display:flex;align-items:center;gap:5mm;${align === 'center' ? 'justify-content:center;' : ''}"><div style="flex:1;min-width:0;">` : '<div>';
  const nameRowEnd = photo ? `</div><div style="flex:none;">${photo}</div></div>` : '</div>';
  return `<div data-block="header" style="width:${widthMm}mm;box-sizing:border-box;background:${bg};${pad}${rule}margin:0 0 3mm 0;text-align:${align};">` +
    nameRow +
    `<div style="font-family:${fontStack(t.headingFont)};font-size:${nameSize}px;font-weight:700;letter-spacing:-0.01em;line-height:1.08;color:${ink};">${esc(profile.fullName ?? '')}</div>` +
    (profile.headline ? `<div style="font-family:${fontStack(t.bodyFont)};font-size:${pt(t.baseFontSizePt + 1.2).toFixed(2)}px;font-weight:600;color:${sub};margin-top:1mm;">${esc(profile.headline)}</div>` : '') +
    `<div style="font-family:${fontStack(t.bodyFont)};font-size:${pt(t.baseFontSizePt - 0.4).toFixed(2)}px;color:${sub};margin-top:1.6mm;display:flex;flex-wrap:wrap;gap:0.7mm 3mm;${align === 'center' ? 'justify-content:center;' : ''}">` +
    contactParts.map((p) =>
      `<span style="display:inline-flex;align-items:center;gap:1mm;max-width:100%;min-width:0;">${contactIcon(p.kind, Math.max(8, Math.round(pt(t.baseFontSizePt - 1.4))))}<span style="min-width:0;overflow-wrap:anywhere;word-break:break-word;">${esc(p.text)}</span></span>`
    ).join('') + `</div>` +
    nameRowEnd + `</div>`;
}

function contactPartsOf(profile) {
  return [
    ['email', profile.email], ['phone', profile.phone], ['location', profile.location],
    ['linkedin', profile.linkedInUrl], ['github', profile.githubUrl], ['web', profile.portfolioUrl],
  ].filter(([, v]) => Boolean(v)).map(([kind, text]) => ({ kind, text }));
}

/* ------------------------------------------------------------------ */
/* section assembly                                                    */
/* ------------------------------------------------------------------ */

const SECTION_TITLES = {
  summary: 'Summary', experience: 'Experience', skills: 'Skills', education: 'Education',
  projects: 'Projects', certificates: 'Certifications', languages: 'Languages', awards: 'Awards',
  interests: 'Interests', courses: 'Courses', publications: 'Publications', references: 'References',
};

function sectionBlocks(key, profile, c, widthMm) {
  if (c.hiddenSections.includes(key)) return [];
  const blocks = [];
  const title = SECTION_TITLES[key] ?? key;
  if (key === 'summary' && profile.summary) {
    blocks.push(headingBlockHtml(title, c, widthMm, key));
    blocks.push(paragraphBlockHtml(profile.summary, c, widthMm, 'para'));
  } else if (key === 'experience' && (profile.experience ?? []).length) {
    blocks.push(headingBlockHtml(title, c, widthMm, key));
    for (const e of profile.experience) blocks.push(entryBlockHtml(e, c, widthMm, 'exp'));
  } else if (key === 'skills' && (profile.skills ?? []).length) {
    blocks.push(headingBlockHtml(title, c, widthMm, key));
    blocks.push(skillsBlockHtml(profile.skills, c, widthMm));
  } else if (key === 'education' && profile.education) {
    blocks.push(headingBlockHtml(title, c, widthMm, key));
    blocks.push(paragraphBlockHtml(profile.education, c, widthMm, 'para'));
  } else {
    const extra = (profile.extraSections ?? []).find((s) => s.key === key);
    if (extra && (extra.items ?? []).length) {
      blocks.push(headingBlockHtml(extra.title ?? title, c, widthMm, key));
      for (const it of extra.items) blocks.push(entryBlockHtml(it, c, widthMm, 'extra'));
    }
  }
  return blocks;
}

/** sidebar-column blocks: contact, skills, education, then remaining extras */
function sidebarBlocks(profile, c, widthMm) {
  const ink = c.sidebarFill === 'accent' ? c.colors.sidebarText : null;
  const blocks = [];
  const t = c.typography;
  const col = ink ?? c.colors.primary;
  const sideHeading = (txt, sectionKey = null) =>
    `<div data-block="heading"${sectionKey ? ` data-section="${esc(sectionKey)}"` : ''} style="width:${widthMm}mm;box-sizing:border-box;margin:0 0 2mm 0;padding-top:2.8mm;font-family:${fontStack(t.headingFont)};font-size:${pt(t.baseFontSizePt + 1).toFixed(2)}px;font-weight:700;letter-spacing:0.06em;color:${col};border-bottom:1px solid ${ink ? 'rgba(255,255,255,0.3)' : col + '44'};padding-bottom:1mm;">${esc(t.headingUppercase ? txt.toUpperCase() : txt)}</div>`;
  const photo = photoHtml(profile, c, 24);
  const isSplitSidebar = c.layout === 'sidebar-left' || c.layout === 'sidebar-right';
  // In two-column/masthead compositions the page-spanning header already owns
  // the photo slot. Repeating it at the top of the rail creates a duplicated
  // portrait; only split sidebars (which have no separate main header) own it.
  if (photo && isSplitSidebar) blocks.push(`<div data-block="photo" style="width:${widthMm}mm;box-sizing:border-box;margin:0 0 3mm 0;text-align:center;">${photo.replace('display:block', 'display:inline-block')}</div>`);
  if (isSplitSidebar && (profile.fullName || profile.headline)) {
    const nameSize = pt(t.baseFontSizePt + t.nameSizeOffsetPt).toFixed(2);
    const sub = ink ? 'rgba(255,255,255,0.82)' : c.colors.mutedText;
    blocks.push(
      `<div data-block="sidebar-header" style="width:${widthMm}mm;box-sizing:border-box;margin:0 0 3mm 0;">` +
      `<div style="font-family:${fontStack(t.headingFont)};font-size:${nameSize}px;font-weight:700;line-height:1.08;color:${col};overflow-wrap:anywhere;word-break:break-word;">${esc(profile.fullName ?? '')}</div>` +
      (profile.headline ? `<div style="font-family:${fontStack(t.bodyFont)};font-size:${pt(t.baseFontSizePt + 1).toFixed(2)}px;font-weight:600;line-height:1.3;color:${sub};margin-top:1mm;">${esc(profile.headline)}</div>` : '') +
      `</div>`,
    );
  }
  const parts = contactPartsOf(profile);
  // Split sidebars own contact because they have no separate masthead. In
  // two-column/masthead compositions the page-spanning header already renders
  // the same email/phone/links, so repeating them in the rail is visual noise.
  if (parts.length && isSplitSidebar) {
    blocks.push(sideHeading('Contact'));
    blocks.push(contactBlockHtml(parts, c, widthMm, ink ?? c.colors.mutedText));
  }
  if (!c.hiddenSections.includes('skills') && (profile.skills ?? []).length) {
    blocks.push(sideHeading('Skills', 'skills'));
    blocks.push(skillsBlockHtml(profile.skills, c, widthMm, ink));
  }
  if (!c.hiddenSections.includes('education') && profile.education) {
    blocks.push(sideHeading('Education', 'education'));
    blocks.push(paragraphBlockHtml(profile.education, c, widthMm, 'para', ink));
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
  const isSidebar = c.layout === 'sidebar-left' || c.layout === 'sidebar-right';
  const isTwoCol = c.layout === 'two-column';
  const dims = pageDims(c);
  const contentWidth = Math.round((dims.widthMm - c.marginsMm.left - c.marginsMm.right) * 10) / 10;
  const mainWidthMm = isSidebar || isTwoCol
    ? Math.round(((contentWidth * c.columnSplit[1]) / 100) * 10) / 10
    : contentWidth;
  const sideWidthMm = Math.round(((contentWidth * c.columnSplit[0]) / 100 - 6) * 10) / 10;

  if (c.layout === 'single') main.push(headerBlockHtml(profile, c, contentWidth));
  if (isTwoCol) main.push(headerBlockHtml(profile, c, c.headerStyle === 'banner' ? dims.widthMm : contentWidth)); // masthead measures at its true rendered width
  if (isSidebar) side.push(...sidebarBlocks(profile, c, sideWidthMm));
  if (isTwoCol) side.push(...sidebarBlocks(profile, c, sideWidthMm));

  const flowOrder = c.sectionOrder.filter((k) => !(isSidebar || isTwoCol ? ['skills', 'education'].includes(k) && side.length : false));
  for (const key of flowOrder) {
    if ((isSidebar || isTwoCol) && (key === 'skills' || key === 'education')) continue; // already in sidebar
    main.push(...sectionBlocks(key, profile, c, mainWidthMm));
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
    if (cfg.layout === 'two-column' && items.length && items[0].kind === 'header') {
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

    for (var n = 0; n < pageCount; n++) {
      var pg = document.createElement('div');
      pg.className = 'resumePage';
      pg.setAttribute('data-page', String(n + 1));
      var content = pages[n].join('');
      var foot = footerHtml(n + 1);
      if (cfg.layout === 'single') {
        pg.innerHTML = band + '<div style="padding:' + cfg.marginsMm.top + 'mm ' + cfg.marginsMm.right + 'mm ' + cfg.marginsMm.bottom + 'mm ' + cfg.marginsMm.left + 'mm;box-sizing:border-box;">' + content + '</div>' + foot;
      } else {
        var sideFirst = cfg.layout !== 'sidebar-right';
        // two-column bodies are full-bleed (their outer page padding is zero),
        // so a decorative edge band would otherwise cover the first/last few
        // millimetres of text. Reserve that strip inside the column adjacent
        // to the band. Sidebar layouts already have physical page margins and
        // therefore do not need this compensation.
        var sidePadLeft = 4;
        var sidePadRight = 4;
        var mainPadLeft = 5;
        var mainPadRight = 0;
        if (cfg.layout === 'two-column' && cfg.edgeBand === 'left') {
          if (sideFirst) sidePadLeft += 7; else mainPadLeft += 7;
        }
        if (cfg.layout === 'two-column' && cfg.edgeBand === 'right') {
          if (sideFirst) mainPadRight += 7; else sidePadRight += 7;
        }
        var sideCol = '<div style="width:' + cfg.columnSplit[0] + '%;box-sizing:border-box;background:' + cfg.sidebarBg + ';color:' + cfg.sidebarText + ';padding:' + (n === 0 && cfg.layout === 'two-column' ? '2mm' : cfg.marginsMm.top + 'mm') + ' ' + sidePadRight + 'mm 6mm ' + sidePadLeft + 'mm;' + (cfg.sidebarBg === 'transparent' ? '' : 'min-height:' + (pageH - cfg.marginsMm.top - cfg.marginsMm.bottom) + 'mm;') + '">' + (sidePages[n] || []).join('') + '</div>';
        var mainCol = '<div style="width:' + cfg.columnSplit[1] + '%;box-sizing:border-box;padding:0 ' + mainPadRight + 'mm 0 ' + mainPadLeft + 'mm;">' + content + '</div>';
        var masthead = '';
        if (n === 0 && cfg.layout === 'two-column') {
          masthead = cfg.headerStyle === 'banner'
            ? mastheadHtml
            : '<div style="padding:0 ' + cfg.marginsMm.right + 'mm 0 ' + cfg.marginsMm.left + 'mm;box-sizing:border-box;">' + mastheadHtml + '</div>';
        }
        var cols = '<div style="display:flex;flex-direction:row;align-items:stretch;">' + (sideFirst ? sideCol + mainCol : mainCol + sideCol) + '</div>';
        pg.innerHTML = band + '<div style="padding:' + (cfg.layout === 'two-column' ? '0' : cfg.marginsMm.top + 'mm ' + cfg.marginsMm.right + 'mm ' + cfg.marginsMm.bottom + 'mm ' + cfg.marginsMm.left + 'mm') + ';box-sizing:border-box;">' + masthead + cols + '</div>' + foot;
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

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(function () { requestAnimationFrame(pack); });
  } else {
    pack();
  }
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootResumePacker);
else bootResumePacker();
`;

export function sidebarBackgroundFor(c) {
  const hasRail = c.layout.startsWith('sidebar') || c.layout === 'two-column';
  if (!hasRail) return 'transparent';
  if (c.sidebarFill === 'accent' || c.sidebarFill === 'soft-tint') return c.colors.sidebarBg;
  // two-column accent mode keeps a faint harmonic wash; split sidebars in
  // white mode must stay light because their ink is dark.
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
  };
  const measureBlocks =
    payload.main.map((h) => h.replace('data-block="', 'data-col="main" data-block="')).join('\n') +
    payload.side.map((h) => h.replace('data-block="', 'data-col="side" data-block="')).join('\n');

  return `<!DOCTYPE html>
<html><head>
<meta charset="utf-8" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Playfair+Display:wght@600;700&family=Source+Serif+4:wght@400;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700&family=IBM+Plex+Sans:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&family=Source+Sans+3:wght@400;600;700&family=Lato:wght@400;700&family=Merriweather:wght@400;700&family=Libre+Baskerville:wght@400;700&family=Shippori+Mincho:wght@400;500;600;700&family=Zen+Kaku+Gothic+New:wght@400;500;700;900&display=swap" rel="stylesheet" />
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
