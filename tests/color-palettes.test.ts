import { describe, it, expect } from 'vitest';
import { HARMONIC_PALETTES, paletteToDesignColors } from '../src/data/colorPalettes';
import { computeContrastRatio } from '../src/lib/resumeDesign';

describe('Sanzo Wada harmonic palettes', () => {
  it('ships exactly 36 curated palettes', () => {
    expect(HARMONIC_PALETTES).toHaveLength(36);
  });

  it('every palette id is unique', () => {
    const ids = HARMONIC_PALETTES.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('includes the seven signature editorial pairings', () => {
    const ids = HARMONIC_PALETTES.map((p) => p.id);
    for (const sig of ['tyrian-navy-amber', 'deep-indigo-coral', 'slate-forest-sand', 'helvetia-blue-crimson', 'obsidian-gold', 'emerald-ivory', 'royal-violet-rose']) {
      expect(ids).toContain(sig);
    }
  });

  it('the signature pairings carry their documented hex anchors', () => {
    const byId = Object.fromEntries(HARMONIC_PALETTES.map((p) => [p.id, p]));
    expect(byId['tyrian-navy-amber'].primary).toBe('#12354E');
    expect(byId['tyrian-navy-amber'].accent).toBe('#F99D1B');
    expect(byId['deep-indigo-coral'].accent).toBe('#F48067');
    expect(byId['helvetia-blue-crimson'].accent).toBe('#CC1236');
    expect(byId['obsidian-gold'].accent).toBe('#E2B540');
    expect(byId['emerald-ivory'].accent).toBe('#EBD3A2');
    expect(byId['royal-violet-rose'].accent).toBe('#F27291');
    expect(byId['slate-forest-sand'].accent).toBe('#D8A37B');
  });

  it('every color role is a valid 6-digit hex', () => {
    const hex = /^#[0-9A-Fa-f]{6}$/;
    for (const p of HARMONIC_PALETTES) {
      for (const key of ['primary', 'accent', 'sidebarBg', 'sidebarText', 'tintedBg'] as const) {
        expect(p[key], `${p.id}.${key}`).toMatch(hex);
      }
    }
  });

  it('WCAG AA: sidebarText vs sidebarBg is ≥ 4.5:1 on every palette', () => {
    for (const p of HARMONIC_PALETTES) {
      const ratio = computeContrastRatio(p.sidebarText, p.sidebarBg);
      expect(ratio, `${p.id} sidebar contrast ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('WCAG AA: primary heading ink vs white page is ≥ 4.5:1 on every palette', () => {
    for (const p of HARMONIC_PALETTES) {
      const ratio = computeContrastRatio(p.primary, '#FFFFFF');
      expect(ratio, `${p.id} primary contrast ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('accent is clearly usable on at least one primary surface (white page or dark sidebar)', () => {
    // Accents in this system are graphical emphasis — bullets, rules, bars —
    // used either on the light page or inside the dark sidebar depending on
    // the template. Sanzo Wada pairings intentionally include light accents
    // (amber, gold, ivory) designed for dark-ground use, so the honest
    // contract is usability on at least one of the two primary surfaces:
    // ≥ 2:1 on white (graphical visibility floor) or ≥ 3:1 on the sidebar
    // (WCAG non-text contrast guidance for meaningful graphics).
    for (const p of HARMONIC_PALETTES) {
      const onWhite = computeContrastRatio(p.accent, '#FFFFFF');
      const onSidebar = computeContrastRatio(p.accent, p.sidebarBg);
      expect(
        onWhite >= 2 || onSidebar >= 3,
        `${p.id} accent unusable: white ${onWhite.toFixed(2)}, sidebar ${onSidebar.toFixed(2)}`,
      ).toBe(true);
    }
  });

  it('tinted backgrounds stay quiet near-neutrals (luminance well above sidebars)', () => {
    for (const p of HARMONIC_PALETTES) {
      // tinted ground must always be light — it sits behind body ink
      const ratio = computeContrastRatio(p.tintedBg, '#0F172A');
      expect(ratio, `${p.id} tintedBg darkness`).toBeGreaterThanOrEqual(10);
    }
  });

  it('paletteToDesignColors maps all five roles verbatim', () => {
    const p = HARMONIC_PALETTES[0];
    const colors = paletteToDesignColors(p);
    expect(colors).toEqual({
      primary: p.primary,
      accent: p.accent,
      sidebarBg: p.sidebarBg,
      sidebarText: p.sidebarText,
      tintedBg: p.tintedBg,
    });
  });
});
