import { describe, it, expect } from 'vitest';
import { RESUME_TEMPLATES, initialsFor, templateArchetypeTags, templateIsPhotoCapable } from './resumeDesign';

describe('editorial template system', () => {
  it('all 50 templates carry validated five-role measured colors', () => {
    for (const tpl of RESUME_TEMPLATES) {
      const colors = tpl.config.paletteColors;
      expect(colors, `${tpl.id} palette`).toBeDefined();
      expect(colors?.primary?.toLowerCase(), `${tpl.id} accent/palette primary`).toBe(tpl.config.accentColor.toLowerCase());
      for (const key of ['accent', 'sidebarBg', 'sidebarText', 'tintedBg'] as const) {
        expect(colors?.[key], `${tpl.id} ${key}`).toMatch(/^#[0-9a-fA-F]{6}$/);
      }
    }
  });

  it('sidebar-circle templates are exactly the dark-sidebar archetype', () => {
    const sidebarCircle = RESUME_TEMPLATES.filter((t) => t.config.photoLayout === 'sidebar-circle').map((t) => t.id);
    expect(sidebarCircle).toContain('atlantic-split');
    expect(sidebarCircle).toContain('designer');
    for (const id of sidebarCircle) {
      const tpl = RESUME_TEMPLATES.find((t) => t.id === id)!;
      expect(tpl.config.columns).toBe('two');
      expect(tpl.config.headerPosition).toBe('left');
    }
  });

  it('classic ATS templates never render a photo slot', () => {
    for (const id of ['classic-ats', 'executive-minimal', 'true-blue', 'tech-mono']) {
      const tpl = RESUME_TEMPLATES.find((t) => t.id === id)!;
      expect(tpl.config.photoLayout ?? 'none', `${id} must stay ATS-pure`).toBe('none');
    }
  });

  it('top-header photo templates use the header-right photo archetype', () => {
    for (const id of ['atlantic-crest', 'mercury-flow']) {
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
      expect(c.baseFontPt, `${tpl.id} body`).toBeLessThanOrEqual(12);
      expect(c.baseFontPt + c.nameOffsetPt, `${tpl.id} name`).toBeGreaterThanOrEqual(17.5);
      expect(c.baseFontPt + c.nameOffsetPt, `${tpl.id} name`).toBeLessThanOrEqual(30.5);
      expect(c.baseFontPt + c.headingOffsetPt, `${tpl.id} headings`).toBeLessThanOrEqual(16);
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
