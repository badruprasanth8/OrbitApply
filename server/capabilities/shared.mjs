/** Shared primitives for declarative capability lane handlers. */
import crypto from 'node:crypto';
import { executeTool } from '../mcp/resumeTools.mjs';
import {
  extractAttachedJd,
  computeTailorAlignment,
  extractJdKeywords,
  generateCoverNote,
  generateRecruiterOutreach,
  generateInterviewPrep,
  analyzeOfferCtc,
  generateFollowupNote,
} from '../ai/copilotGenerators.mjs';

export function capabilityText(capability, summary, extra = {}) {
  return {
    tool: capability.id,
    capability: { id: capability.id, lane: capability.lane, title: capability.title, maturity: capability.maturity },
    noOp: true,
    patch: {},
    summary,
    ...extra,
  };
}

export function capabilityInsight(kind, title, data = {}) {
  return { kind, title, ...data };
}

export function mutationThroughTool({ capability, ctx, tool, args = {}, transform = null }) {
  const out = executeTool({
    sessionId: ctx.sessionId,
    profileId: ctx.profileId,
    expectedRevision: ctx.expectedRevision,
    tool,
    args,
  });
  return {
    tool: capability.id,
    capability: { id: capability.id, lane: capability.lane, title: capability.title, maturity: capability.maturity },
    revision: out.revision,
    patch: transform ? transform(out.patch) : out.patch,
    inversePatch: out.inversePatch,
    summary: out.summary,
  };
}

export function requireProfile(profile) {
  return Boolean(profile && typeof profile === 'object' && Object.keys(profile).length > 0);
}

export function evidenceLines(profile, limit = 8) {
  const lines = [];
  for (const exp of profile?.experience ?? []) {
    for (const h of exp.highlights ?? []) {
      if (String(h).trim()) lines.push({ source: `${exp.role ?? 'role'}${exp.company ? ' · ' + exp.company : ''}`, text: String(h).trim() });
      if (lines.length >= limit) return lines;
    }
  }
  return lines;
}

export function profileCompletion(profile) {
  const checks = [
    ['fullName', Boolean(profile?.fullName?.trim()), 'Add your full name'],
    ['headline', Boolean(profile?.headline?.trim()), 'Add a target-role headline'],
    ['email', Boolean(profile?.email?.trim()), 'Add a reachable email'],
    ['phone', Boolean(profile?.phone?.trim()), 'Add a phone number'],
    ['location', Boolean(profile?.location?.trim()), 'Add city/region for ATS forms'],
    ['summary', Boolean(profile?.summary?.trim()), 'Add a concise professional summary'],
    ['skills', Array.isArray(profile?.skills) && profile.skills.length >= 5, 'Add at least five verified skills'],
    ['experience', Array.isArray(profile?.experience) && profile.experience.length > 0, 'Add at least one experience entry'],
    ['education', Boolean(profile?.education?.trim()), 'Add education'],
  ];
  const passed = checks.filter(([, ok]) => ok).length;
  return {
    score: Math.round((passed / checks.length) * 100),
    checks: checks.map(([key, ok, advice]) => ({ key, ok, advice })),
    missing: checks.filter(([, ok]) => !ok).map(([key, , advice]) => ({ key, advice })),
  };
}

export function keywordCoverage(profile, jdText) {
  const alignment = computeTailorAlignment(profile ?? {}, jdText ?? '');
  if (!alignment) return null;
  const total = Math.max(1, alignment.keywords.length);
  const covered = total - Math.min(total, alignment.missing.length);
  return { ...alignment, coveragePct: Math.round((covered / total) * 100) };
}

export function fingerprint(value) {
  return crypto.createHash('sha256').update(JSON.stringify(value ?? null)).digest('hex').slice(0, 16);
}

export {
  extractAttachedJd,
  computeTailorAlignment,
  extractJdKeywords,
  generateCoverNote,
  generateRecruiterOutreach,
  generateInterviewPrep,
  analyzeOfferCtc,
  generateFollowupNote,
};
