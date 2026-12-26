declare module '*/shared/resumeSheet.mjs' {
  export const A4_WIDTH_MM: number;
  export const A4_HEIGHT_MM: number;
  export const PACKER_SOURCE: string;
  export function buildMeasurePayload(profile: unknown, customization: unknown): {
    main: string[];
    side: string[];
    masthead: string;
    contentWidth: number;
    mainWidthMm: number;
    sideWidthMm: number;
  };
  export function buildSheetDocumentHtml(profile: unknown, customization: unknown): string;
  export function contrastRatioHex(a: string, b: string): number;
  export function accentTextColor(customization: unknown, bg?: string | null): string;
}

declare module '*/shared/customizationBridge.mjs' {
  export const DEFAULT_CUSTOMIZATION: unknown;
  export function customizationFromLegacy(design: unknown, showPhoto?: boolean): unknown;
  export function legacyFromCustomization(customization: unknown): unknown;
  export function mergeCustomization(base: unknown, patch: unknown): unknown;
}
