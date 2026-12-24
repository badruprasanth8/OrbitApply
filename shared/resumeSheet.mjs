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

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function fontStack(name) {
  const serif = ['Georgia', 'Source Serif 4', 'Playfair Display'].includes(name);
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

/** pt → px at browser reference density (96px/in, 72pt/in) */
const pt = (n) => (n * 96) / 72;

/* ------------------------------------------------------------------ */
/* block builders — each returns one atomic measurable HTML block      */
/* ------------------------------------------------------------------ */

function headingBlockHtml(title, c, widthMm) {
  const t = c.typography;
  const col = c.colors;
  const size = pt(t.baseFontSizePt + t.sectionHeadingOffsetPt + 1.5).toFixed(2);
  const text = esc(t.headingUppercase ? title.toUpperCase() : title);
  const font = `font-family:${fontStack(t.headingFont)};font-size:${size}px;font-weight:700;letter-spacing:0.04em;color:${col.primary};`;
  const base = `width:${widthMm}mm;box-sizing:border-box;margin:0 0 2.2mm 0;padding-top:2.6mm;`;
  switch (c.headingStyle) {
    case 'left-bar':
      return `<div data-block="heading" style="${base}border-left:3.5px solid ${col.primary};padding-left:2.4mm;${font}">${text}</div>`;
    case 'pill':
      return `<div data-block="heading" style="${base}"><span style="background:${col.primary};color:${luminanceInk(col.primary)};padding:1mm 3mm;border-radius:999px;${font}color:${luminanceInk(col.primary)};">${text}</span></div>`;
    case 'double-rule':
      return `<div data-block="heading" style="${base}border-top:0.5px solid ${col.primary};border-bottom:2px solid ${col.primary};padding-bottom:1.2mm;${font}">${text}</div>`;
    case 'minimal':
      return `<div data-block="heading" style="${base}${font}color:${col.mutedText};">${text}</div>`;
    default:
      return `<div data-block="heading" style="${base}border-bottom:1.2px solid ${col.primary};padding-bottom:1mm;${font}">${text}</div>`;
  }
}

function bulletsHtml(items, c) {
  const t = c.typography;
  const col = c.colors;
  const size = pt(t.baseFontSizePt).toFixed(2);
  const lh = t.lineHeight;
  const mark = c.bulletStyle === 'dash' ? '–' : c.bulletStyle === 'timeline' ? '│' : '•';
  return items.filter(Boolean).map((b) =>
    `<div style="font-family:${fontStack(t.bodyFont)};font-size:${size}px;line-height:${lh};color:${col.bodyText};padding-left:3.2mm;text-indent:-3.2mm;margin-top:0.9mm;"><span style="color:${col.accent};">${mark}</span> ${esc(b)}</div>`
  ).join('');
}

function entryBlockHtml(entry, c, widthMm, kind) {
  const t = c.typography;
  const col = c.colors;
  const size = pt(t.baseFontSizePt).toFixed(2);
  const roleSize = pt(t.baseFontSizePt + 0.8).toFixed(2);
  const dateLine = c.datePosition === 'right'
    ? `<span style="float:right;font-family:${fontStack(t.bodyFont)};font-size:${size}px;color:${col.mutedText};font-weight:400;">${esc(entry.duration ?? '')}</span>` : '';
  const dateBelow = c.datePosition === 'below' && entry.duration
    ? `<div style="font-family:${fontStack(t.bodyFont)};font-size:${size}px;color:${col.mutedText};">${esc(entry.duration)}</div>` : '';
  const title = kind === 'extra'
    ? esc(entry.heading ?? '') + (entry.subheading ? ` — ${esc(entry.subheading)}` : '')
    : esc(entry.role ?? '') + (entry.company ? ` — ${esc(entry.company)}` : '');
  const body = kind === 'extra'
    ? (entry.description ? `<div style="font-family:${fontStack(t.bodyFont)};font-size:${size}px;line-height:${t.lineHeight};color:${col.bodyText};margin-top:0.9mm;">${esc(entry.description)}</div>` : '')
    : bulletsHtml(entry.highlights ?? [], c);
  return `<div data-block="entry" style="width:${widthMm}mm;box-sizing:border-box;margin:0 0 2.6mm 0;break-inside:avoid;">` +
    `<div style="font-family:${fontStack(t.headingFont)};font-size:${roleSize}px;font-weight:600;color:${col.bodyText};">${dateLine}${title}</div>${dateBelow}${body}</div>`;
}

function paragraphBlockHtml(text, c, widthMm, blockKind) {
  const t = c.typography;
  const col = c.colors;
  return `<div data-block="${blockKind}" style="width:${widthMm}mm;box-sizing:border-box;margin:0 0 2.4mm 0;font-family:${fontStack(t.bodyFont)};font-size:${pt(t.baseFontSizePt).toFixed(2)}px;line-height:${t.lineHeight};color:${col.bodyText};">${esc(text)}</div>`;
}

function skillsBlockHtml(skills, c, widthMm, ink) {
  const t = c.typography;
  const size = pt(t.baseFontSizePt).toFixed(2);
  const textCol = ink ?? c.colors.bodyText;
  let inner;
  if (c.skillDisplay === 'comma-list') {
    inner = `<div style="font-family:${fontStack(t.bodyFont)};font-size:${size}px;line-height:${t.lineHeight};color:${textCol};">${esc(skills.join(' · '))}</div>`;
  } else if (c.skillDisplay === 'grid') {
    inner = `<div style="display:grid;grid-template-columns:1fr 1fr;gap:1mm 3mm;">` + skills.map((s) =>
      `<div style="font-family:${fontStack(t.bodyFont)};font-size:${size}px;color:${textCol};">• ${esc(s)}</div>`).join('') + `</div>`;
  } else if (c.skillDisplay === 'bars') {
    inner = skills.map((s) =>
      `<div style="margin-top:1.4mm;"><div style="font-family:${fontStack(t.bodyFont)};font-size:${size}px;color:${textCol};">${esc(s)}</div>` +
      `<div style="height:1.6mm;background:${ink ? 'rgba(255,255,255,0.25)' : c.colors.mutedText + '33'};border-radius:2px;margin-top:0.6mm;"><div style="width:78%;height:100%;background:${c.colors.accent};border-radius:2px;"></div></div></div>`).join('');
  } else {
    inner = skills.map((s) =>
      `<span style="display:inline-block;font-family:${fontStack(t.bodyFont)};font-size:${size}px;color:${textCol};border:1px solid ${ink ? 'rgba(255,255,255,0.4)' : c.colors.accent + '55'};background:${ink ? 'rgba(255,255,255,0.12)' : c.colors.accent + '0F'};border-radius:999px;padding:0.6mm 2.6mm;margin:0 1.2mm 1.4mm 0;">${esc(s)}</span>`).join('');
  }
  return `<div data-block="skills" style="width:${widthMm}mm;box-sizing:border-box;margin:0 0 2.4mm 0;">${inner}</div>`;
}

function contactBlockHtml(parts, c, widthMm, ink) {
  const t = c.typography;
  const col = ink ?? c.colors.mutedText;
  return `<div data-block="contact" style="width:${widthMm}mm;box-sizing:border-box;margin:0 0 2mm 0;">` +
    parts.map((p) => `<div style="font-family:${fontStack(t.bodyFont)};font-size:${pt(t.baseFontSizePt - 0.4).toFixed(2)}px;line-height:1.5;color:${col};word-break:break-word;">${esc(p)}</div>`).join('') + `</div>`;
}

function photoHtml(profile, c, sizeMm) {
  if (!c.showPhoto || !profile.photoUrl) return '';
  const radius = c.photoShape === 'circle' ? '50%' : c.photoShape === 'rounded' ? '4mm' : '0';
  return `<img src="${esc(profile.photoUrl)}" alt="" style="width:${sizeMm}mm;height:${sizeMm}mm;object-fit:cover;border-radius:${radius};display:block;" />`;
}

/** full-width banner / centered / left-aligned header for single & two-column */
function headerBlockHtml(profile, c, widthMm) {
  const t = c.typography;
  const col = c.colors;
  const nameSize = pt(t.baseFontSizePt + t.nameSizeOffsetPt).toFixed(2);
  const contactParts = contactPartsOf(profile);
  const banner = c.headerStyle === 'banner';
  const bg = banner ? col.primary : 'transparent';
  const ink = banner ? luminanceInk(col.primary) : col.primary;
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
    `<div style="font-family:${fontStack(t.bodyFont)};font-size:${pt(t.baseFontSizePt - 0.4).toFixed(2)}px;color:${sub};margin-top:1.6mm;">${contactParts.map(esc).join(' &nbsp;·&nbsp; ')}</div>` +
    nameRowEnd + `</div>`;
}

function contactPartsOf(profile) {
  return [profile.email, profile.phone, profile.location, profile.linkedInUrl, profile.githubUrl, profile.portfolioUrl].filter(Boolean);
}

/* ------------------------------------------------------------------ */
/* section assembly                                                    */
/* ------------------------------------------------------------------ */

const SECTION_TITLES = {
  summary: 'Summary', experience: 'Experience', skills: 'Skills', education: 'Education',
  projects: 'Projects', certificates: 'Certifications', languages: 'Languages', awards: 'Awards',
};

function sectionBlocks(key, profile, c, widthMm) {
  if (c.hiddenSections.includes(key)) return [];
  const blocks = [];
  const title = SECTION_TITLES[key] ?? key;
  if (key === 'summary' && profile.summary) {
    blocks.push(headingBlockHtml(title, c, widthMm));
    blocks.push(paragraphBlockHtml(profile.summary, c, widthMm, 'para'));
  } else if (key === 'experience' && (profile.experience ?? []).length) {
    blocks.push(headingBlockHtml(title, c, widthMm));
    for (const e of profile.experience) blocks.push(entryBlockHtml(e, c, widthMm, 'exp'));
  } else if (key === 'skills' && (profile.skills ?? []).length) {
    blocks.push(headingBlockHtml(title, c, widthMm));
    blocks.push(skillsBlockHtml(profile.skills, c, widthMm));
  } else if (key === 'education' && profile.education) {
    blocks.push(headingBlockHtml(title, c, widthMm));
    blocks.push(paragraphBlockHtml(profile.education, c, widthMm, 'para'));
  } else {
    const extra = (profile.extraSections ?? []).find((s) => s.key === key);
    if (extra && (extra.items ?? []).length) {
      blocks.push(headingBlockHtml(extra.title ?? title, c, widthMm));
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
  const sideHeading = (txt) =>
    `<div data-block="heading" style="width:${widthMm}mm;box-sizing:border-box;margin:0 0 2mm 0;padding-top:2.8mm;font-family:${fontStack(t.headingFont)};font-size:${pt(t.baseFontSizePt + 1).toFixed(2)}px;font-weight:700;letter-spacing:0.06em;color:${col};border-bottom:1px solid ${ink ? 'rgba(255,255,255,0.3)' : col + '44'};padding-bottom:1mm;">${esc(t.headingUppercase ? txt.toUpperCase() : txt)}</div>`;
  const photo = photoHtml(profile, c, 24);
  if (photo) blocks.push(`<div data-block="photo" style="width:${widthMm}mm;box-sizing:border-box;margin:0 0 3mm 0;text-align:center;">${photo.replace('display:block', 'display:inline-block')}</div>`);
  const parts = contactPartsOf(profile);
  if (parts.length) {
    blocks.push(sideHeading('Contact'));
    blocks.push(contactBlockHtml(parts, c, widthMm, ink ?? c.colors.mutedText));
  }
  if (!c.hiddenSections.includes('skills') && (profile.skills ?? []).length) {
    blocks.push(sideHeading('Skills'));
    blocks.push(skillsBlockHtml(profile.skills, c, widthMm, ink));
  }
  if (!c.hiddenSections.includes('education') && profile.education) {
    blocks.push(sideHeading('Education'));
    blocks.push(paragraphBlockHtml(profile.education, c, widthMm, 'para'));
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
  const contentWidth = A4_WIDTH_MM - c.marginsMm.left - c.marginsMm.right;
  const mainWidthMm = isSidebar || isTwoCol
    ? Math.round(((contentWidth * c.columnSplit[1]) / 100) * 10) / 10
    : contentWidth;
  const sideWidthMm = Math.round(((contentWidth * c.columnSplit[0]) / 100 - 6) * 10) / 10;

  if (c.layout === 'single') main.push(headerBlockHtml(profile, c, contentWidth));
  if (isTwoCol) main.push(headerBlockHtml(profile, c, c.headerStyle === 'banner' ? 210 : contentWidth)); // masthead measures at its true rendered width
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

  function measure(el) {
    // border-box height PLUS vertical margins — getBoundingClientRect alone
    // excludes margins, which silently undercounts every block by ~10px and
    // overflows the page (the first smoke-test bug this packer caught)
    var cs = window.getComputedStyle(el);
    return el.getBoundingClientRect().height + (parseFloat(cs.marginTop) || 0) + (parseFloat(cs.marginBottom) || 0);
  }

  function pack() {
    // reference page shell: measuring it yields the exact px height of one
    // A4 page in this browser — no hardcoded conversion anywhere
    var ref = document.createElement('div');
    ref.style.cssText = 'position:absolute;left:-10000px;top:0;width:210mm;height:297mm;visibility:hidden;';
    document.body.appendChild(ref);
    var pagePxH = ref.getBoundingClientRect().height;
    document.body.removeChild(ref);

    var marginPx = pagePxH * (cfg.marginsMm.top + cfg.marginsMm.bottom) / 297;
    var usableH = pagePxH - marginPx - 2; // 2px rounding guard

    var mainBlocks = Array.prototype.slice.call(measureRoot.querySelectorAll('[data-col="main"]'));
    var items = mainBlocks.map(function (el) {
      return { html: el.outerHTML, h: measure(el), kind: el.getAttribute('data-block') };
    });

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

    var pages = [];
    var cur = [];
    var curH = mastheadH; // page 1's main column starts below the masthead
    var pendingHeading = null;
    function flush() { pages.push(cur); cur = []; curH = 0; }
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (it.kind === 'heading') { pendingHeading = it; continue; }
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
    if (cur.length || !pages.length) flush();

    // orphan-heading guard: a heading must never be the last block on a page
    for (var p = 0; p < pages.length - 1; p++) {
      var pg = pages[p];
      if (pg.length && pg[pg.length - 1].indexOf('data-block="heading"') !== -1) {
        pages[p + 1].unshift(pg.pop());
      }
    }

    var sideBlocks = Array.prototype.slice.call(measureRoot.querySelectorAll('[data-col="side"]'));
    var sideHtml = sideBlocks.map(function (el) { return el.outerHTML }).join('');

    pagesRoot.innerHTML = '';
    var pageCount = pages.length;
    for (var n = 0; n < pageCount; n++) {
      var pg = document.createElement('div');
      pg.className = 'resumePage';
      pg.setAttribute('data-page', String(n + 1));
      var content = pages[n].join('');
      if (cfg.layout === 'single') {
        pg.innerHTML = '<div style="padding:' + cfg.marginsMm.top + 'mm ' + cfg.marginsMm.right + 'mm ' + cfg.marginsMm.bottom + 'mm ' + cfg.marginsMm.left + 'mm;box-sizing:border-box;">' + content + '</div>';
      } else {
        var sideFirst = cfg.layout !== 'sidebar-right';
        var sideCol = '<div style="width:' + cfg.columnSplit[0] + '%;box-sizing:border-box;background:' + cfg.sidebarBg + ';color:' + cfg.sidebarText + ';padding:' + (n === 0 && cfg.layout === 'two-column' ? '2mm' : cfg.marginsMm.top + 'mm') + ' 4mm 6mm 4mm;' + (cfg.sidebarBg === 'transparent' ? '' : 'min-height:' + (297 - cfg.marginsMm.top - cfg.marginsMm.bottom) + 'mm;') + '">' + (n === 0 ? sideHtml : '') + '</div>';
        var mainCol = '<div style="width:' + cfg.columnSplit[1] + '%;box-sizing:border-box;padding:0 0 0 5mm;">' + content + '</div>';
        var masthead = '';
        if (n === 0 && cfg.layout === 'two-column') {
          masthead = cfg.headerStyle === 'banner'
            ? mastheadHtml
            : '<div style="padding:0 ' + cfg.marginsMm.right + 'mm 0 ' + cfg.marginsMm.left + 'mm;box-sizing:border-box;">' + mastheadHtml + '</div>';
        }
        var cols = '<div style="display:flex;flex-direction:row;align-items:stretch;">' + (sideFirst ? sideCol + mainCol : mainCol + sideCol) + '</div>';
        pg.innerHTML = '<div style="padding:' + (cfg.layout === 'two-column' ? '0' : cfg.marginsMm.top + 'mm ' + cfg.marginsMm.right + 'mm ' + cfg.marginsMm.bottom + 'mm ' + cfg.marginsMm.left + 'mm') + ';box-sizing:border-box;">' + masthead + cols + '</div>';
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

/**
 * Build the complete self-contained, self-laying-out A4 document.
 * Shell rules (@page, .resumePage print behavior) live in one embedded style
 * tag; every content element inside the canvas is 100% inline-styled.
 */
export function buildSheetDocumentHtml(profile, c) {
  const payload = buildMeasurePayload(profile, c);
  const cfg = {
    layout: c.layout,
    headerStyle: c.headerStyle,
    accentColor: c.colors.primary,
    columnSplit: c.columnSplit,
    marginsMm: c.marginsMm,
    sidebarBg: c.layout.startsWith('sidebar') ? c.colors.sidebarBg : (c.layout === 'two-column' ? c.colors.accent + '12' : 'transparent'),
    sidebarText: c.colors.sidebarText,
  };
  const measureBlocks =
    payload.main.map((h) => h.replace('data-block="', 'data-col="main" data-block="')).join('\n') +
    payload.side.map((h) => h.replace('data-block="', 'data-col="side" data-block="')).join('\n');

  return `<!DOCTYPE html>
<html><head>
<meta charset="utf-8" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Playfair+Display:wght@600;700&family=Source+Serif+4:wght@400;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700&family=IBM+Plex+Sans:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet" />
<style>
  html, body { margin: 0; padding: 0; background: ${esc(c.colors.pageBg)}; }
  @page { size: A4; margin: 0; }
  .resumePage {
    width: 210mm; height: 297mm; box-sizing: border-box;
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
