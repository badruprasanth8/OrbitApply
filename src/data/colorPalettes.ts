/**
 * Curated harmonic color palettes — 36 two- and three-color editorial
 * combinations inspired by Sanzo Wada's "A Dictionary of Color Combinations".
 *
 * Each palette carries the five roles the resume renderer consumes:
 *   primary    — headings / name ink (must contrast ≥ 4.5 on white)
 *   accent     — highlight ink: rules, bullets, links, emphasis
 *   sidebarBg  — full-bleed sidebar / banner fill (must contrast ≥ 4.5
 *                against sidebarText)
 *   sidebarText— ink rendered on sidebarBg
 *   tintedBg   — subtle tinted panel background (soft-tint sections,
 *                table stripes) — always a quiet near-neutral derived to
 *                harmonize with the pair
 *
 * Every palette is WCAG-AA contrast-checked in tests/colorPalettes.test.ts —
 * a palette that fails contrast cannot ship.
 */
export interface HarmonicPalette {
  id: string;
  name: string;
  /** wada-combination spirit: 'duo' pairs ink+accent, 'trio' adds the tinted ground */
  kind: 'duo' | 'trio';
  primary: string;
  accent: string;
  sidebarBg: string;
  sidebarText: string;
  tintedBg: string;
}

export const HARMONIC_PALETTES: HarmonicPalette[] = [
  // ---- the seven signature editorial pairings ---------------------------
  { id: 'tyrian-navy-amber', name: 'Tyrian Navy & Amber', kind: 'trio', primary: '#12354E', accent: '#F99D1B', sidebarBg: '#12354E', sidebarText: '#FFFFFF', tintedBg: '#FDF3E3' },
  { id: 'deep-indigo-coral', name: 'Deep Indigo & Coral', kind: 'trio', primary: '#051230', accent: '#F48067', sidebarBg: '#051230', sidebarText: '#FFFFFF', tintedBg: '#FDF0ED' },
  { id: 'slate-forest-sand', name: 'Slate Forest & Sand', kind: 'trio', primary: '#112F2C', accent: '#D8A37B', sidebarBg: '#112F2C', sidebarText: '#FFFFFF', tintedBg: '#F9F1E9' },
  { id: 'helvetia-blue-crimson', name: 'Helvetia Blue & Crimson', kind: 'trio', primary: '#005B8D', accent: '#CC1236', sidebarBg: '#005B8D', sidebarText: '#FFFFFF', tintedBg: '#F2F7FB' },
  { id: 'obsidian-gold', name: 'Obsidian & Gold', kind: 'trio', primary: '#111314', accent: '#E2B540', sidebarBg: '#111314', sidebarText: '#F5EFDD', tintedBg: '#FBF6E9' },
  { id: 'emerald-ivory', name: 'Emerald & Ivory', kind: 'trio', primary: '#1A7444', accent: '#EBD3A2', sidebarBg: '#1A7444', sidebarText: '#FFFFFF', tintedBg: '#F5F3E8' },
  { id: 'royal-violet-rose', name: 'Royal Violet & Rose', kind: 'trio', primary: '#4F4086', accent: '#F27291', sidebarBg: '#4F4086', sidebarText: '#FFFFFF', tintedBg: '#F9F0F4' },

  // ---- twenty-nine additional harmonious combinations -------------------
  { id: 'oxblood-cream', name: 'Oxblood & Cream', kind: 'duo', primary: '#5C1A1B', accent: '#C9A86A', sidebarBg: '#5C1A1B', sidebarText: '#F7F0E1', tintedBg: '#FAF4E8' },
  { id: 'prussian-mustard', name: 'Prussian Blue & Mustard', kind: 'trio', primary: '#10316B', accent: '#D9A40B', sidebarBg: '#10316B', sidebarText: '#FFFFFF', tintedBg: '#FBF5E1' },
  { id: 'forest-brass', name: 'Forest & Brass', kind: 'trio', primary: '#22432B', accent: '#B08D3C', sidebarBg: '#22432B', sidebarText: '#FFFFFF', tintedBg: '#F4F3E9' },
  { id: 'aubergine-chartreuse', name: 'Aubergine & Chartreuse', kind: 'trio', primary: '#4A2040', accent: '#A8B65A', sidebarBg: '#4A2040', sidebarText: '#FFFFFF', tintedBg: '#F7F5E9' },
  { id: 'charcoal-apricot', name: 'Charcoal & Apricot', kind: 'trio', primary: '#2A2A2E', accent: '#F2A65E', sidebarBg: '#2A2A2E', sidebarText: '#FFFFFF', tintedBg: '#FDF3EA' },
  { id: 'midnight-celadon', name: 'Midnight & Celadon', kind: 'trio', primary: '#16232E', accent: '#7FB69E', sidebarBg: '#16232E', sidebarText: '#FFFFFF', tintedBg: '#F0F7F4' },
  { id: 'espresso-caramel', name: 'Espresso & Caramel', kind: 'trio', primary: '#33241C', accent: '#C98B4B', sidebarBg: '#33241C', sidebarText: '#F9F1E7', tintedBg: '#FAF2E9' },
  { id: 'sapphire-tangerine', name: 'Sapphire & Tangerine', kind: 'trio', primary: '#1D3F8F', accent: '#EE7B30', sidebarBg: '#1D3F8F', sidebarText: '#FFFFFF', tintedBg: '#FDF1E8' },
  { id: 'pine-copper', name: 'Pine & Copper', kind: 'trio', primary: '#1D4038', accent: '#B3693F', sidebarBg: '#1D4038', sidebarText: '#FFFFFF', tintedBg: '#F5EFE9' },
  { id: 'garnet-sage', name: 'Garnet & Sage', kind: 'trio', primary: '#6E1423', accent: '#9CAF88', sidebarBg: '#6E1423', sidebarText: '#FFFFFF', tintedBg: '#F6F5EC' },
  { id: 'steel-marigold', name: 'Steel & Marigold', kind: 'trio', primary: '#30455C', accent: '#EFA93A', sidebarBg: '#30455C', sidebarText: '#FFFFFF', tintedBg: '#FDF6E7' },
  { id: 'wine-blush', name: 'Wine & Blush', kind: 'duo', primary: '#641E33', accent: '#E8A0A8', sidebarBg: '#641E33', sidebarText: '#FFFFFF', tintedBg: '#FBF0F1' },
  { id: 'teal-rust', name: 'Teal & Rust', kind: 'trio', primary: '#14555A', accent: '#C0562F', sidebarBg: '#14555A', sidebarText: '#FFFFFF', tintedBg: '#F5EEE9' },
  { id: 'cobalt-lemon', name: 'Cobalt & Lemon', kind: 'trio', primary: '#0052CC', accent: '#E8C51E', sidebarBg: '#0052CC', sidebarText: '#FFFFFF', tintedBg: '#FBF7E2' },
  { id: 'umber-turquoise', name: 'Umber & Turquoise', kind: 'trio', primary: '#4F3222', accent: '#3FA7A0', sidebarBg: '#4F3222', sidebarText: '#FFFFFF', tintedBg: '#F0F7F6' },
  { id: 'indigo-vermilion', name: 'Indigo & Vermilion', kind: 'trio', primary: '#2B2D77', accent: '#E14E2B', sidebarBg: '#2B2D77', sidebarText: '#FFFFFF', tintedBg: '#FAEEE9' },
  { id: 'moss-terracotta', name: 'Moss & Terracotta', kind: 'trio', primary: '#3E4A26', accent: '#C56B4A', sidebarBg: '#3E4A26', sidebarText: '#FFFFFF', tintedBg: '#F7F1EB' },
  { id: 'plum-mint', name: 'Plum & Mint', kind: 'trio', primary: '#58355E', accent: '#8ED1B2', sidebarBg: '#58355E', sidebarText: '#FFFFFF', tintedBg: '#F2F9F5' },
  { id: 'graphite-sky', name: 'Graphite & Sky', kind: 'trio', primary: '#2B3238', accent: '#6FA8DC', sidebarBg: '#2B3238', sidebarText: '#FFFFFF', tintedBg: '#F1F7FC' },
  { id: 'burgundy-olive', name: 'Burgundy & Olive', kind: 'trio', primary: '#5B1F2E', accent: '#8C8A42', sidebarBg: '#5B1F2E', sidebarText: '#FFFFFF', tintedBg: '#F7F5EA' },
  { id: 'marine-peach', name: 'Marine & Peach', kind: 'trio', primary: '#123B5C', accent: '#F4A988', sidebarBg: '#123B5C', sidebarText: '#FFFFFF', tintedBg: '#FDF2ED' },
  { id: 'cypress-maize', name: 'Cypress & Maize', kind: 'trio', primary: '#274D3D', accent: '#E5C04B', sidebarBg: '#274D3D', sidebarText: '#FFFFFF', tintedBg: '#FBF6E4' },
  { id: 'onyx-jade', name: 'Onyx & Jade', kind: 'trio', primary: '#1A1C1E', accent: '#4FA98A', sidebarBg: '#1A1C1E', sidebarText: '#FFFFFF', tintedBg: '#F0F8F4' },
  { id: 'saffron-ink', name: 'Saffron & Ink', kind: 'duo', primary: '#232B36', accent: '#E8930C', sidebarBg: '#232B36', sidebarText: '#FFFFFF', tintedBg: '#FDF4E3' },
  { id: 'lapis-coraline', name: 'Lapis & Coraline', kind: 'trio', primary: '#2C4A9E', accent: '#F2756A', sidebarBg: '#2C4A9E', sidebarText: '#FFFFFF', tintedBg: '#FDF0EF' },
  { id: 'fern-clay', name: 'Fern & Clay', kind: 'trio', primary: '#386150', accent: '#C17C56', sidebarBg: '#386150', sidebarText: '#FFFFFF', tintedBg: '#F7F1EC' },
  { id: 'auburn-glacier', name: 'Auburn & Glacier', kind: 'trio', primary: '#5F2A16', accent: '#7EB6C9', sidebarBg: '#5F2A16', sidebarText: '#FFFFFF', tintedBg: '#F1F8FA' },
  { id: 'regatta-flame', name: 'Regatta & Flame', kind: 'trio', primary: '#134E6F', accent: '#E8601C', sidebarBg: '#134E6F', sidebarText: '#FFFFFF', tintedBg: '#FCEEE5' },
  { id: 'mulberry-honeydew', name: 'Mulberry & Honeydew', kind: 'trio', primary: '#6C2E4A', accent: '#B8C98A', sidebarBg: '#6C2E4A', sidebarText: '#FFFFFF', tintedBg: '#F8F6EC' },
];

/**
 * Apply a palette across the five design color roles in one shot — the
 * single interactive contract of the swatch grid.
 */
export function paletteToDesignColors(p: HarmonicPalette): {
  primary: string;
  accent: string;
  sidebarBg: string;
  sidebarText: string;
  tintedBg: string;
} {
  return {
    primary: p.primary,
    accent: p.accent,
    sidebarBg: p.sidebarBg,
    sidebarText: p.sidebarText,
    tintedBg: p.tintedBg,
  };
}
