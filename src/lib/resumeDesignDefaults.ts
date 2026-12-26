import type { ResumeDesignConfig } from '../types';

/** Shared neutral defaults used by the generated template catalog and by
 *  clamping/legacy fallbacks. Template-specific design systems layer their
 *  archetype, colorway, typography and density tokens on top of this object. */
export function baseResumeConfig(overrides: Partial<ResumeDesignConfig>): ResumeDesignConfig {
  return {
    templateId: 'classic-ats',
    columns: 'one',
    headerPosition: 'top',
    leftColumnPct: 34,
    baseFontPt: 9.5,
    nameOffsetPt: 14.5,
    headingOffsetPt: 0,
    lineHeight: 1.45,
    marginXMm: 14,
    marginYMm: 14,
    fontFamily: 'Inter',
    accentColor: '#111827',
    headingIconStyle: 'outline',
    headingUppercase: true,
    sectionOrder: ['summary', 'experience', 'skills', 'education', 'projects', 'certificates', 'languages', 'awards'],
    headingFontFamily: 'DM Sans',
    colorMode: 'accent',
    paperTint: 'pure-white',
    headingStyle: 'underline',
    skillStyle: 'soft-pills',
    bulletStyle: 'disc',
    datePosition: 'right',
    sidebarSide: 'left',
    hiddenSections: [],
    photoLayout: 'none',
    ...overrides,
  };
}
