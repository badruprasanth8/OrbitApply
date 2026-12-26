/**
 * Generate the Japanese-editorial template system.
 *
 * Source inputs are reusable design-system concepts (colorways, archetypes,
 * typography voices, density rules). Outputs are committed, reusable artifacts:
 *   templates/design-system/*.json          — inspectable/reusable design data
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

const paletteModule = await bundle('src/data/colorPalettes.ts', join(tmpdir(), 'orbit-palettes-bundle.mjs'));
const bridgeModule = await bundle('src/types/resumeCustomization.ts', join(tmpdir(), 'orbit-cust-bundle.mjs'));
const defaultsModule = await bundle('src/lib/resumeDesignDefaults.ts', join(tmpdir(), 'orbit-design-defaults-bundle.mjs'));
const { HARMONIC_PALETTES, paletteToDesignColors } = paletteModule;
const { customizationFromLegacy } = bridgeModule;
const { baseResumeConfig } = defaultsModule;

const palettes = new Map(HARMONIC_PALETTES.map((p) => [p.id, p]));

const readJson = (path) => JSON.parse(readFileSync(join(ROOT, path), 'utf8'));
const colorwayDocument = readJson('templates/design-system/japanese-colorways.json');
const archetypeDocument = readJson('templates/design-system/layout-archetypes.json');
const typographyDocument = readJson('templates/design-system/typography-voices.json');
const legacyDocument = readJson('templates/design-system/legacy-template-map.json');

const COLORWAYS = colorwayDocument.colorways;

const STANDARD_ORDER = ['summary', 'experience', 'skills', 'education', 'projects', 'certificates', 'languages', 'awards'];

const ARCHETYPES = archetypeDocument.archetypes.map((a) => ({
  ...a,
  tagline: (colorway) => String(a.taglineTemplate ?? '{colorwayFullName}')
    .replaceAll('{colorwayFullName}', colorway.fullName)
    .replaceAll('{colorwayLowerName}', colorway.name.toLowerCase())
    .replaceAll('{colorwayName}', colorway.name),
}));

const LEGACY = legacyDocument.map;

const VOICES = typographyDocument.voices;
const VOICE_RULES = typographyDocument.voiceRules ?? {};

function voiceFor(archetype, colorIndex) {
  const rule = VOICE_RULES[archetype.id] ?? 'gothic';
  if (rule === 'alternate-hybrid-mincho') return colorIndex % 2 ? 'mincho' : 'hybrid';
  return rule;
}

function categoryFor(archetype, colorIndex, legacy) {
  if (legacy?.category) return legacy.category;
  if (archetype.id === 'zen-editorial') return ['Executive', 'International', 'Creative'][colorIndex % 3];
  if (archetype.id === 'right-sidebar') return colorIndex % 3 === 0 ? 'Creative' : 'Modern';
  if (archetype.id === 'masthead-band') return ['Creative', 'Executive', 'Modern'][colorIndex % 3];
  if (archetype.id === 'compact-grid') return colorIndex % 4 === 0 ? 'Modern' : 'Technical';
  return archetype.category;
}

function variantOverrides(archetype, colorIndex) {
  const overrides = {};
  for (const [key, values] of Object.entries(archetype.variantRules ?? {})) {
    if (Array.isArray(values) && values.length) overrides[key] = values[colorIndex % values.length];
  }
  return overrides;
}

function configFor(entry) {
  const palette = palettes.get(entry.colorwayDef.paletteId);
  if (!palette) throw new Error(`unknown palette ${entry.colorwayDef.paletteId}`);
  const voice = VOICES[entry.voice];
  const archDesign = entry.archetypeDef.design;
  return baseResumeConfig({
    templateId: entry.id,
    ...archDesign,
    ...variantOverrides(entry.archetypeDef, entry.colorIndex),
    fontFamily: voice.fontFamily,
    headingFontFamily: voice.headingFontFamily,
    accentColor: palette.primary,
    paletteColors: paletteToDesignColors(palette),
    sectionOrder: [...(archDesign.sectionOrder ?? STANDARD_ORDER)],
    hiddenSections: [],
    accentTargets: { ...(archDesign.accentTargets ?? {}) },
    footer: { show: false, pageNumbers: true, text: '', includeName: false, ...(archDesign.footer ?? {}) },
  });
}

const matrix = [];
for (const archetype of ARCHETYPES) {
  COLORWAYS.forEach((colorway, colorIndex) => {
    const legacy = LEGACY[`${archetype.id}:${colorway.id}`];
    const id = legacy?.id ?? `${colorway.id}-${archetype.suffix}`;
    const voice = voiceFor(archetype, colorIndex);
    const entry = {
      id,
      name: legacy?.name ?? `${colorway.name} ${archetype.marketName}`,
      tagline: archetype.tagline(colorway),
      category: categoryFor(archetype, colorIndex, legacy),
      colorway: colorway.id,
      archetype: archetype.id,
      voice,
      density: archetype.id === 'compact-grid' ? 'compact' : archetype.id === 'zen-editorial' ? 'airy' : 'regular',
      photoCapable: (archetype.design.photoLayout ?? 'none') !== 'none' && variantOverrides(archetype, colorIndex).photoLayout !== 'none',
      legacyId: legacy ? id : null,
      designNotes: [colorway.principle, archetype.description, VOICES[voice].note],
      archetypeDef: archetype,
      colorwayDef: colorway,
      colorIndex,
    };
    entry.config = configFor(entry);
    // photo capability must be evaluated after variant overrides
    entry.photoCapable = (entry.config.photoLayout ?? 'none') !== 'none';
    matrix.push(entry);
  });
}

if (matrix.length !== 54) throw new Error(`expected 54 templates, got ${matrix.length}`);
const ids = matrix.map((t) => t.id);
if (new Set(ids).size !== ids.length) throw new Error('duplicate template id in generated matrix');
for (const required of ['classic-ats', 'atlantic-split', 'editorial-slate', 'tech-mono', 'executive-minimal']) {
  if (!ids.includes(required)) throw new Error(`legacy compatibility id missing: ${required}`);
}

mkdirSync(join(ROOT, 'templates', 'design-system'), { recursive: true });
mkdirSync(join(ROOT, 'src', 'lib', 'generated'), { recursive: true });

if (COLORWAYS.length !== 9) throw new Error(`expected 9 colorways, got ${COLORWAYS.length}`);
if (ARCHETYPES.length !== 6) throw new Error(`expected 6 archetypes, got ${ARCHETYPES.length}`);
for (const [id, voice] of Object.entries(VOICES)) {
  if (!voice.fontFamily || !voice.headingFontFamily) throw new Error(`typography voice ${id} is incomplete`);
}

writeFileSync(join(ROOT, 'templates/design-system/sanzo-wada-palettes.json'), JSON.stringify({
  schemaVersion: 1,
  source: 'src/data/colorPalettes.ts',
  palettes: HARMONIC_PALETTES,
}, null, 2) + '\n');
writeFileSync(join(ROOT, 'templates/design-system/catalog-matrix.json'), JSON.stringify({
  schemaVersion: 1,
  templateCount: matrix.length,
  generation: '9 Japanese colorways × 6 layout archetypes = 54 curated templates; legacy ids are preserved as compatibility anchors.',
  templates: matrix.map(({ archetypeDef, colorwayDef, colorIndex, config, ...t }) => ({ ...t, config })),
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
 * Source data: templates/design-system/*.json.
 */
export const GENERATED_TEMPLATE_IDS = ${JSON.stringify(ids)} as const;

export const GENERATED_TEMPLATE_CATALOG = ${JSON.stringify(matrix.map(({ archetypeDef, colorwayDef, colorIndex, ...t }) => ({ ...t, config: t.config })), null, 2)};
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
console.log(`generated ${index.length} Japanese-inspired templates + reusable design-system JSON`);
