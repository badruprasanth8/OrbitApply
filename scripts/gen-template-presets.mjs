/**
 * Generate the FlowCV-matched template system.
 *
 * Source input is the reusable measured style matrix in
 * templates/design-system/flowcv-replica-matrix.json. That file contains only
 * normalized design measurements (layout, typography, spacing, color roles,
 * section assignment) — no copied HTML, CSS, images, or resume content.
 * Outputs are committed, reusable artifacts:
 *   templates/<id>.json + index.json        — server-side parametric presets
 *   src/lib/generated/*.generated.ts        — static client catalog/registry
 *
 * Run: node scripts/gen-template-presets.mjs
 */
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

async function bundle(entry, outfile) {
  await build({ entryPoints: [join(ROOT, entry)], bundle: true, format: 'esm', outfile, logLevel: 'silent' });
  return import(pathToFileURL(outfile).href);
}

const bridgeModule = await bundle('src/types/resumeCustomization.ts', join(tmpdir(), 'orbit-cust-bundle.mjs'));
const defaultsModule = await bundle('src/lib/resumeDesignDefaults.ts', join(tmpdir(), 'orbit-design-defaults-bundle.mjs'));
const { customizationFromLegacy } = bridgeModule;
const { baseResumeConfig } = defaultsModule;

const matrixDocument = JSON.parse(readFileSync(join(ROOT, 'templates/design-system/flowcv-replica-matrix.json'), 'utf8'));
const STANDARD_ORDER = ['summary', 'experience', 'skills', 'education', 'projects', 'certificates', 'languages', 'awards', 'interests', 'courses', 'publications', 'references', 'custom'];
const REQUIRED_LEGACY_IDS = ['classic-ats', 'atlantic-split', 'editorial-slate', 'tech-mono', 'executive-minimal'];

function cleanHex(v, fallback = '#111827') {
  return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.trim()) ? v.trim().toLowerCase() : fallback;
}
function luminance(hex) {
  const h = cleanHex(hex, '#000000').slice(1);
  const ch = (i) => {
    const x = parseInt(h.slice(i, i + 2), 16) / 255;
    return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * ch(0) + 0.7152 * ch(2) + 0.0722 * ch(4);
}
function mixHex(a, b, bw) {
  const pa = cleanHex(a).slice(1);
  const pb = cleanHex(b).slice(1);
  const chan = (i) => Math.round(parseInt(pa.slice(i, i + 2), 16) * (1 - bw) + parseInt(pb.slice(i, i + 2), 16) * bw);
  return `#${[0, 2, 4].map((i) => chan(i).toString(16).padStart(2, '0')).join('')}`;
}
function headingStyleFor(style) {
  return {
    box: 'boxed',
    line: 'underline',
    thinLine: 'underline',
    underline: 'underline',
    topBottomLine: 'double-rule',
    thickShortUnderline: 'thick-rule',
    zigZagLine: 'dotted',
    simple: 'none',
  }[style] ?? 'underline';
}
function skillStyleFor(widget) {
  const selected = widget?.selected;
  if (selected === 'grid') return 'grid';
  if (selected === 'bubble') return 'soft-pills';
  if (selected === 'level') return widget?.level?.selected === 'bars' ? 'bars' : 'dots';
  if (selected === 'text') return widget?.text === 'comma' ? 'compact-list' : 'inline-dots';
  return 'grid';
}
function datePositionFor(mode) {
  if (mode === 'dateLocationLeft') return 'left-gutter';
  if (mode === 'dateContentLocation') return 'below';
  return 'right';
}
function sectionUnion(row) {
  const out = [];
  const measuredOrder = row.layout.activeLayout === 'one' && row.layout.oneSections?.length ? row.layout.oneSections : [...(row.layout.railSections ?? []), ...(row.layout.mainSections ?? [])];
  for (const key of measuredOrder) {
    if (!out.includes(key)) out.push(key);
  }
  for (const key of STANDARD_ORDER) if (!out.includes(key)) out.push(key);
  return out;
}
function isPhotoCapable(row) {
  return Boolean(row.header.showPhoto);
}
function categoryFor(row) {
  if (row.category) return row.category;
  if (row.tags?.includes('creative')) return 'Creative';
  if (row.tags?.includes('simple')) return 'Simple';
  if (row.tags?.includes('compact')) return 'Technical';
  return 'Modern';
}
function layoutLabel(row) {
  const pos = row.layout.detailsPosition;
  if (pos === 'left') return 'left-sidebar';
  if (pos === 'right') return 'right-sidebar';
  return row.layout.activeLayout === 'one' ? 'single-column' : `${row.layout.activeLayout}-column`;
}

function configFor(row) {
  const pos = row.layout.detailsPosition;
  const active = row.layout.activeLayout;
  const isSplitSidebar = pos === 'left' || pos === 'right';
  const advancedSingleStrong = row.colors.mode === 'advanced' && row.colors.selected === 'single';
  const hasStrongZone = row.colors.selected === 'multi' || advancedSingleStrong;
  const strongIsFilled = cleanHex(row.colors.strongBg, '#ffffff').toLowerCase() !== cleanHex(row.colors.pageBg, '#ffffff').toLowerCase();
  const useBanner = hasStrongZone && (isSplitSidebar || strongIsFilled || advancedSingleStrong);
  const darkBotanical = row.id === 'flower';
  const primary = darkBotanical ? '#f4f8f2' : cleanHex(row.colors.primary);
  const strongBg = cleanHex(row.colors.strongBg, primary);
  const strongText = advancedSingleStrong
    ? (luminance(strongBg) > 0.45 ? '#222222' : '#ffffff')
    : cleanHex(row.colors.strongText, luminance(strongBg) > 0.45 ? '#222222' : '#ffffff');
  const pageBg = darkBotanical ? '#18291f' : cleanHex(row.colors.pageBg, '#ffffff');
  const bodyText = darkBotanical ? '#eef5ee' : cleanHex(row.colors.bodyText, '#222222');
  const width = pos === 'right' ? row.layout.rightWidthPct : row.layout.leftWidthPct;
  const base = row.typography.baseFontPt;
  const headingBoxBg = luminance(strongBg) > 0.6 ? strongBg : mixHex(strongBg, pageBg, 0.9);
  const sidebarHeadingBg = luminance(strongBg) < 0.45 ? mixHex(strongBg, '#ffffff', 0.1) : mixHex(strongBg, '#000000', 0.06);
  const photoShape = row.header.photoShape === 'round' ? 'circle' : row.header.photoShape === 'square' ? 'square' : row.header.photoShape === 'portrait' ? 'portrait' : 'rounded';
  const flatOrder = sectionUnion(row);
  const railSections = active === 'one' ? [] : (isSplitSidebar ? row.layout.railSections : row.layout.railSections);
  const mainSections = active === 'one' ? (row.layout.oneSections?.length ? row.layout.oneSections : flatOrder.filter((k) => STANDARD_ORDER.includes(k))) : row.layout.mainSections;

  return baseResumeConfig({
    templateId: row.id,
    columns: pos === 'top' ? (active === 'one' || active === 'mix' ? 'one' : 'mix') : 'two',
    headerPosition: pos === 'right' ? 'right' : pos === 'left' ? 'left' : 'top',
    sidebarSide: pos === 'right' ? 'right' : 'left',
    leftColumnPct: width,
    baseFontPt: base,
    nameOffsetPt: Math.max(0, row.typography.nameFontPt - base),
    headingOffsetPt: Math.max(0, row.typography.sectionHeadingFontPt - base),
    lineHeight: row.typography.lineHeight,
    marginXMm: row.spacing.marginXMm,
    marginYMm: row.spacing.marginYMm,
    fontFamily: row.typography.fontFamily,
    headingFontFamily: row.typography.fontFamily,
    accentColor: primary,
    headingIconStyle: row.heading.icons === 'none' ? 'none' : row.heading.icons === 'outline' ? 'outline' : 'filled',
    headingUppercase: row.heading.capitalization === 'uppercase',
    sectionOrder: flatOrder,
    colorMode: useBanner ? 'banner' : 'accent',
    paperTint: pageBg.toLowerCase() === '#ffffff' ? 'pure-white' : 'warm-ivory',
    headingStyle: headingStyleFor(row.heading.style),
    skillStyle: skillStyleFor(row.widgets.skills),
    bulletStyle: 'disc',
    datePosition: datePositionFor(row.entryLayout.displayMode),
    hiddenSections: [],
    photoLayout: isPhotoCapable(row) ? (isSplitSidebar ? 'sidebar-circle' : 'header-right') : 'none',
    pageFormat: row.pageFormat === 'Letter' ? 'Letter' : 'A4',
    spacingFactor: row.spacing.spacingFactor,
    photoSize: row.header.photoSize === 'xl' || row.header.photoSize === 'l' ? 'large' : row.header.photoSize === 's' ? 'small' : 'medium',
    photoGrayscale: Boolean(row.header.photoGrayscale),
    accentTargets: {
      bullets: Boolean(row.accentTargets.dotsBarsBubbles),
      headings: Boolean(row.accentTargets.headings),
      headingLine: Boolean(row.accentTargets.headingLine),
      dates: Boolean(row.accentTargets.dates),
      entryTitle: Boolean(row.accentTargets.entryTitle || row.accentTargets.jobTitle),
      name: Boolean(row.accentTargets.name),
    },
    paletteColors: {
      primary,
      accent: primary,
      sidebarBg: strongBg,
      sidebarText: strongText,
      tintedBg: headingBoxBg,
    },
    styleTokens: {
      pageBg,
      bodyText,
      mutedText: darkBotanical ? '#c9d8ca' : mixHex(bodyText, pageBg, 0.35),
      headerBg: useBanner && pos === 'top' ? strongBg : 'transparent',
      headerText: strongText,
      headerSubtext: luminance(strongBg) < 0.45 ? mixHex(strongText, strongBg, 0.18) : mixHex(strongText, strongBg, 0.28),
      headerAlign: row.header.alignText === 'center' ? 'center' : 'left',
      headerPhotoPosition: pos === 'top' ? (row.header.photoPositionHeaderOnTop === 'left' ? 'left' : row.header.photoPositionHeaderOnTop === 'center' ? 'center' : 'right') : 'center',
      contactOrder: Array.isArray(row.header.detailsOrder) ? row.header.detailsOrder : [],
      contactArrangement: row.header.detailsArrangement === 'grid' ? 'grid' : row.header.detailsArrangement === 'column' ? 'column' : 'wrap',
      contactDisplay: row.header.detailsDisplayLeftRight === 'verticalBar' ? 'verticalBar' : row.header.detailsDisplayLeftRight === 'bullet' ? 'bullet' : row.header.detailsDisplayLeftRight === 'none' ? 'none' : 'icon',
      accentuateName: row.header.accentuateName !== false,
      photoSizeMm: { xs: 16, s: 24, m: 36, l: 42, xl: 46 }[row.header.photoSize] ?? 36,
      mergeProfileWithHeader: Boolean(row.expert?.mergeProfileWithHeader),
      headerShowRule: !useBanner && pos === 'top' && row.heading.style !== 'line' && row.heading.style !== 'thinLine' ? false : false,
      jobTitlePosition: row.header.jobTitlePosition === 'sameLine' ? 'sameLine' : 'below',
      jobTitleStyle: row.header.jobTitleStyle === 'italic' ? 'italic' : 'normal',
      nameFontFamily: row.typography.creativeNameFont ?? row.typography.fontFamily,
      nameFontPt: row.typography.nameFontPt,
      jobTitleFontPt: row.typography.jobTitleFontPt,
      sectionHeadingFontPt: row.typography.sectionHeadingFontPt,
      entryTitleFontPt: row.typography.entryTitleFontPt,
      headingAlign: row.heading.style === 'box' || row.heading.style === 'topBottomLine' ? 'center' : 'left',
      headingVariant: row.heading.style,
      headingBoxBg,
      headingBoxText: bodyText,
      sidebarHeadingBoxBg: sidebarHeadingBg,
      sidebarHeadingBoxText: strongText,
      entryBodyIndentMm: row.entryLayout.bodyIndentation === '1' ? 4 : 0,
      entrySubtitleStyle: row.entryLayout.subtitleStyle === 'italic' ? 'italic' : row.entryLayout.subtitleStyle === 'bold' ? 'bold' : 'normal',
      entryDisplayMode: row.entryLayout.displayMode === 'dateLocationLeft' ? 'dateLocationLeft' : row.entryLayout.displayMode === 'dateContentLocation' ? 'dateContentLocation' : row.entryLayout.displayMode === 'fullWidth' ? 'fullWidth' : 'dateLocationRight',
      jobTitleBeforeEmployer: Boolean(row.entryLayout.jobTitleBeforeEmployer),
      skillGridColumns: row.widgets.skills?.grid?.columns === 'three' ? 3 : 2,
      skillBubbleStyle: row.widgets.skills?.selected === 'bubble' ? 'solid' : 'soft',
      languageDisplayMode: row.widgets.languages?.selected === 'level' ? 'level' : row.widgets.languages?.selected === 'text' ? 'text' : 'grid',
      languageGridColumns: { one: 1, two: 2, three: 3, four: 4 }[row.widgets.languages?.grid?.columns] ?? 2,
      languageSubinfoSeparator: ['dash','colon','bracket'].includes(row.widgets.languages?.subinfoSeparator) ? row.widgets.languages.subinfoSeparator : 'dash',
      certificateDisplayMode: row.widgets.certificates?.selected === 'text' ? 'text' : 'grid',
      certificateGridColumns: { one: 1, two: 2, three: 3, four: 4 }[row.widgets.certificates?.grid?.columns] ?? 2,
      certificateSubinfoSeparator: ['dash','colon','bracket'].includes(row.widgets.certificates?.subinfoSeparator) ? row.widgets.certificates.subinfoSeparator : 'dash',
      interestDisplayMode: row.widgets.interests?.selected === 'text' ? 'text' : 'grid',
      interestGridColumns: { one: 1, two: 2, three: 3, four: 4 }[row.widgets.interests?.grid?.columns] ?? 2,
      interestSubinfoSeparator: ['dash','colon','bracket'].includes(row.widgets.interests?.subinfoSeparator) ? row.widgets.interests.subinfoSeparator : 'dash',
      interestTextSeparator: row.widgets.interests?.text === 'pipe' ? ' | ' : row.widgets.interests?.text === 'bullet' ? ' • ' : ', ',
      railSections,
      mainSections,
      mixSequence: active === 'mix' ? (row.layout.mixSequence ?? []) : [],
      decorativeBorder: row.colors.mode !== 'border' ? 'none'
        : row.id === 'leaves' ? 'botanical-left'
        : row.id === 'flower' ? 'botanical-full'
        : row.id === 'happy' ? 'vivid-frame'
        : row.colors.border?.selected === 'image' ? 'simple-frame'
        : 'none',
      photoShape,
      photoPositionInColumn: row.header.photoPositionHeaderInColumn === 'left' || row.header.photoPositionHeaderInColumn === 'right' ? row.header.photoPositionHeaderInColumn : 'center',
    },
  });
}

const matrix = matrixDocument.templates.map((row) => {
  const config = configFor(row);
  return {
    id: row.id,
    name: row.name,
    tagline: `${row.typography.fontFamily} ${layoutLabel(row)} design matched to the measured ${row.name} reference`,
    category: categoryFor(row),
    colorway: 'flowcv-measured',
    archetype: layoutLabel(row),
    voice: row.typography.fontFamily,
    density: row.spacing.spacingFactor <= 0.9 ? 'compact' : row.spacing.spacingFactor >= 1.15 ? 'airy' : 'regular',
    photoCapable: isPhotoCapable(row),
    legacyId: REQUIRED_LEGACY_IDS.includes(row.id) ? row.id : null,
    designNotes: [
      `Measured replica target: ${row.name} (${row.slug})`,
      `${row.layout.detailsPosition} personal-details placement, ${row.layout.activeLayout} layout, ${row.layout.leftWidthPct}/${row.layout.rightWidthPct} column split`,
      `${row.typography.fontFamily} at ${row.typography.baseFontPt}pt with ${row.typography.lineHeight} line height; exact zone colors preserved in render tokens`,
    ],
    replicaSource: row.replicaSource,
    config,
  };
});

if (matrix.length !== 50) throw new Error(`expected 50 templates, got ${matrix.length}`);
const ids = matrix.map((t) => t.id);
if (new Set(ids).size !== ids.length) throw new Error('duplicate template id in generated matrix');
for (const required of REQUIRED_LEGACY_IDS) {
  if (!ids.includes(required)) throw new Error(`legacy compatibility id missing: ${required}`);
}

mkdirSync(join(ROOT, 'templates', 'design-system'), { recursive: true });
mkdirSync(join(ROOT, 'src', 'lib', 'generated'), { recursive: true });

writeFileSync(join(ROOT, 'templates/design-system/catalog-matrix.json'), JSON.stringify({
  schemaVersion: 1,
  templateCount: matrix.length,
  generation: 'Top 50 ordered FlowCV template replicas from measured public catalog parameters; compatibility ids are preserved as anchors.',
  sourceMatrix: 'templates/design-system/flowcv-replica-matrix.json',
  templates: matrix,
}, null, 2) + '\n');

// remove stale preset JSON files not in the regenerated catalog, then write all presets
for (const f of readdirSync(join(ROOT, 'templates'))) {
  if (f.endsWith('.json') && f !== 'index.json' && !ids.includes(f.replace(/\.json$/, ''))) {
    rmSync(join(ROOT, 'templates', f));
  }
}
const index = [];
const registryEntries = [];
for (const tpl of matrix) {
  const customization = customizationFromLegacy(tpl.config, tpl.config.photoLayout !== 'none');
  const preset = {
    id: tpl.id,
    name: tpl.name,
    tagline: tpl.tagline,
    category: tpl.category,
    colorway: tpl.colorway,
    archetype: tpl.archetype,
    customization,
  };
  writeFileSync(join(ROOT, 'templates', `${tpl.id}.json`), JSON.stringify(preset, null, 2) + '\n');
  index.push({ id: tpl.id, name: tpl.name, file: `templates/${tpl.id}.json` });
  registryEntries.push({ id: tpl.id, name: tpl.name, tagline: tpl.tagline, category: tpl.category, customization });
}
writeFileSync(join(ROOT, 'templates', 'index.json'), JSON.stringify({ templates: index }, null, 2) + '\n');

const catalogTs = `/**
 * GENERATED by scripts/gen-template-presets.mjs — do not edit by hand.
 * Source data: templates/design-system/flowcv-replica-matrix.json.
 */
export const GENERATED_TEMPLATE_IDS = ${JSON.stringify(ids)} as const;

export const GENERATED_TEMPLATE_CATALOG = ${JSON.stringify(matrix, null, 2)};
`;
writeFileSync(join(ROOT, 'src/lib/generated/templateCatalog.generated.ts'), catalogTs);

const presetsTs = `/**
 * GENERATED by scripts/gen-template-presets.mjs — do not edit by hand.
 * The source of truth is templates/*.json; this static registry exists so
 * the client bundle inlines the presets without FS access.
 */
import type { ResumeCustomization } from '../../types/resumeCustomization';

export interface GeneratedPreset {
  id: string;
  name: string;
  tagline?: string;
  category?: string;
  customization: ResumeCustomization;
}

export const GENERATED_TEMPLATE_PRESETS: GeneratedPreset[] = ${JSON.stringify(registryEntries, null, 2)};
`;
writeFileSync(join(ROOT, 'src/lib/generated/templatePresets.generated.ts'), presetsTs);
console.log(`generated ${index.length} FlowCV-matched templates + reusable design-system JSON`);
