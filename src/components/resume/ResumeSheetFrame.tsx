import { useMemo } from 'react';
import type { ResumeProfile, ResumeDesignConfig } from '../../types';
import { buildSheetDocumentHtml } from '../../../shared/resumeSheet.mjs';
import { resolveCustomization } from '../../lib/templatePresets';

/**
 * ResumeSheetFrame — the ONE way any surface in the app renders a resume
 * sheet: the parametric inline-styled document inside an isolated iframe.
 * Studio preview, gallery thumbnails, onboarding preview and the compare
 * slider all mount this — there is no second renderer.
 */
export function ResumeSheetFrame({
  profile,
  design,
  width = 794,
  height = 1123,
}: {
  profile: ResumeProfile;
  design: ResumeDesignConfig;
  width?: number;
  height?: number;
}) {
  const srcDoc = useMemo(() => {
    try {
      return buildSheetDocumentHtml(profile, resolveCustomization(design, Boolean(profile.showPhoto)));
    } catch {
      return '';
    }
  }, [profile, design]);
  return (
    <iframe
      title="Resume sheet"
      srcDoc={srcDoc}
      style={{ width, height, border: 'none', pointerEvents: 'none', display: 'block' }}
      tabIndex={-1}
      scrolling="no"
    />
  );
}
