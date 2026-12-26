import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GENERATED_TEMPLATE_PRESETS } from './generated/templatePresets.generated';
import { customizationFromLegacy, legacyFromCustomization } from '../types/resumeCustomization';
import { RESUME_TEMPLATES } from './resumeDesign';
import { accentTextColor, contrastRatioHex } from '../../shared/resumeSheet.mjs';

const root = process.cwd();
const readJson = (path: string) => JSON.parse(readFileSync(join(root, path), 'utf8'));

describe('reusable Japanese template catalog artifacts', () => {
  it('keeps generated client presets byte-consistent with templates/*.json', () => {
    const index = readJson('templates/index.json').templates;
    expect(index).toHaveLength(54);
    expect(GENERATED_TEMPLATE_PRESETS).toHaveLength(54);
    for (const entry of index) {
      const disk = readJson(entry.file);
      const generated = GENERATED_TEMPLATE_PRESETS.find((p) => p.id === entry.id);
      expect(generated, entry.id).toBeDefined();
      expect(generated?.name).toBe(disk.name);
      expect(generated?.customization).toEqual(disk.customization);
    }
  });

  it('keeps the browser catalog aligned with the reusable catalog matrix', () => {
    const matrix = readJson('templates/design-system/catalog-matrix.json');
    expect(matrix.templateCount).toBe(54);
    expect(matrix.templates).toHaveLength(54);
    expect(RESUME_TEMPLATES.map((t) => t.id)).toEqual(matrix.templates.map((t: { id: string }) => t.id));
    for (const row of matrix.templates) {
      expect(row.designNotes.length).toBeGreaterThanOrEqual(3);
      expect(row.colorway).toBeTruthy();
      expect(row.archetype).toBeTruthy();
      expect(row.config.paletteColors.primary).toBe(row.config.accentColor);
    }
  });

  it('documents all nine colorways and six layout archetypes as reusable JSON', () => {
    const colorways = readJson('templates/design-system/japanese-colorways.json').colorways;
    const archetypes = readJson('templates/design-system/layout-archetypes.json').archetypes;
    const findings = readJson('templates/design-system/research-findings.json');
    expect(colorways.map((c: { id: string }) => c.id)).toEqual(['aizome', 'kintsugi', 'matcha', 'fuji', 'kaki', 'momiji', 'celadon', 'bamboo', 'sumi']);
    expect(archetypes.map((a: { id: string }) => a.id)).toEqual(['ats-classic', 'zen-editorial', 'left-sidebar', 'right-sidebar', 'masthead-band', 'compact-grid']);
    expect(findings.flowcvQuantitativeFindings.publishedTemplateCount).toBe(150);
    expect(findings.orbitImplementationDecisions.matrix).toContain('54 templates');
  });

  it('keeps accent-targeted text at WCAG AA contrast on every preset', () => {
    for (const preset of GENERATED_TEMPLATE_PRESETS) {
      const c = preset.customization;
      const usesAccentText = Object.values(c.accentTargets ?? {}).some(Boolean);
      if (!usesAccentText) continue;
      const ink = accentTextColor(c);
      expect(contrastRatioHex(ink, c.colors.pageBg), `${preset.id} accent text ${ink} on ${c.colors.pageBg}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps sidebar ink readable on banner and soft-tint rails', () => {
    for (const preset of GENERATED_TEMPLATE_PRESETS) {
      const c = preset.customization;
      if (!['sidebar-left', 'sidebar-right', 'two-column'].includes(c.layout)) continue;
      if (c.sidebarFill === 'white') continue;
      const ratio = contrastRatioHex(c.colors.sidebarText, c.colors.sidebarBg);
      expect(ratio, `${preset.id} sidebar ${c.colors.sidebarText} on ${c.colors.sidebarBg}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('round-trips every preset through the legacy design bridge without losing schema intent', () => {
    for (const preset of GENERATED_TEMPLATE_PRESETS) {
      const c = preset.customization;
      const roundTrip = customizationFromLegacy(legacyFromCustomization(c), c.showPhoto);
      for (const key of ['layout', 'headerStyle', 'skillDisplay', 'headingStyle', 'bulletStyle', 'datePosition', 'edgeBand', 'sidebarFill', 'paperTint', 'spacingFactor', 'showPhoto'] as const) {
        expect(roundTrip[key], `${preset.id}.${key}`).toEqual(c[key]);
      }
      expect(roundTrip.typography.bodyFont, `${preset.id} body font`).toBe(c.typography.bodyFont);
      expect(roundTrip.typography.headingFont, `${preset.id} heading font`).toBe(c.typography.headingFont);
      expect(roundTrip.colors, `${preset.id} colors`).toEqual(c.colors);
      expect(roundTrip.columnSplit, `${preset.id} column split`).toEqual(c.columnSplit);
    }
  });

  it('documents variant rules in reusable JSON and keeps every matrix cell structurally distinct', () => {
    const matrix = readJson('templates/design-system/catalog-matrix.json');
    const archetypesDocument = readJson('templates/design-system/layout-archetypes.json');
    for (const archetype of archetypesDocument.archetypes) {
      expect(Object.keys(archetype.variantRules ?? {}).length, `${archetype.id} variantRules`).toBeGreaterThan(0);
    }
    const structuralSignatures = matrix.templates.map((t: any) => {
      const c = { ...t.config };
      delete c.paletteColors;
      delete c.accentColor;
      delete c.fontFamily;
      delete c.headingFontFamily;
      return JSON.stringify(c);
    });
    expect(new Set(structuralSignatures).size).toBe(54);
  });
});
