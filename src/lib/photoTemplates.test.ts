import { describe, it, expect } from 'vitest';
import { RESUME_TEMPLATES, initialsFor, templateArchetypeTags, templateIsPhotoCapable } from './resumeDesign';
import { HARMONIC_PALETTES } from '../data/colorPalettes';

describe('editorial template system', () => {
  it('all 54 templates use a validated five-role harmonic Japanese colorway', () => {
    const harmonicPrimaries = new Set(HARMONIC_PALETTES.map((p) => p.primary.toLowerCase()));
    for (const tpl of RESUME_TEMPLATES) {
      const colors = tpl.config.paletteColors;
      expect(colors, `${tpl.id} palette`).toBeDefined();
      expect(colors?.primary?.toLowerCase(), `${tpl.id} accent/palette primary`).toBe(tpl.config.accentColor.toLowerCase());
      expect(harmonicPrimaries.has(tpl.config.accentColor.toLowerCase()), `${tpl.id} accent ${tpl.config.accentColor} must come from the harmonic palette library`).toBe(true);
      for (const key of ['accent', 'sidebarBg', 'sidebarText', 'tintedBg'] as const) {
        expect(colors?.[key], `${tpl.id} ${key}`).toMatch(/^#[0-9a-fA-F]{6}$/);
      }
    }
  });

  it('sidebar-circle templates are exactly the dark-sidebar archetype', () => {
    const sidebarCircle = RESUME_TEMPLATES.filter((t) => t.config.photoLayout === 'sidebar-circle').map((t) => t.id);
    expect(sidebarCircle).toContain('atlantic-split');
    expect(sidebarCircle).toContain('emerald-split');
    for (const id of sidebarCircle) {
      const tpl = RESUME_TEMPLATES.find((t) => t.id === id)!;
      expect(tpl.config.columns).toBe('two');
      expect(tpl.config.headerPosition).toBe('left');
    }
  });

  it('classic ATS templates never render a photo slot', () => {
    for (const id of ['classic-ats', 'harvard-academic', 'silicon-compact', 'research-vita']) {
      const tpl = RESUME_TEMPLATES.find((t) => t.id === id)!;
      expect(tpl.config.photoLayout ?? 'none', `${id} must stay ATS-pure`).toBe('none');
    }
  });

  it('nordic-clean and geneva-minimal use the header-right photo archetype', () => {
    for (const id of ['nordic-clean', 'geneva-minimal']) {
      expect(RESUME_TEMPLATES.find((t) => t.id === id)!.config.photoLayout).toBe('header-right');
    }
  });

  it('archetype tags cover photo / ats-pure for every template exactly once', () => {
    for (const tpl of RESUME_TEMPLATES) {
      const tags = templateArchetypeTags(tpl);
      const photoish = tags.includes('photo') ? 1 : 0;
      const pure = tags.includes('ats-pure') ? 1 : 0;
      expect(photoish + pure, tpl.id).toBe(1);
      expect(templateIsPhotoCapable(tpl)).toBe(tags.includes('photo'));
    }
  });

  it('editorial typography stays inside the constrained accessible scale', () => {
    for (const tpl of RESUME_TEMPLATES) {
      const c = tpl.config;
      expect(c.baseFontPt, `${tpl.id} body`).toBeGreaterThanOrEqual(9);
      expect(c.baseFontPt, `${tpl.id} body`).toBeLessThanOrEqual(10);
      expect(c.baseFontPt + c.nameOffsetPt, `${tpl.id} name`).toBeGreaterThanOrEqual(22.5);
      expect(c.baseFontPt + c.nameOffsetPt, `${tpl.id} name`).toBeLessThanOrEqual(24);
      expect(c.baseFontPt + c.headingOffsetPt, `${tpl.id} headings`).toBeLessThanOrEqual(11.5);
    }
  });
});

describe('initialsFor monogram fallback', () => {
  it('builds two-letter monograms', () => {
    expect(initialsFor('Maya Chen')).toBe('MC');
    expect(initialsFor('Ada')).toBe('AD');
    expect(initialsFor('Jean-Luc Picard')).toBe('JP');
    expect(initialsFor('')).toBe('');
    expect(initialsFor('   ')).toBe('');
  });
});
