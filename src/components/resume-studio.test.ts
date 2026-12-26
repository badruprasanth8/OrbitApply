import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  RESUME_ICON_NAMES,
  RESUME_ICON_REGISTRY,
  ResumeIcon,
  validateIconRegistry,
} from './ResumeIcons';
import { ProviderIcon } from './ProviderIcon';
import { LiveA4ResumePreview } from './LiveA4ResumePreview';
import { RESUME_TEMPLATES, clampDesignConfig } from '../lib/resumeDesign';
import { DEMO_PROFILE } from '../data/defaults';
import { resolveCustomization } from '../lib/templatePresets';
import { buildMeasurePayload, buildSheetDocumentHtml } from '../../shared/resumeSheet.mjs';
import type { ResumeDesignConfig } from '../types';

describe('TC-01 — validated 24-icon dual-variant SVG system', () => {
  it('validateIconRegistry passes: 24 icons, 48 variants, zero errors', () => {
    const result = validateIconRegistry();
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
    expect(result.totalIcons).toBe(24);
    expect(result.totalVariants).toBe(48);
  });

  it('registry contains exactly the 24 spec icon names', () => {
    expect(RESUME_ICON_NAMES).toHaveLength(24);
    for (const name of RESUME_ICON_NAMES) {
      expect(RESUME_ICON_REGISTRY[name], name).toBeDefined();
      expect(RESUME_ICON_REGISTRY[name].outline.length).toBeGreaterThan(0);
      expect(RESUME_ICON_REGISTRY[name].filled.length).toBeGreaterThan(0);
    }
  });

  it('every icon renders valid svg markup in both variants', () => {
    for (const name of RESUME_ICON_NAMES) {
      for (const variant of ['outline', 'filled'] as const) {
        const html = renderToStaticMarkup(React.createElement(ResumeIcon, { name, variant, size: 16 }));
        expect(html, `${name}/${variant}`).toContain('<svg');
        expect(html).toContain('viewBox="0 0 24 24"');
        // non-empty child geometry
        expect(html).toMatch(/<(path|circle|rect|line|polyline)/);
      }
    }
  });

  it('outline variant is stroke-based, filled variant is fill-based', () => {
    const outline = renderToStaticMarkup(React.createElement(ResumeIcon, { name: 'user', variant: 'outline' }));
    expect(outline).toContain('stroke=');
    const filled = renderToStaticMarkup(React.createElement(ResumeIcon, { name: 'user', variant: 'filled' }));
    expect(filled).not.toContain('stroke-width="1.8"');
  });

  it('all 4 ProviderIcon providers render valid svg with paths', () => {
    for (const provider of ['google', 'hotmail', 'email', 'linkedin'] as const) {
      const html = renderToStaticMarkup(React.createElement(ProviderIcon, { provider, size: 16 }));
      expect(html, provider).toContain('<svg');
      expect(html).toMatch(/<(path|circle|rect)/);
    }
  });
});

describe('TC-07 — LiveA4ResumePreview renders all 50 templates × 3 icon styles', () => {
  const profile = { ...DEMO_PROFILE, approved: false };

  it('renders exact 794px width and 1123px min-height A4 surface', () => {
    const design = clampDesignConfig(RESUME_TEMPLATES[0].config);
    const html = renderToStaticMarkup(
      React.createElement(LiveA4ResumePreview, { profile, design, onDesignChange: () => {} })
    );
    expect(html).toMatch(/width:\s*794px/);
    expect(html).toMatch(/min-height:\s*1123px/);
    expect(html).toContain('794×1123');
  });

  it('renders the isolated iframe A4 surface across all 50 templates and all 3 icon styles', () => {
    // single-source-of-truth renderer: the preview surface is an isolated <iframe srcDoc>
    // whose document is compiled from the SAME parametric engine (shared/resumeSheet.mjs
    // + templates/*.json presets) that print, PDF and DOCX export use — static markup cannot contain the compiled document
    // (no effects run server-side), so this test asserts the surface contract:
    // iframe isolation, exact A4 dimensions, per-template telemetry. Content
    // parity itself is proven live by the BDD renderer-parity scenarios.
    for (const template of RESUME_TEMPLATES) {
      for (const iconStyle of ['none', 'outline', 'filled'] as const) {
        const design: ResumeDesignConfig = clampDesignConfig({ ...template.config, headingIconStyle: iconStyle });
        const html = renderToStaticMarkup(
          React.createElement(LiveA4ResumePreview, { profile, design, onDesignChange: () => {} })
        );
        expect(html, `${template.id}/${iconStyle}`).toContain('<iframe');
        expect(html).toMatch(/srcdoc/i);
        expect(html).toMatch(/width:\s*794px/);
        expect(html).toMatch(/1123px/);
        // studio frame telemetry present
        expect(html).toContain('Page Fill:');
        expect(html).toContain(template.name);
      }
    }
  });

  it('shows template pill and export controls in studio frame bar', () => {
    const design = clampDesignConfig(RESUME_TEMPLATES.find((t) => t.id === 'atlantic-split')!.config);
    const html = renderToStaticMarkup(
      React.createElement(LiveA4ResumePreview, { profile, design, onDesignChange: () => {} })
    );
    expect(html).toContain('Download PDF');
    expect(html).toContain('Word (.docx)');
    expect(html).toContain('Print');
    expect(html).toContain('Copy Text');
    expect(html).toContain('Atlantic Blue');
  });

  it('sidebar-layout templates keep the candidate name and headline in the rendered measure payload', () => {
    const sidebarTemplates = RESUME_TEMPLATES.filter((template) => {
      const customization = resolveCustomization(clampDesignConfig(template.config), false);
      return customization.layout === 'sidebar-left' || customization.layout === 'sidebar-right';
    });
    expect(sidebarTemplates.length).toBeGreaterThan(0);
    for (const template of sidebarTemplates) {
      const customization = resolveCustomization(clampDesignConfig(template.config), false);
      const payload = buildMeasurePayload(profile, customization);
      const sideHtml = payload.side.join('\n');
      expect(sideHtml, `${template.id} must render identity in its sidebar`).toContain(profile.fullName);
      expect(sideHtml, `${template.id} must render headline in its sidebar`).toContain(profile.headline.replace(/&/g, '&amp;'));
      expect(sideHtml, `${template.id} must wrap long unbroken names`).toContain('overflow-wrap:anywhere');
    }
  });


  it('accent-mode split sidebars keep dark text on a light rail', () => {
    const template = RESUME_TEMPLATES.find((t) => t.id === 'atlantic-split')!;
    const customization = resolveCustomization(clampDesignConfig({ ...template.config, colorMode: 'accent' }), false);
    expect(customization.layout).toBe('sidebar-left');
    expect(customization.sidebarFill).toBe('white');
    const html = buildSheetDocumentHtml(profile, customization);
    const configJson = html.match(/<script type="application\/json" id="resume-layout-config">([\s\S]*?)<\/script>/)?.[1];
    const cfg = JSON.parse(configJson!);
    expect(cfg.sidebarBg).toBe('transparent');
    expect(cfg.sidebarBg).not.toBe(customization.colors.sidebarBg);
  });

  it('accent split sidebars use the measured dark sidebar background behind light text', () => {
    const template = RESUME_TEMPLATES.find((t) => t.id === 'atlantic-split');
    expect(template).toBeDefined();
    const customization = resolveCustomization(clampDesignConfig(template!.config), false);
    expect(customization.layout).toBe('sidebar-left');
    expect(customization.sidebarFill).toBe('accent');
    const html = buildSheetDocumentHtml(profile, customization);
    const configJson = html.match(/<script type="application\/json" id="resume-layout-config">([\s\S]*?)<\/script>/)?.[1];
    expect(configJson).toBeTruthy();
    const cfg = JSON.parse(configJson!);
    expect(cfg.sidebarBg).toBe(customization.colors.sidebarBg);
    expect(cfg.sidebarText).toBe(customization.colors.sidebarText);
  });

  it('two-column templates do not duplicate masthead identity inside the sidebar', () => {
    const twoColumnTemplates = RESUME_TEMPLATES.filter((template) => resolveCustomization(clampDesignConfig(template.config), false).layout === 'two-column');
    expect(twoColumnTemplates.length).toBeGreaterThan(0);
    for (const template of twoColumnTemplates) {
      const customization = resolveCustomization(clampDesignConfig(template.config), false);
      const payload = buildMeasurePayload(profile, customization);
      expect(payload.side.join('\n'), `${template.id} must not duplicate identity in its sidebar`).not.toContain('data-block="sidebar-header"');
      expect(payload.side.join('\n'), `${template.id} must not duplicate masthead contact details`).not.toContain('data-block="contact"');
    }
  });

  it('simple certificate/language/interest widgets preserve saved dates', () => {
    const template = RESUME_TEMPLATES.find((t) => t.id === 'atlantic-split')!;
    const customization = resolveCustomization(clampDesignConfig(template.config), false);
    const datedProfile = {
      ...profile,
      extraSections: [{ id: 'certs', key: 'certificates' as const, title: 'Certifications', items: [{ id: 'c1', heading: 'AWS Certified Developer', subheading: 'Associate', date: '2024', description: '' }] }],
    };
    const html = [...buildMeasurePayload(datedProfile, customization).main, ...buildMeasurePayload(datedProfile, customization).side].join('\n');
    expect(html).toContain('AWS Certified Developer');
    expect(html).toContain('Associate');
    expect(html).toContain('2024');
  });

  it('hidden summaries are also suppressed from merged mastheads', () => {
    const template = RESUME_TEMPLATES.find((t) => t.id === 'cobalt-header')!;
    const customization = { ...resolveCustomization(clampDesignConfig(template.config), false), hiddenSections: ['summary'] };
    const payload = buildMeasurePayload({ ...profile, summary: 'hidden summary sentinel' }, customization);
    expect([...payload.main, ...payload.side].join('\n')).not.toContain('hidden summary sentinel');
  });

  it('blank or unknown language levels do not invent proficiency dots', () => {
    const template = RESUME_TEMPLATES.find((t) => t.id === 'atlantic-split')!;
    const customization = resolveCustomization(clampDesignConfig(template.config), false);
    const languageProfile = {
      ...profile,
      showPhoto: false,
      extraSections: [{ id: 'langs', key: 'languages' as const, title: 'Languages', items: [
        { id: 'l1', heading: 'English', subheading: '', date: '', description: '' },
        { id: 'l2', heading: 'Tamil', subheading: 'Mother tongue', date: '', description: '' },
      ] }],
    };
    const payload = buildMeasurePayload(languageProfile, customization);
    const html = [...payload.main, ...payload.side].join('\n');
    expect(html).not.toContain('border-radius:50%');
    expect(html).toContain('Mother tongue');
  });

  it('negated language notes do not produce fluency dots', () => {
    const template = RESUME_TEMPLATES.find((t) => t.id === 'atlantic-split')!;
    const customization = resolveCustomization(clampDesignConfig(template.config), false);
    const languageProfile = {
      ...profile,
      showPhoto: false,
      extraSections: [{ id: 'langs', key: 'languages' as const, title: 'Languages', items: [
        { id: 'l1', heading: 'English', subheading: '', date: '', description: 'Not fluent' },
        { id: 'l2', heading: 'Spanish', subheading: '', date: '', description: 'Not a fluent speaker' },
      ] }],
    };
    const payload = buildMeasurePayload(languageProfile, customization);
    const html = [...payload.main, ...payload.side].join('\n');
    expect(html).not.toContain('border-radius:50%');
    expect(html).toContain('Not fluent');
    expect(html).toContain('Not a fluent speaker');
  });

  it('custom language subheadings take precedence over scoreable descriptions', () => {
    const template = RESUME_TEMPLATES.find((t) => t.id === 'atlantic-split')!;
    const customization = resolveCustomization(clampDesignConfig(template.config), false);
    const languageProfile = {
      ...profile,
      showPhoto: false,
      extraSections: [{ id: 'langs', key: 'languages' as const, title: 'Languages', items: [
        { id: 'l1', heading: 'Tamil', subheading: 'Mother tongue', date: '', description: 'Conversational in writing' },
      ] }],
    };
    const payload = buildMeasurePayload(languageProfile, customization);
    const html = [...payload.main, ...payload.side].join('\n');
    expect(html).not.toContain('border-radius:50%');
    expect(html).toContain('Mother tongue');
    expect(html).not.toContain('Conversational in writing');
  });

  it('mixed language proficiency labels render as text instead of order-dependent dots', () => {
    const template = RESUME_TEMPLATES.find((t) => t.id === 'atlantic-split')!;
    const customization = resolveCustomization(clampDesignConfig(template.config), false);
    for (const label of ['C1 / fluent', 'Fluent / C1']) {
      const languageProfile = {
        ...profile,
        showPhoto: false,
        extraSections: [{ id: 'langs', key: 'languages' as const, title: 'Languages', items: [
          { id: 'l1', heading: 'English', subheading: '', date: '', description: label },
        ] }],
      };
      const payload = buildMeasurePayload(languageProfile, customization);
      const html = [...payload.main, ...payload.side].join('\n');
      expect(html, label).not.toContain('border-radius:50%');
      expect(html, label).toContain(label);
    }
  });

  it('proficiency-looking phrases do not receive inferred dot ratings', () => {
    const template = RESUME_TEMPLATES.find((t) => t.id === 'atlantic-split')!;
    const customization = resolveCustomization(clampDesignConfig(template.config), false);
    const languageProfile = {
      ...profile,
      showPhoto: false,
      extraSections: [{ id: 'langs', key: 'languages' as const, title: 'Languages', items: [
        { id: 'l1', heading: 'English', subheading: '', date: '', description: 'Fluent in writing' },
      ] }],
    };
    const payload = buildMeasurePayload(languageProfile, customization);
    const html = [...payload.main, ...payload.side].join('\n');
    expect(html).not.toContain('border-radius:50%');
    expect(html).toContain('Fluent in writing');
  });

  it('recognized language proficiency in the description still renders as dots', () => {
    const template = RESUME_TEMPLATES.find((t) => t.id === 'atlantic-split')!;
    const customization = resolveCustomization(clampDesignConfig(template.config), false);
    const languageProfile = {
      ...profile,
      showPhoto: false,
      extraSections: [{ id: 'langs', key: 'languages' as const, title: 'Languages', items: [
        { id: 'l1', heading: 'English', subheading: '', date: '2024', description: 'Fluent' },
      ] }],
    };
    const payload = buildMeasurePayload(languageProfile, customization);
    const html = [...payload.main, ...payload.side].join('\n');
    expect((html.match(/border-radius:50%/g) ?? []).length).toBe(5);
    expect(html).toContain('2024');
  });

  it('invalid inline photo data is omitted instead of rendering a broken image frame', () => {
    const template = RESUME_TEMPLATES.find((t) => t.id === 'atlantic-split')!;
    const customization = resolveCustomization(clampDesignConfig(template.config), true);
    const brokenProfile = { ...profile, showPhoto: true, photoUrl: 'data:image/png;base64,not-valid-image-data' };
    const brokenPayload = buildMeasurePayload(brokenProfile, customization);
    expect([...brokenPayload.main, ...brokenPayload.side].join('\n')).not.toContain('<img');

    const validPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const validProfile = { ...profile, showPhoto: true, photoUrl: validPng };
    const validPayload = buildMeasurePayload(validProfile, customization);
    expect([...validPayload.main, ...validPayload.side].join('\n')).toContain('<img');
  });

  it('two-column mastheads do not duplicate the photo inside the sidebar rail', () => {
    const photoProfile = { ...profile, showPhoto: true, photoUrl: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" />' };
    const template = RESUME_TEMPLATES.find((t) => t.id === 'atlantic-crest')!;
    const customization = resolveCustomization(clampDesignConfig(template.config), true);
    expect(customization.layout).toBe('two-column');
    expect(customization.showPhoto).toBe(true);
    const payload = buildMeasurePayload(photoProfile, customization);
    expect(payload.main.join('\n')).toContain('<img');
    expect(payload.side.join('\n')).not.toContain('data-block="photo"');
  });
});
