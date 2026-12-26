import { describe, it, expect } from 'vitest';
import type { ResumeProfile } from '../types';
import { DEMO_PROFILE, EMPTY_PROFILE } from '../data/defaults';
import {
  RESUME_TEMPLATES,
  STUDIO_ACCENT_SWATCHES,
  CURATED_ACCENT_SWATCHES,
  DEFAULT_RESUME_DESIGN,
  clampDesignConfig,
  getAutoContrastInk,
  computeContrastRatio,
  computeAutoFitConfig,
  estimateA4PageFillPct,
  enhanceBulletWithAi,
  createHistoryStack,
  exportResumeAsStandaloneHtml,
} from './resumeDesign';
import {
  CUSTOM_PRESETS_STORAGE_KEY,
  loadCustomPresets,
  addCustomPreset,
  deleteCustomPreset,
} from './customPresets';

function makeDenseProfile(): ResumeProfile {
  return {
    ...DEMO_PROFILE,
    approved: false,
    experience: Array.from({ length: 7 }).map((_, i) => ({
      id: `dense-${i}`,
      role: `Senior Engineering Role Number ${i}`,
      company: `Very Large Technology Corporation ${i}`,
      duration: '2018 — Present',
      highlights: Array.from({ length: 5 }).map(
        (_, j) =>
          `Architected and delivered a comprehensive distributed systems initiative spanning multiple cross functional teams delivering significant measurable outcomes across the entire organization number ${j}`
      ),
    })),
  };
}

describe('TC-02 — template configs & WCAG AA auto-contrast', () => {
  it('all 50 measured FlowCV replica templates produce valid clamped configs', () => {
    expect(RESUME_TEMPLATES).toHaveLength(50);
    const ids = RESUME_TEMPLATES.map((t) => t.id);
    expect(new Set(ids).size).toBe(50);
    const categories = new Set(RESUME_TEMPLATES.map((t) => t.category));
    for (const cat of ['Simple', 'Modern', 'Creative', 'Executive']) {
      expect(categories.has(cat as never), 'category ' + cat + ' represented').toBe(true);
    }
    // every category stays meaningfully represented in the ordered top-50 replica set
    const counts: Record<string, number> = {};
    for (const t of RESUME_TEMPLATES) counts[t.category] = (counts[t.category] ?? 0) + 1;
    for (const cat of ['Simple', 'Modern', 'Creative', 'Executive']) {
      expect(counts[cat], `category ${cat}`).toBeGreaterThanOrEqual(2);
    }
    // reusable measured matrix metadata: one shared FlowCV colorway source and four structural archetypes
    expect(new Set(RESUME_TEMPLATES.map((t) => t.colorway)).size).toBe(1);
    expect(new Set(RESUME_TEMPLATES.map((t) => t.archetype)).size).toBe(4);
    expect(new Set(RESUME_TEMPLATES.map((t) => `${t.colorway}:${t.archetype}:${t.id}`)).size).toBe(50);
    // backwards-compatible original five ids still present
    for (const legacy of ['classic-ats', 'atlantic-split', 'editorial-slate', 'tech-mono', 'executive-minimal']) {
      expect(ids).toContain(legacy);
    }
    for (const t of RESUME_TEMPLATES) {
      const clamped = clampDesignConfig(t.config);
      expect(clamped.templateId).toBe(t.id);
      expect(clamped.baseFontPt).toBeGreaterThanOrEqual(8.5);
      expect(clamped.baseFontPt).toBeLessThanOrEqual(12);
      expect(clamped.leftColumnPct).toBeGreaterThanOrEqual(25);
      expect(clamped.leftColumnPct).toBeLessThanOrEqual(75);
      expect(clamped.marginXMm).toBeGreaterThanOrEqual(10);
      expect(clamped.lineHeight).toBeGreaterThanOrEqual(1.15);
      expect(clamped.sectionOrder.length).toBeGreaterThan(0);
    }
    expect(DEFAULT_RESUME_DESIGN.templateId).toBe('atlantic-split');
  });

  it('getAutoContrastInk chooses the strongest ink and reaches AA whenever physically possible', () => {
    const accents = [...RESUME_TEMPLATES.map((t) => t.config.accentColor), ...STUDIO_ACCENT_SWATCHES];
    for (const accent of accents) {
      const ink = getAutoContrastInk(accent);
      const ratio = computeContrastRatio(accent, ink);
      const whiteRatio = computeContrastRatio(accent, '#FFFFFF');
      const darkRatio = computeContrastRatio(accent, '#0F172A');
      expect(ratio, `${accent} vs ${ink}`).toBe(Math.max(whiteRatio, darkRatio));
      // Some measured mid-tone accent backgrounds have no mathematically
      // possible AA ink against either white or black. When AA is possible,
      // the selector must choose it; the renderer avoids those mid-tones for
      // text-bearing fills or darkens text accents separately.
      if (Math.max(whiteRatio, darkRatio) >= 4.5) {
        expect(ratio, `${accent} vs ${ink}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('computeContrastRatio is symmetric and sane at extremes', () => {
    expect(computeContrastRatio('#FFFFFF', '#000000')).toBeCloseTo(21, 0);
    expect(computeContrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 0);
    expect(computeContrastRatio('#FFFFFF', '#FFFFFF')).toBeCloseTo(1, 1);
  });
});

describe('TC-03 — clampDesignConfig bounds & A4 page fill transitions', () => {
  it('clamps out-of-range numeric fields into spec bounds', () => {
    const clamped = clampDesignConfig({
      baseFontPt: 20,
      leftColumnPct: 5,
      marginXMm: 99,
      marginYMm: 1,
      lineHeight: 4,
      nameOffsetPt: 99,
      headingOffsetPt: 0,
    });
    expect(clamped.baseFontPt).toBeLessThanOrEqual(12);
    expect(clamped.baseFontPt).toBeGreaterThanOrEqual(8.5);
    expect(clamped.leftColumnPct).toBe(20);
    expect(clamped.marginXMm).toBeLessThanOrEqual(26);
    expect(clamped.marginYMm).toBe(10);
    expect(clamped.lineHeight).toBeLessThanOrEqual(1.6);
    expect(clamped.nameOffsetPt).toBeLessThanOrEqual(18);
    expect(clamped.headingOffsetPt).toBeGreaterThanOrEqual(0);
  });

  it('empty resume is light, populated demo is optimal, dense oversized is overflow', () => {
    const design = clampDesignConfig(DEFAULT_RESUME_DESIGN);
    const light = estimateA4PageFillPct({ ...EMPTY_PROFILE, approved: false }, design);
    expect(light.status).toBe('light');
    expect(light.fillPct).toBeLessThan(35);
    expect(light.pages).toBe(1);

    const optimal = estimateA4PageFillPct({ ...DEMO_PROFILE, approved: false }, design);
    expect(optimal.status).toBe('optimal');
    expect(optimal.fillPct).toBeGreaterThanOrEqual(35);
    expect(optimal.fillPct).toBeLessThanOrEqual(100);

    const denseDesign = clampDesignConfig({ ...design, baseFontPt: 12, lineHeight: 1.6, marginXMm: 24, marginYMm: 24, columns: 'one', headerPosition: 'top' });
    const overflow = estimateA4PageFillPct(makeDenseProfile(), denseDesign);
    expect(overflow.status).toBe('overflow');
    expect(overflow.fillPct).toBeGreaterThan(100);
    expect(overflow.pages).toBeGreaterThanOrEqual(2);
  });
});

describe('TC-04 — createHistoryStack undo/redo semantics', () => {
  it('push, undo, redo, branch truncation and boundary guards', () => {
    let h = createHistoryStack(1);
    expect(h.present).toBe(1);
    expect(h.canUndo).toBe(false);
    expect(h.canRedo).toBe(false);

    h = h.push(2).push(3);
    expect(h.present).toBe(3);
    expect(h.canUndo).toBe(true);

    h = h.undo();
    expect(h.present).toBe(2);
    expect(h.canRedo).toBe(true);

    h = h.undo();
    expect(h.present).toBe(1);
    expect(h.canUndo).toBe(false);
    // boundary: undo at bottom is a no-op
    const bottom = h.undo();
    expect(bottom.present).toBe(1);

    h = h.redo();
    expect(h.present).toBe(2);
    // branch truncation: pushing after undo clears the redo future
    h = h.push(99);
    expect(h.present).toBe(99);
    expect(h.canRedo).toBe(false);
    // boundary: redo at top is a no-op
    expect(h.redo().present).toBe(99);
  });
});

describe('TC-05 — inline AI bullet enhancers', () => {
  const skills = ['typescript', 'react', 'kubernetes'];

  it('verbs replaces weak openings with strong ATS verbs', () => {
    expect(enhanceBulletWithAi('worked on the payment pipeline', 'verbs', skills)).toMatch(/^Engineered /);
    expect(enhanceBulletWithAi('helped with migrations', 'verbs', skills)).toMatch(/^Accelerated /);
    expect(enhanceBulletWithAi('responsible for the frontend team', 'verbs', skills)).toMatch(/^Spearheaded /);
    expect(enhanceBulletWithAi('did performance tuning', 'verbs', skills)).toMatch(/^Delivered /);
    expect(enhanceBulletWithAi('made a dashboard', 'verbs', skills)).toMatch(/^Architected /);
    const strong = ['Architected', 'Spearheaded', 'Engineered', 'Accelerated', 'Delivered'];
    for (const weak of ['Worked on infra', 'Helped with deploys', 'Responsible for testing']) {
      const out = enhanceBulletWithAi(weak, 'verbs', skills);
      expect(strong.some((v) => out.startsWith(v))).toBe(true);
    }
  });

  it('quantify adds measurable impact framing to unquantified bullets', () => {
    const out = enhanceBulletWithAi('Improved the onboarding flow', 'quantify', skills);
    expect(out.length).toBeGreaterThan('Improved the onboarding flow'.length);
    expect(out).toMatch(/quantify|impact|%|measurable/i);
    // already quantified bullets pass through untouched
    const metric = 'Reduced API latency by 42%';
    expect(enhanceBulletWithAi(metric, 'quantify', skills)).toBe(metric);
  });

  it('keywords weaves missing top profile skills into the bullet', () => {
    const out = enhanceBulletWithAi('Built internal tooling', 'keywords', skills);
    expect(out).toContain('using');
    expect(skills.some((s) => out.toLowerCase().includes(s))).toBe(true);
    // bullet already containing all skills passes through
    const covered = 'Built typescript react kubernetes tooling';
    expect(enhanceBulletWithAi(covered, 'keywords', skills)).toBe(covered);
  });

  it('concise trims filler words for punchy readability', () => {
    const out = enhanceBulletWithAi('I basically worked in order to utilize various different tools', 'concise', skills);
    expect(out).not.toMatch(/basically/i);
    expect(out).not.toMatch(/in order to/i);
    expect(out).not.toMatch(/various different/i);
    expect(out).not.toMatch(/utilize/i);
    expect(out.length).toBeLessThan('I basically worked in order to utilize various different tools'.length);
  });
});

describe('TC-06 — standalone HTML export', () => {
  it('outputs self-contained valid HTML with @page A4, mm margins and candidate name', () => {
    const html = exportResumeAsStandaloneHtml({ ...DEMO_PROFILE, approved: false }, clampDesignConfig(DEFAULT_RESUME_DESIGN));
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('@page');
    expect(html).toContain('size: A4');
    expect(html).toMatch(/\d+mm/);
    expect(html).toContain(DEMO_PROFILE.fullName);
    expect(html).toContain('</html>');
  });

  it('escapes all profile fields — no XSS injection possible', () => {
    const evil: ResumeProfile = {
      ...DEMO_PROFILE,
      approved: false,
      fullName: '<script>alert("xss")</script>',
      headline: '<img src=x onerror=alert(1)>',
      summary: 'evil <script>alert(1)</script> payload',
    };
    const html = exportResumeAsStandaloneHtml(evil, clampDesignConfig(DEFAULT_RESUME_DESIGN));
    expect(html).not.toContain('<script>alert');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;script&gt;');
  });
});

describe('TC-02b — rich customization fields clamp & flow into standalone HTML export', () => {
  it('clamps invalid enum values to safe defaults and preserves valid ones', () => {
    const clamped = clampDesignConfig({
      colorMode: 'banner',
      sidebarSide: 'right',
      headingStyle: 'pill',
      skillStyle: 'outline-tags',
      bulletStyle: 'timeline',
      datePosition: 'below',
      paperTint: 'warm-ivory',
      headingFontFamily: 'Playfair Display',
      hiddenSections: ['projects', 'awards'],
    });
    expect(clamped.colorMode).toBe('banner');
    expect(clamped.sidebarSide).toBe('right');
    expect(clamped.headingStyle).toBe('pill');
    expect(clamped.skillStyle).toBe('outline-tags');
    expect(clamped.bulletStyle).toBe('timeline');
    expect(clamped.datePosition).toBe('below');
    expect(clamped.paperTint).toBe('warm-ivory');
    expect(clamped.headingFontFamily).toBe('Playfair Display');
    expect(clamped.hiddenSections).toEqual(['projects', 'awards']);

    const bad = clampDesignConfig({
      colorMode: 'neon' as never,
      headingStyle: 'sparkle' as never,
      skillStyle: 'confetti' as never,
      paperTint: 'black' as never,
      headingFontFamily: 'Comic Sans' as never,
      accentColor: 'not-a-hex',
      hiddenSections: ['bogus' as never],
    });
    expect(bad.colorMode).toBe('accent');
    expect(bad.headingStyle).toBe('underline');
    expect(bad.skillStyle).toBe('soft-pills');
    expect(bad.paperTint).toBe('pure-white');
    expect(bad.headingFontFamily).toBe('DM Sans');
    expect(bad.accentColor).toBe('#16324F');
    expect(bad.hiddenSections).toEqual([]);
  });

  it('export reflects colorMode, paperTint, headingStyle, skillStyle, hiddenSections and fonts', () => {
    const profile = ({ ...DEMO_PROFILE, approved: false });
    profile.extraSections = [
      { id: 'p1', key: 'projects', title: 'Projects', items: [{ id: 'i1', heading: 'Orbit', subheading: 'OSS', date: '2024', description: 'Built a scanner' }] },
    ];
    const html = exportResumeAsStandaloneHtml(profile, clampDesignConfig({
      templateId: 'atlantic-crest',
      colorMode: 'banner',
      paperTint: 'warm-ivory',
      headingStyle: 'pill',
      skillStyle: 'compact-list',
      bulletStyle: 'dash',
      datePosition: 'below',
      headingFontFamily: 'Playfair Display',
      accentColor: '#200E32',
      hiddenSections: ['projects'],
    }));
    expect(html).toContain('#FCFBF7'); // warm ivory paper
    expect(html).toContain('class="band"'); // banner mode
    expect(html).toContain('Playfair Display');
    expect(html).toContain('column-count:2'); // compact-list skills
    expect(html).toContain('&mdash;'); // dash bullets / separators
    expect(html).not.toContain('>Projects<'); // hidden section omitted
    expect(html).toContain('border-radius:8pt'); // pill heading style
  });

  it('soft-tint export uses tinted band and inline-dots skills render as middot list', () => {
    const html = exportResumeAsStandaloneHtml(({ ...DEMO_PROFILE, approved: false }), clampDesignConfig({
      templateId: 'true-blue',
      colorMode: 'soft-tint',
      skillStyle: 'inline-dots',
      headingStyle: 'double-rule',
    }));
    expect(html).toContain('class="tintband"');
    expect(html).toContain('&middot;');
    expect(html).toContain('border-top:0.5pt solid');
  });
});

describe('TC-08 — overflow auto-fit helper', () => {
  it('steps margins down first, then line height, then base font — respecting minimums', () => {
    const start = clampDesignConfig({ ...DEFAULT_RESUME_DESIGN, marginXMm: 14, marginYMm: 14, lineHeight: 1.35, baseFontPt: 10 });
    const step1 = computeAutoFitConfig(start)!;
    expect(step1).not.toBeNull();
    expect(step1.marginXMm).toBe(12);
    expect(step1.marginYMm).toBe(12);
    expect(step1.lineHeight).toBe(start.lineHeight); // untouched while margins can still shrink

    // margins at minimum → line height steps down
    const minMargins = clampDesignConfig({ ...start, marginXMm: 10, marginYMm: 10, lineHeight: 1.35 });
    const step2 = computeAutoFitConfig(minMargins)!;
    expect(step2.marginXMm).toBe(10);
    expect(step2.lineHeight).toBeLessThan(1.35);
    expect(step2.lineHeight).toBeGreaterThanOrEqual(1.2);

    // line height at 1.2 floor → base font steps down
    const minLh = clampDesignConfig({ ...start, marginXMm: 10, marginYMm: 10, lineHeight: 1.2, baseFontPt: 10 });
    const step3 = computeAutoFitConfig(minLh)!;
    expect(step3.lineHeight).toBe(1.2);
    expect(step3.baseFontPt).toBeLessThan(10);
    expect(step3.baseFontPt).toBeGreaterThanOrEqual(8.5);

    // everything at minimums → null (no further fit possible)
    const exhausted = clampDesignConfig({ ...start, marginXMm: 10, marginYMm: 10, lineHeight: 1.2, baseFontPt: 8.5 });
    expect(computeAutoFitConfig(exhausted)).toBeNull();
  });

  it('output is always a valid clamped config preserving template identity', () => {
    for (const t of RESUME_TEMPLATES) {
      const next = computeAutoFitConfig(t.config);
      if (next) {
        expect(next.templateId).toBe(t.id);
        expect(next.marginXMm).toBeGreaterThanOrEqual(10);
        expect(next.marginYMm).toBeGreaterThanOrEqual(10);
        expect(next.lineHeight).toBeGreaterThanOrEqual(1.15);
      }
    }
  });
});

describe('TC-09 — curated accent palettes achieve WCAG AA auto-contrast', () => {
  it('all 6 editorial matte swatches present with valid hex and AA contrast ink', () => {
    expect(CURATED_ACCENT_SWATCHES).toHaveLength(6);
    const hexes = CURATED_ACCENT_SWATCHES.map((s) => s.hex);
    for (const required of ['#1E293B', '#4338CA', '#14532D', '#9A3412', '#4C1D95', '#111827']) {
      expect(hexes).toContain(required);
    }
    for (const sw of CURATED_ACCENT_SWATCHES) {
      expect(sw.hex).toMatch(/^#[0-9A-Fa-f]{6}$/);
      const ink = getAutoContrastInk(sw.hex);
      expect(computeContrastRatio(sw.hex, ink), `${sw.label} vs ${ink}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('TC-10 — custom style presets (localStorage helpers)', () => {
  function fakeStorage() {
    const map = new Map<string, string>();
    return {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
      removeItem: (k: string) => void map.delete(k),
    };
  }

  it('addCustomPreset auto-names, persists and round-trips through loadCustomPresets', () => {
    const store = fakeStorage();
    expect(loadCustomPresets(store)).toEqual([]);
    const design = clampDesignConfig({ ...DEFAULT_RESUME_DESIGN, accentColor: '#7C2D3E' });
    const after1 = addCustomPreset(design, undefined, store);
    expect(after1).toHaveLength(1);
    expect(after1[0].name).toBe('My Style 1');
    expect(after1[0].config.accentColor).toBe('#7C2D3E');
    expect(after1[0].config.templateId).toBe(design.templateId);

    const after2 = addCustomPreset(design, 'Boardroom Dark', store);
    expect(after2).toHaveLength(2);
    expect(after2[1].name).toBe('Boardroom Dark');

    // persistence: raw storage key written and a fresh load round-trips
    expect(store.getItem(CUSTOM_PRESETS_STORAGE_KEY)).toBeTruthy();
    const reloaded = loadCustomPresets(store);
    expect(reloaded).toHaveLength(2);
    expect(reloaded[0].id).toBe(after1[0].id);
  });

  it('deleteCustomPreset removes only the targeted preset', () => {
    const store = fakeStorage();
    const design = clampDesignConfig(DEFAULT_RESUME_DESIGN);
    const list = addCustomPreset(design, 'One', store);
    const list2 = addCustomPreset(design, 'Two', store);
    expect(list2).toHaveLength(2);
    const afterDelete = deleteCustomPreset(list[0].id, store);
    expect(afterDelete).toHaveLength(1);
    expect(afterDelete[0].name).toBe('Two');
    expect(loadCustomPresets(store)).toHaveLength(1);
  });

  it('loadCustomPresets tolerates corrupt JSON and strips malformed entries', () => {
    const store = fakeStorage();
    store.setItem(CUSTOM_PRESETS_STORAGE_KEY, '{not valid json');
    expect(loadCustomPresets(store)).toEqual([]);
    store.setItem(CUSTOM_PRESETS_STORAGE_KEY, JSON.stringify([{ bogus: true }, null, { id: 'x', name: 'Ok', createdAt: '', config: DEFAULT_RESUME_DESIGN }]));
    const loaded = loadCustomPresets(store);
    expect(loaded).toHaveLength(1);
    expect(loaded[0].name).toBe('Ok');
  });
});
