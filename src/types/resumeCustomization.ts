/**
 * Parametric resume customization schema — the single typed object that drives
 * the 100% inline-styled A4 renderer (live preview, direct print, and the
 * headless-Chromium PDF all consume this one shape).
 *
 * Templates in `templates/*.json` are pure JSON presets of this object;
 * switching a template or running an Orbit AI design action is simply a
 * key patch on top of it. The conversion logic itself lives in
 * `shared/customizationBridge.mjs` (plain ESM) so client and server run the
 * identical bridge — this file is the typed client-facing wrapper.
 */
import type { ResumeDesignConfig } from '../types';
import {
  DEFAULT_CUSTOMIZATION as SHARED_DEFAULT,
  customizationFromLegacy as bridgeFromLegacy,
  legacyFromCustomization as bridgeToLegacy,
  mergeCustomization as bridgeMerge,
} from '../../shared/customizationBridge.mjs';

export type ResumeLayout = 'single' | 'two-column' | 'sidebar-left' | 'sidebar-right';
export type ResumeHeaderStyle = 'centered' | 'left-aligned' | 'banner' | 'split';
export type ResumePhotoShape = 'circle' | 'rounded' | 'square';
export type ResumeSkillDisplay = 'pills' | 'comma-list' | 'grid' | 'bars';
export type ResumeHeadingStyle = 'underline' | 'left-bar' | 'pill' | 'double-rule' | 'minimal';
export type ResumeBulletStyle = 'disc' | 'timeline' | 'dash';
export type ResumeDatePosition = 'right' | 'below';

export interface ResumeMargins {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface ResumeTypography {
  headingFont: string;
  bodyFont: string;
  baseFontSizePt: number;
  lineHeight: number;
  /** pt offset added to base for the candidate name */
  nameSizeOffsetPt: number;
  /** pt offset added to base for section headings */
  sectionHeadingOffsetPt: number;
  headingUppercase: boolean;
}

export interface ResumeColors {
  /** primary accent — headings, rules, sidebar fill in banner mode */
  primary: string;
  /** secondary accent used for pills, links, icons */
  accent: string;
  sidebarBg: string;
  sidebarText: string;
  bodyText: string;
  mutedText: string;
  pageBg: string;
}

export interface ResumeCustomization {
  schemaVersion: 1;
  layout: ResumeLayout;
  /** [left%, right%] column split for two-column/sidebar layouts */
  columnSplit: [number, number];
  pageFormat: 'A4';
  marginsMm: ResumeMargins;
  typography: ResumeTypography;
  colors: ResumeColors;
  headerStyle: ResumeHeaderStyle;
  showPhoto: boolean;
  photoShape: ResumePhotoShape;
  skillDisplay: ResumeSkillDisplay;
  sectionOrder: string[];
  headingStyle: ResumeHeadingStyle;
  bulletStyle: ResumeBulletStyle;
  datePosition: ResumeDatePosition;
  hiddenSections: string[];
  /** sidebar layouts: whether the sidebar carries a full-bleed color fill */
  sidebarFill: 'accent' | 'soft-tint' | 'white';
  /** paper tint for non-white editorial stock */
  paperTint: 'pure-white' | 'warm-ivory';
}

export const DEFAULT_CUSTOMIZATION: ResumeCustomization = SHARED_DEFAULT as ResumeCustomization;

/** Legacy storage format → parametric customization. Total function: any
 *  partial/legacy design object yields a valid customization. */
export function customizationFromLegacy(design: Partial<ResumeDesignConfig> | null | undefined, showPhoto = false): ResumeCustomization {
  return bridgeFromLegacy(design ?? {}, showPhoto) as ResumeCustomization;
}

/** Parametric customization → legacy storage patch. Lossy only where the
 *  legacy model has no concept (nested margins collapse to X/Y pairs). */
export function legacyFromCustomization(c: ResumeCustomization): Partial<ResumeDesignConfig> {
  return bridgeToLegacy(c) as Partial<ResumeDesignConfig>;
}

/** deep-merge a partial preset/patch onto a base customization */
export function mergeCustomization(base: ResumeCustomization, patch: Partial<ResumeCustomization>): ResumeCustomization {
  return bridgeMerge(base, patch) as ResumeCustomization;
}
