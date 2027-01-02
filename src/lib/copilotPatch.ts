import type { ResumeProfile, ResumeDesignConfig } from '../types';
import { clampDesignConfig, computeAutoFitConfig, enhanceBulletWithAi } from './resumeDesign';
import type { CopilotPatch } from '../components/OrbitAiCopilot';

/**
 * Shared MCP copilot patch resolver — converts a validated server tool patch
 * into a partial profile update. Used identically by the Profiles workspace
 * and the AI Editor chat tab so both mutate state through the same semantics.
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
            company: op.company ?? experience[i].company,
            duration: op.duration ?? experience[i].duration,
            highlights: op.highlights?.length ? op.highlights : experience[i].highlights,
            // exclusion indices bind to the replaced content's positions — reset on wholesale replacement
            ...(op.highlights?.length ? { excludedHighlights: [] } : {}),
          };
        } else {
          experience.push({ id: op.id, role: op.role, company: op.company ?? '', duration: op.duration ?? '', highlights: op.highlights ?? [] });
        }
      } else {
        experience.push({ id: crypto.randomUUID(), role: op.role, company: op.company ?? '', duration: op.duration ?? '', highlights: op.highlights ?? [] });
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

    // ---- workflow-category mutation ops ----
    const ops = p as Record<string, unknown>;
    if (ops.summaryOp && typeof ops.summaryOp === 'object') {
      const op = ops.summaryOp as { text?: string; tighten?: boolean };
      if (op.text) {
        partial.summary = op.text;
      } else if (op.tighten && profile.summary) {
        // deterministic editorial pass — strips filler phrases only, never
        // rewrites meaning or adds facts
        let s = profile.summary;
        for (const filler of [
          /\bresults?-driven\s+/gi, /\bhighly motivated\s+/gi, /\bdynamic\s+/gi,
          /\bpassionate about\b\s*/gi, /\bproven track record of\b\s*/gi,
          /\bteam player\b\s*/gi, /\bdetail-oriented\s+/gi, /\bhard-?working\s+/gi,
          /\s{2,}/g,
        ]) s = s.replace(filler, ' ');
        partial.summary = s.replace(/\s{2,}/g, ' ').replace(/\s+([.,;])/g, '$1').trim();
      }
    }
    if (ops.reorderHighlights && typeof ops.reorderHighlights === 'object') {
      const op = ops.reorderHighlights as { experienceIndex: number; order: number[] };
      partial.experience = (partial.experience ?? experience).map((e, idx) => {
        if (idx !== op.experienceIndex) return e;
        const reordered = op.order
          .filter((i) => i >= 0 && i < e.highlights.length)
          .map((i) => e.highlights[i]);
        // any bullet missing from the order is appended — nothing is ever dropped
        const missing = e.highlights.filter((_, i) => !op.order.includes(i));
        return { ...e, highlights: [...reordered, ...missing] };
      });
    }
    if (ops.identity && typeof ops.identity === 'object') {
      const id = ops.identity as Partial<Pick<ResumeProfile, 'fullName' | 'headline' | 'email' | 'phone' | 'location' | 'linkedInUrl' | 'portfolioUrl'>>;
      for (const k of ['fullName', 'headline', 'email', 'phone', 'location', 'linkedInUrl', 'portfolioUrl'] as const) {
        if (typeof id[k] === 'string' && id[k]) (partial as Record<string, unknown>)[k] = id[k];
      }
    }
    if (typeof ops.education === 'string' && ops.education.trim()) {
      partial.education = ops.education;
    }
    if (Array.isArray(ops.skillsReorder) && ops.skillsReorder.length > 0) {
      // safety: only accept a reorder that is a permutation of existing skills
      // (or a strict subset ordering) — the tailor tool must never add skills
      const existing = new Set(profile.skills.map((s) => s.toLowerCase()));
      const clean = (ops.skillsReorder as string[]).filter((s) => existing.has(String(s).toLowerCase()));
      const remainder = profile.skills.filter((s) => !clean.some((c) => c.toLowerCase() === s.toLowerCase()));
      if (clean.length > 0) partial.skills = [...clean, ...remainder];
    }
  }

  // honesty gate (#377): a patch that reproduces the current state byte-for-
  // byte is not an update — strip those keys so callers see an empty merge
  // and report 'no visible change' instead of claiming success against
  // contrary evidence on the preview. deep compare: experience/skills arrays
  // and design objects can be semantically identical despite new references.
  const sameValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  for (const k of Object.keys(partial) as Array<keyof ResumeProfile>) {
    if (sameValue(partial[k], profile[k])) delete partial[k];
  }

  return partial;
}
