/**
 * Parametric resume customization schema — the single typed object that drives
 * the 100% inline-styled A4 renderer (live preview, direct print, and the
 * headless-Chromium PDF all consume this one shape).
 *
 * Templates in `templates/*.json` are pure JSON presets of this object;
 * switching a template or running an AI Editor design action is simply a
 * key patch on top of it. The conversion logic itself lives in
 * `shared/customizationBridge.mjs` (plain ESM) so client and server run the
 * identical bridge — this file is the typed client-facing wrapper.
 */
import type { ResumeDesignConfig, ResumeStyleTokens } from '../types';
import {
  DEFAULT_CUSTOMIZATION as SHARED_DEFAULT,
  customizationFromLegacy as bridgeFromLegacy,
  legacyFromCustomization as bridgeToLegacy,
  mergeCustomization as bridgeMerge,
} from '../../shared/customizationBridge.mjs';

export type ResumeLayout = 'single' | 'two-column' | 'sidebar-left' | 'sidebar-right';
export type ResumeHeaderStyle = 'centered' | 'left-aligned' | 'banner' | 'split';
export type ResumePhotoShape = 'circle' | 'rounded' | 'square';
export type ResumePhotoSize = 'small' | 'medium' | 'large';
export type ResumeSkillDisplay = 'pills' | 'comma-list' | 'grid' | 'bars' | 'dots';
export type ResumeHeadingStyle = 'underline' | 'left-bar' | 'pill' | 'double-rule' | 'minimal' | 'boxed' | 'thick-rule' | 'dotted' | 'none' | 'centered-rules';
export type ResumeBulletStyle = 'disc' | 'timeline' | 'dash' | 'none';
export type ResumeDatePosition = 'right' | 'below' | 'left-gutter';
export type ResumeEdgeBand = 'none' | 'left' | 'right';
export type ResumePageFormat = 'A4' | 'Letter';

/** granular accent application — which elements pick up the accent color */
export interface ResumeAccentTargets {
  bullets: boolean;
  headings: boolean;
  headingLine: boolean;
  dates: boolean;
  entryTitle: boolean;
  name: boolean;
}

/** footer band inside the bottom margin of every page */
export interface ResumeFooter {
  show: boolean;
  pageNumbers: boolean;
  text: string;
  includeName: boolean;
}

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
  pageFormat: ResumePageFormat;
  marginsMm: ResumeMargins;
  typography: ResumeTypography;
  colors: ResumeColors;
  headerStyle: ResumeHeaderStyle;
  showPhoto: boolean;
  photoShape: ResumePhotoShape;
  photoSize: ResumePhotoSize;
  photoGrayscale: boolean;
  skillDisplay: ResumeSkillDisplay;
  sectionOrder: string[];
  headingStyle: ResumeHeadingStyle;
  headingIconStyle?: 'none' | 'outline' | 'filled';
  bulletStyle: ResumeBulletStyle;
  datePosition: ResumeDatePosition;
  /** decorative accent strip along a page edge, inside the margin zone */
  edgeBand: ResumeEdgeBand;
  hiddenSections: string[];
  /** sidebar layouts: whether the sidebar carries a full-bleed color fill */
  sidebarFill: 'accent' | 'soft-tint' | 'white';
  /** paper tint for non-white editorial stock */
  paperTint: 'pure-white' | 'warm-ivory';
  /** global vertical rhythm multiplier — 0.8 compact … 1.25 airy */
  spacingFactor: number;
  accentTargets: ResumeAccentTargets;
  footer: ResumeFooter;
  /** section keys that always start on a fresh page */
  pageBreakBefore: string[];
  /** original five-role harmonic palette, retained so template/palette round-trips can reapply the exact color system */
  paletteColors?: { primary?: string; accent?: string; sidebarBg?: string; sidebarText?: string; tintedBg?: string };
  styleTokens?: ResumeStyleTokens;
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
