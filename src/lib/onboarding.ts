import type { ResumeProfile } from '../types';

export interface ProfileSlot {
  key: string;
  label: string;
  filled: boolean;
  required: boolean;
}

/** A profile is "empty" when it lacks the basic identity needed to scan/apply. */
export function isProfileEmpty(p: ResumeProfile | null | undefined): boolean {
  if (!p) return true;
  return !p.fullName.trim() || !p.email.trim();
}

/** Tracked slots used by the onboarding wizard progress ring + amber highlights. */
export function profileSlots(p: ResumeProfile): ProfileSlot[] {
  const hasSummaryOrExp = Boolean(p.summary.trim()) || p.experience.length > 0;
  return [
    { key: 'fullName', label: 'Full name', filled: Boolean(p.fullName.trim()), required: true },
    { key: 'email', label: 'Email', filled: Boolean(p.email.trim()), required: true },
    { key: 'headline', label: 'Professional headline', filled: Boolean(p.headline.trim()), required: true },
    { key: 'phone', label: 'Phone', filled: Boolean(p.phone.trim()), required: false },
    { key: 'location', label: 'Location', filled: Boolean(p.location.trim()), required: false },
    { key: 'linkedInUrl', label: 'LinkedIn URL', filled: Boolean(p.linkedInUrl.trim()), required: false },
    { key: 'summary', label: 'Summary or experience', filled: hasSummaryOrExp, required: true },
    { key: 'skills', label: 'At least 3 skills', filled: p.skills.filter((s) => s.trim()).length >= 3, required: true },
    { key: 'experience', label: 'Experience entry', filled: p.experience.length > 0, required: false },
    { key: 'education', label: 'Education', filled: Boolean(p.education.trim()), required: false },
  ];
}

export function profileCompletion(p: ResumeProfile): { pct: number; slots: ProfileSlot[]; filledCount: number; totalCount: number } {
  const slots = profileSlots(p);
  const filledCount = slots.filter((s) => s.filled).length;
  return { pct: Math.round((filledCount / slots.length) * 100), slots, filledCount, totalCount: slots.length };
}

/** Required-field readiness gate for the wizard's Next CTA (mirrors ProfileStage missing rules + email). */
export function requiredMissing(p: ResumeProfile): string[] {
  return profileSlots(p).filter((s) => s.required && !s.filled).map((s) => s.label);
}

export function isProfileReady(p: ResumeProfile): boolean {
  return requiredMissing(p).length === 0;
}
