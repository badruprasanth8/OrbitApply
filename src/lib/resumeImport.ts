import type { ResumeProfile } from '../types';
import { parseUploadedResumeText } from './resumeParser';

/** Shared "import existing resume" pipeline — PDF/DOCX/txt text extraction,
 *  then hybrid field mapping (local model when connected, deterministic
 *  parser always) onto the current profile. Used by ProfileStage's file
 *  input and the TemplateGallery import CTA. */
export async function importResumeFile(file: File, profile: ResumeProfile): Promise<{ parsed: ResumeProfile; engine: 'llm' | 'deterministic' }> {
  const { extractResumeTextSmart } = await import('./pdfText');
  const { hybridExtractResume } = await import('./hybridExtract');
  const text = (await extractResumeTextSmart(file)).text;
  return hybridExtractResume(text, profile, parseUploadedResumeText);
}
