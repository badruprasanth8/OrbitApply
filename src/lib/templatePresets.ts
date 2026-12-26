/**
 * Template preset access — `templates/*.json` are the pure-JSON source of
 * truth for the 50-template FlowCV replica gallery. The client consumes them through the
 * generated static registry (synced by scripts/gen-template-presets.mjs,
 * equality enforced by a contract test); the server reads the JSON files
 * from disk. Both sides trace back to the same files.
 */
import type { ResumeCustomization } from '../types/resumeCustomization';
import { customizationFromLegacy, mergeCustomization, DEFAULT_CUSTOMIZATION } from '../types/resumeCustomization';
import { GENERATED_TEMPLATE_PRESETS, type GeneratedPreset } from './generated/templatePresets.generated';
import type { ResumeDesignConfig } from '../types';

export type TemplatePreset = GeneratedPreset;

const presets = new Map<string, TemplatePreset>(GENERATED_TEMPLATE_PRESETS.map((p) => [p.id, p]));

export function getTemplatePreset(id: string): TemplatePreset | null {
  return presets.get(id) ?? null;
}

export function listTemplatePresets(): TemplatePreset[] {
  return [...presets.values()];
}

/** resolve the effective customization for a profile design object — the
 *  legacy design already carries the template's merged config in practice,
 *  so the bridge output is the faithful representation; the preset (when
 *  present) anchors any keys the legacy model cannot express */
export function resolveCustomization(design: Partial<ResumeDesignConfig> | null | undefined, showPhoto = false): ResumeCustomization {
  const templateId = design?.templateId as string | undefined;
  const preset = templateId ? presets.get(templateId) : null;
  const bridged = customizationFromLegacy(design, showPhoto);
  if (!preset) return bridged;
  // A bare { templateId } export/preview request must use the JSON preset
  // verbatim: the total legacy bridge otherwise fills every unspecified key
  // with defaults and silently erases the preset it was supposed to anchor.
  const hasOverrides = Object.keys(design ?? {}).some((k) => k !== 'templateId');
  if (!hasOverrides) {
    return { ...preset.customization, showPhoto: Boolean(showPhoto) && preset.customization.showPhoto };
  }
  return mergeCustomization(preset.customization, bridged);
}

export { DEFAULT_CUSTOMIZATION };
