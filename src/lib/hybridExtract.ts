/**
 * Hybrid resume extraction — deterministic parsing as the always-on base layer,
 * enriched by the connected local/cloud model when one is live. The LLM only
 * structures the text it is given (server-side anti-fabrication), and the merge
 * prefers whichever layer recovered more real content per field. Honest engine
 * reporting: callers surface which path produced the result.
 */
import type { ResumeProfile } from '../types';

export interface HybridExtraction {
  engine: 'llm' | 'deterministic';
  fields: Partial<ResumeProfile> & { experience?: ResumeProfile['experience'] };
}

export async function hybridExtractResume(
  text: string,
  base: ResumeProfile,
  deterministicParse: (text: string, base: ResumeProfile) => ResumeProfile,
): Promise<{ parsed: ResumeProfile; engine: 'llm' | 'deterministic' }> {
  const parsed = deterministicParse(text, base);
  try {
    // hosted free-tier extraction shares one small FIFO-served model — a busy
    // queue can hold this call for minutes. deterministic parsing is always
    // available and decent, so past a generous wait we fall back rather than
    // hang the onboarding spinner indefinitely.
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 150_000);
    const res = await fetch('/api/resume/extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, async: true }),
      signal: controller.signal,
    });
    clearTimeout(timeout);
    let out = await res.json().catch(() => null);
    if (res.status === 202 && out?.jobId) {
      const { pollExtractionJob } = await import('./extractionJob');
      out = await pollExtractionJob(String(out.jobId));
    }
    if (!res.ok || !out?.ok || !out.profile) return { parsed, engine: 'deterministic' };
    const lp = out.profile;
    if (lp.fullName && !parsed.fullName) parsed.fullName = lp.fullName;
    if (lp.headline && !parsed.headline) parsed.headline = lp.headline;
    if (lp.email && !parsed.email) parsed.email = lp.email;
    if (lp.phone && !parsed.phone) parsed.phone = lp.phone;
    if (lp.location && !parsed.location) parsed.location = lp.location;
    if (lp.education && !parsed.education) parsed.education = lp.education;
    if (lp.summary && !parsed.summary) parsed.summary = lp.summary;
    if (Array.isArray(lp.skills) && lp.skills.length > (parsed.skills?.length ?? 0)) parsed.skills = lp.skills;
    if (Array.isArray(lp.experience) && lp.experience.length > 0) {
      const detBullets = (parsed.experience ?? []).reduce((n, e) => n + (e.highlights?.length ?? 0), 0);
      const llmBullets = lp.experience.reduce((n: number, e: { highlights?: string[] }) => n + (e.highlights?.length ?? 0), 0);
      if (llmBullets >= detBullets) {
        parsed.experience = lp.experience.map((e: { role?: string; company?: string; duration?: string; highlights?: string[] }) => ({
          id: crypto.randomUUID(),
          role: e.role ?? '',
          company: e.company ?? '',
          duration: e.duration ?? '',
          highlights: e.highlights ?? [],
        }));
      }
    }
    return { parsed, engine: 'llm' };
  } catch {
    return { parsed, engine: 'deterministic' };
  }
}
