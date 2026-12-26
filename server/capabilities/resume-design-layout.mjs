/** Resume design and layout lane: visual mutations use typed session tools; diagnostic operations are deterministic and read-only. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { capabilityText, mutationThroughTool } from './shared.mjs';
import { resolveServerCustomization } from '../services/parametricExporter.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const COLOR_WORDS = {
  emerald: '#047857', green: '#047857', cobalt: '#0052CC', blue: '#0052CC', navy: '#1E3A8A', atlantic: '#1D4ED8',
  crimson: '#BE123C', red: '#BE123C', burgundy: '#881337', teal: '#0F766E', orange: '#C2410C', terracotta: '#C2410C',
  purple: '#7C3AED', violet: '#7C3AED', black: '#0F172A', slate: '#334155', gold: '#B45309', amber: '#B45309',
  pink: '#DB2777', indigo: '#4F46E5', royal: '#4F46E5', graphite: '#334155', silver: '#64748B', forest: '#166534',
};
const FONT_PAIRINGS = {
  modern: ['DM Sans', 'DM Sans'], sans: ['DM Sans', 'DM Sans'], clean: ['Inter', 'Inter'],
  serif: ['Source Serif 4', 'Playfair Display'], editorial: ['Source Serif 4', 'Playfair Display'],
  executive: ['Lora', 'Playfair Display'], rounded: ['Comfortaa', 'Comfortaa'], japanese: ['Zen Kaku Gothic New', 'Shippori Mincho'],
  mono: ['JetBrains Mono', 'JetBrains Mono'],
};

function loadTemplateIndex() {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(ROOT, 'templates', 'index.json'), 'utf8'));
    return Array.isArray(raw.templates) ? raw.templates : [];
  } catch {
    return [];
  }
}

function normalize(v) { return String(v ?? '').toLowerCase(); }
function firstNonEmpty(...values) { return values.find((v) => typeof v === 'string' && v.trim())?.trim() ?? null; }

function findTemplate(message) {
  const text = normalize(message);
  const templates = loadTemplateIndex();
  return templates.find((t) => text.includes(normalize(t.id)) || text.includes(normalize(t.name))) ?? null;
}

function colorFromMessage(message) {
  const text = normalize(message);
  const hex = text.match(/#[0-9a-f]{6}\b/i)?.[0]?.toUpperCase();
  if (hex) return { hex, label: hex };
  for (const [word, value] of Object.entries(COLOR_WORDS)) {
    if (new RegExp(`\\b${word}\\b`).test(text)) return { hex: value, label: word };
  }
  return null;
}

function pairingFromMessage(message) {
  const text = normalize(message);
  for (const [key, fonts] of Object.entries(FONT_PAIRINGS)) {
    if (text.includes(key)) return { key, fontFamily: fonts[0], headingFontFamily: fonts[1] };
  }
  if (/serif/.test(text)) return { key: 'serif', fontFamily: 'Source Serif 4', headingFontFamily: 'Playfair Display' };
  if (/sans|modern/.test(text)) return { key: 'modern', fontFamily: 'DM Sans', headingFontFamily: 'DM Sans' };
  return null;
}

function columnsFromMessage(message) {
  const text = normalize(message);
  if (/mixed|mix\b/.test(text)) return 'mix';
  if (/two|2|dual|sidebar/.test(text)) return 'two';
  if (/one|single|1/.test(text)) return 'one';
  return null;
}

function densityFromMessage(message) {
  const text = normalize(message);
  if (/compact|dense|tight/.test(text)) return { label: 'compact', lineHeight: 1.25, baseFontPt: 9.5, marginXMm: 10, marginYMm: 10 };
  if (/spacious|airy|roomy|loose/.test(text)) return { label: 'spacious', lineHeight: 1.45, baseFontPt: 10.5, marginXMm: 16, marginYMm: 16 };
  if (/balanced|normal|default/.test(text)) return { label: 'balanced', lineHeight: 1.35, baseFontPt: 10, marginXMm: 13, marginYMm: 13 };
  return null;
}

function designFacts(profile) {
  const c = resolveServerCustomization({ profile: profile ?? {} });
  return {
    layout: c.layout,
    columns: profile?.design?.columns ?? null,
    accentColor: profile?.design?.accentColor ?? null,
    fontFamily: profile?.design?.fontFamily ?? null,
    templateId: profile?.design?.templateId ?? null,
    marginsMm: c.marginsMm,
    typography: c.typography,
    sectionOrder: c.sectionOrder ?? [],
    hiddenSections: c.hiddenSections ?? [],
  };
}

function mutateOrGuide({ capability, ctx, ok, tool, args, guidance }) {
  if (!ok) return capabilityText(capability, guidance, { data: { action: 'needs-user-input' } });
  return mutationThroughTool({ capability, ctx, tool, args });
}

export const handlers = {
  'select-template': ({ capability, ctx }) => {
    const hit = findTemplate(ctx.message);
    if (!hit) {
      const names = loadTemplateIndex().slice(0, 12).map((t) => t.name).join(', ');
      return capabilityText(capability, `No template name was recognized. Name one of the available templates, for example: ${names}.`, { data: { action: 'template-not-found', examples: names } });
    }
    const out = mutationThroughTool({ capability, ctx, tool: 'set_resume_theme', args: { templateId: hit.id } });
    out.summary = `Selected ${hit.name} (${hit.id}). The content stays unchanged; only the visual preset changes.`;
    out.data = { template: hit };
    return out;
  },

  'set-accent-palette': ({ capability, ctx }) => {
    const color = colorFromMessage(ctx.message);
    return mutateOrGuide({
      capability, ctx, ok: Boolean(color), tool: 'set_resume_theme', args: color ? { accentColor: color.hex } : {},
      guidance: 'Tell me the accent family or hex color to apply, such as cobalt, emerald, burgundy, or #0052CC.',
    });
  },

  'set-font-pairing': ({ capability, ctx }) => {
    const pairing = pairingFromMessage(ctx.message);
    return mutateOrGuide({
      capability, ctx, ok: Boolean(pairing), tool: 'set_resume_theme',
      args: pairing ? { fontFamily: pairing.fontFamily, headingFontFamily: pairing.headingFontFamily } : {},
      guidance: 'Name a font voice — modern sans, editorial serif, executive serif, rounded, Japanese editorial, or monospace.',
    });
  },

  'switch-columns': ({ capability, ctx }) => {
    const columns = columnsFromMessage(ctx.message);
    return mutateOrGuide({
      capability, ctx, ok: Boolean(columns), tool: 'update_layout', args: columns ? { columns } : {},
      guidance: 'Say whether you want one column, two columns, or a mixed layout.',
    });
  },

  'tune-density': ({ capability, ctx }) => {
    const density = densityFromMessage(ctx.message);
    return mutateOrGuide({
      capability, ctx, ok: Boolean(density), tool: 'update_layout',
      args: density ? { lineHeight: density.lineHeight, baseFontPt: density.baseFontPt, marginXMm: density.marginXMm, marginYMm: density.marginYMm } : {},
      guidance: 'Say compact, balanced, or spacious so I can tune line height, type size, and margins together.',
    });
  },

  'fit-one-page': ({ capability, ctx }) => mutationThroughTool({ capability, ctx, tool: 'autofit_single_page', args: {} }),

  'reorder-sections': ({ capability, ctx }) => {
    const facts = designFacts(ctx.profile);
    const requested = normalize(ctx.message).match(/(?:order|reorder|move)\s+(.+?)(?:\s+(?:before|after|first|last)\b|$)/)?.[1] ?? null;
    return capabilityText(capability,
      `Current section order is ${facts.sectionOrder.join(' → ') || 'the template default'}. I did not mutate it because this lane has no typed section-order persistence tool yet; use the visual section controls, then I can audit the result.${requested ? ` Requested section hint: ${requested}.` : ''}`,
      { data: { action: 'advisory-only', sectionOrder: facts.sectionOrder, hiddenSections: facts.hiddenSections } });
  },

  'toggle-photo-ats': ({ capability, ctx }) => {
    const show = !/hide|remove|without|ats-safe|no photo/.test(normalize(ctx.message));
    return mutationThroughTool({ capability, ctx, tool: 'toggle_ats_photo', args: { show } });
  },

  'normalize-contact-row': ({ capability, ctx }) => {
    const facts = designFacts(ctx.profile);
    const missing = ['email', 'phone', 'location'].filter((k) => !String(ctx.profile?.[k] ?? '').trim());
    const longLinks = ['linkedInUrl', 'portfolioUrl'].filter((k) => String(ctx.profile?.[k] ?? '').length > 38);
    return capabilityText(capability,
      `Contact row audit: ${missing.length ? `missing ${missing.join(', ')}; ` : 'required contact fields are present; '}${longLinks.length ? `${longLinks.join(', ')} may need compact display.` : 'links fit normal contact-row constraints.'}`,
      { data: { action: 'analysis', missing, longLinks, design: facts, guidance: 'Use short labels for links and keep email, phone, location, LinkedIn, and portfolio on no more than two rows.' } });
  },

  'repair-pagination': ({ capability, ctx }) => {
    const facts = designFacts(ctx.profile);
    const out = mutationThroughTool({ capability, ctx, tool: 'autofit_single_page', args: {} });
    out.summary = `${out.summary} Pagination repair used the typed auto-fit tool: tightened spacing one safe step without deleting content. Current layout before repair: ${facts.layout}.`;
    out.data = { before: facts };
    return out;
  },
};
