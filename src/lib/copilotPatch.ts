import type { ResumeProfile, ResumeDesignConfig } from '../types';
import { clampDesignConfig, computeAutoFitConfig, enhanceBulletWithAi } from './resumeDesign';
import type { CopilotPatch } from '../components/OrbitAiCopilot';

/**
 * Shared MCP copilot patch resolver — converts a validated server tool patch
 * into a partial profile update. Used identically by the Profiles workspace
 * and the Orbit AI chat tab so both mutate state through the same semantics.
 *
 * Anti-hallucination is structural: polish only rewords existing bullets
 * (enhanceBulletWithAi invents nothing), skills/experience land only when the
 * user explicitly supplied them.
 */
export function applyCopilotPatchToProfile(profile: ResumeProfile, patch: CopilotPatch): Partial<ResumeProfile> {
  const partial: Partial<ResumeProfile> = {};
  const design = clampDesignConfig(profile.design ?? ({} as ResumeDesignConfig));

  if (patch.design) {
    const { autofit, ...rest } = patch.design as Record<string, unknown> & { autofit?: boolean };
    let next = clampDesignConfig({ ...design, ...rest } as ResumeDesignConfig);
    if (autofit) next = computeAutoFitConfig(next) ?? next;
    partial.design = next;
  }

  const p = patch.profile;
  if (p) {
    if (p.addSkill) {
      const skill = p.addSkill.trim();
      if (skill && !profile.skills.some((s) => s.toLowerCase() === skill.toLowerCase())) {
        partial.skills = [...profile.skills, skill];
      }
    }
    let experience = profile.experience;
    if (p.experienceOp) {
      const op = p.experienceOp;
      experience = [...experience];
      if (op.id) {
        const i = experience.findIndex((e) => e.id === op.id);
        if (i >= 0) {
          experience[i] = {
            ...experience[i],
            role: op.role,
            company: op.company,
            duration: op.duration,
            highlights: op.highlights.length > 0 ? op.highlights : experience[i].highlights,
          };
        } else {
          experience.push({ id: op.id, role: op.role, company: op.company, duration: op.duration, highlights: op.highlights });
        }
      } else {
        experience.push({ id: crypto.randomUUID(), role: op.role, company: op.company, duration: op.duration, highlights: op.highlights });
      }
      partial.experience = experience;
    }
    if (p.rewriteBullets && typeof p.rewriteBullets === 'object') {
      // verbatim LLM rewrites (anti-fabrication-gated server-side) — keyed by
      // experience ARRAY INDEX (not id: real profiles can carry null/duplicate
      // ids, which collided and cross-contaminated bullets across jobs).
      // Per-bullet fallback to the original when lengths mismatch so nothing
      // is silently dropped.
      const rewrites = p.rewriteBullets as Record<string, string[]>;
      partial.experience = (partial.experience ?? experience).map((e, idx) => {
        const rw = rewrites[String(idx)];
        if (!Array.isArray(rw) || rw.length === 0) return e;
        return { ...e, highlights: e.highlights.map((h, i) => rw[i] ?? h) };
      });
    }
    if (p.polishBullets) {
      const target = p.polishBullets.experienceId;
      partial.experience = (partial.experience ?? experience).map((e) =>
        !target || e.id === target
          ? { ...e, highlights: e.highlights.map((h) => enhanceBulletWithAi(h, 'concise', profile.skills)) }
          : e,
      );
    }
    if (typeof p.showPhoto === 'boolean') partial.showPhoto = p.showPhoto;
  }

  return partial;
}
