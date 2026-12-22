import type { ResumeDesignConfig } from '../types';
import { clampDesignConfig } from './resumeDesign';

export interface CustomStylePreset {
  id: string;
  name: string;
  createdAt: string;
  config: ResumeDesignConfig;
}

export const CUSTOM_PRESETS_STORAGE_KEY = 'orbit-custom-style-presets';

function safeParse(raw: string | null): CustomStylePreset[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((p): p is CustomStylePreset => Boolean(p) && typeof p.id === 'string' && typeof p.name === 'string' && typeof p.config === 'object' && p.config !== null)
      .map((p) => ({ ...p, config: clampDesignConfig(p.config) }));
  } catch {
    return [];
  }
}

export function loadCustomPresets(storage?: Pick<Storage, 'getItem'>): CustomStylePreset[] {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!store) return [];
  return safeParse(store.getItem(CUSTOM_PRESETS_STORAGE_KEY));
}

export function saveCustomPresets(presets: CustomStylePreset[], storage?: Pick<Storage, 'setItem'>): void {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!store) return;
  try {
    store.setItem(CUSTOM_PRESETS_STORAGE_KEY, JSON.stringify(presets));
  } catch {
    // storage full or unavailable — fail silently, presets are a convenience
  }
}

export function addCustomPreset(
  config: ResumeDesignConfig,
  name?: string,
  storage?: Pick<Storage, 'getItem' | 'setItem'>
): CustomStylePreset[] {
  const existing = loadCustomPresets(storage);
  const autoName = name?.trim() || `My Style ${existing.length + 1}`;
  const preset: CustomStylePreset = {
    id: `preset-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: autoName,
    createdAt: new Date().toISOString(),
    config: clampDesignConfig(config),
  };
  const next = [...existing, preset];
  saveCustomPresets(next, storage);
  return next;
}

export function deleteCustomPreset(
  id: string,
  storage?: Pick<Storage, 'getItem' | 'setItem'>
): CustomStylePreset[] {
  const next = loadCustomPresets(storage).filter((p) => p.id !== id);
  saveCustomPresets(next, storage);
  return next;
}
