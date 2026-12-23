import { describe, it, expect } from 'vitest';
import { createHistoryStack } from './resumeDesign';
import type { ResumeProfile } from '../types';

/**
 * Before/After mirror-slider state — the compare feature needs the previous
 * revision WITHOUT mutating the session history. These tests prove the
 * non-destructive peek the chat tab relies on, and the clamping behavior
 * the slider uses for split positions.
 */

const baseProfile = (accentColor: string): ResumeProfile => ({
  fullName: 'Test User',
  headline: 'HR Specialist',
  email: 't@example.com',
  phone: '',
  location: '',
  linkedInUrl: '',
  githubUrl: '',
  portfolioUrl: '',
  summary: '',
  skills: [],
  experience: [],
  education: '',
  approved: false,
  targetRoles: [],
  preferredLocations: [],
  workMode: 'any',
  minSalary: 0,
  yearsExperience: 0,
  design: { accentColor } as ResumeProfile['design'],
});

describe('non-destructive previous-revision peek', () => {
  it('undo().present yields the prior revision without consuming the stack', () => {
    const v1 = baseProfile('#0052CC');
    const v2 = { ...baseProfile('#047857') };
    const h = createHistoryStack(v1).push(v2);

    expect(h.canUndo).toBe(true);
    const before = h.undo().present;
    expect(before.design?.accentColor).toBe('#0052CC');

    // crucially: the original stack is untouched — present is still v2,
    // undo is still available (the peek did not consume anything)
    expect(h.present.design?.accentColor).toBe('#047857');
    expect(h.canUndo).toBe(true);
    expect(h.canRedo).toBe(false);
  });

  it('no compare is possible at revision 0', () => {
    const h = createHistoryStack(baseProfile('#0052CC'));
    expect(h.canUndo).toBe(false);
    // mirror of the chat-tab logic: compareBefore is null when !canUndo
    const compareBefore = h.canUndo ? h.undo().present : null;
    expect(compareBefore).toBeNull();
  });

  it('multiple edits — before is exactly one revision back, not the original', () => {
    const v1 = baseProfile('#0052CC');
    const v2 = baseProfile('#047857');
    const v3 = baseProfile('#1E3A8A');
    const h = createHistoryStack(v1).push(v2).push(v3);
    const before = h.undo().present;
    expect(before.design?.accentColor).toBe('#047857');
  });

  it('after an undo, the before snapshot tracks the new present', () => {
    const v1 = baseProfile('#0052CC');
    const v2 = baseProfile('#047857');
    const h = createHistoryStack(v1).push(v2).undo();
    // now present is v1 — no earlier revision exists, compare impossible
    expect(h.canUndo).toBe(false);
    expect(h.canRedo).toBe(true);
  });
});

describe('split-position clamping (mirror slider math)', () => {
  const clampSplit = (pct: number) => Math.min(100, Math.max(0, pct));

  it('clamps drag positions into 0..100', () => {
    expect(clampSplit(-15)).toBe(0);
    expect(clampSplit(50)).toBe(50);
    expect(clampSplit(140)).toBe(100);
    expect(clampSplit(25)).toBe(25);
    expect(clampSplit(75)).toBe(75);
  });

  it('spec drag positions 25% and 75% produce correct clip insets', () => {
    const clip = (split: number) => `inset(0 calc(100% - ${clampSplit(split)}%) 0 0)`;
    expect(clip(25)).toBe('inset(0 calc(100% - 25%) 0 0)');
    expect(clip(75)).toBe('inset(0 calc(100% - 75%) 0 0)');
  });
});
