import { describe, it, expect } from 'vitest';
import { applyCopilotPatchToProfile } from './copilotPatch';
import { createHistoryStack, DEFAULT_RESUME_DESIGN, clampDesignConfig } from './resumeDesign';
import type { ResumeProfile } from '../types';
import type { CopilotPatch } from '../components/OrbitAiCopilot';

// AI Editor chat tab session semantics — multi-patch commands must merge into
// ONE history entry so a single undo restores the exact pre-command state,
// and patches must never mutate the source profile object.

const baseProfile = (): ResumeProfile => ({
  fullName: 'Test User',
  headline: 'HR Specialist',
  email: 't@example.com',
  phone: '',
  location: '',
  linkedInUrl: '',
  portfolioUrl: '',
  targetRoles: [],
  preferredLocations: [],
  workMode: 'any',
  minSalary: 0,
  yearsExperience: 3,
  summary: 'Experienced HR professional.',
  skills: ['Onboarding'],
  experience: [
    { id: 'exp-1', role: 'HR Generalist', company: 'Teva', duration: '2021 — Present', highlights: ['Responsible for onboarding processes'] },
  ],
  education: '',
  approved: false,
  design: { ...DEFAULT_RESUME_DESIGN },
});

describe('applyCopilotPatchToProfile', () => {
  it('applies design patches without mutating the source profile', () => {
    const p = baseProfile();
    const before = JSON.stringify(p);
    const partial = applyCopilotPatchToProfile(p, { design: { accentColor: '#4F46E5', columns: 'two' } });
    expect(JSON.stringify(p)).toBe(before);
    expect((partial.design as { accentColor: string }).accentColor).toBe('#4F46E5');
    expect((partial.design as { columns: string }).columns).toBe('two');
  });

  it('autofit flag steps margins down instead of writing a literal key', () => {
    const p = baseProfile();
    const partial = applyCopilotPatchToProfile(p, { design: { autofit: true } });
    const d = partial.design as { marginXMm: number; autofit?: boolean };
    expect(d.marginXMm).toBeLessThanOrEqual(clampDesignConfig(p.design!).marginXMm);
    expect(d.autofit).toBeUndefined();
  });

  it('skill additions are deduplicated case-insensitively', () => {
    const p = baseProfile();
    const dup = applyCopilotPatchToProfile(p, { profile: { addSkill: 'onboarding' } });
    expect(dup.skills).toBeUndefined();
    const fresh = applyCopilotPatchToProfile(p, { profile: { addSkill: 'Payroll' } });
    expect(fresh.skills).toContain('Payroll');
    expect(fresh.skills).toHaveLength(2);
  });

  it('experience edits preserve omitted optional fields', () => {
    const p = baseProfile();
    const partial = applyCopilotPatchToProfile(p, {
      profile: { experienceOp: { id: 'exp-1', role: 'HR Lead', company: 'Teva' } },
    });
    expect(partial.experience![0]).toMatchObject({
      id: 'exp-1', role: 'HR Lead', company: 'Teva', duration: '2021 — Present', highlights: ['Responsible for onboarding processes'],
    });
  });

  it('polish rewords existing bullets only — never adds facts', () => {
    const p = baseProfile();
    // filler-laden bullet so the concise pass has something to transform
    p.experience[0].highlights = ['Utilized various different tools in order to streamline onboarding processes'];
    const partial = applyCopilotPatchToProfile(p, { profile: { polishBullets: { experienceId: null } } });
    const bullets = partial.experience![0].highlights;
    expect(bullets).toHaveLength(1);
    // grounded polish keeps the original content — no invented metrics
    expect(bullets[0]).toContain('onboarding');
    expect(bullets[0]).not.toMatch(/\d+%/);
    expect(bullets[0]).not.toContain('in order to');
  });

  it('honesty gate: a byte-identical patch is stripped — no false success (#377)', () => {
    const p = baseProfile();
    // filler-free bullet: concise polish is a genuine no-op on this text
    const partial = applyCopilotPatchToProfile(p, { profile: { polishBullets: { experienceId: null } } });
    expect(partial.experience).toBeUndefined();
    // and a summary rewrite echoing the current text must not claim an update
    const echo = applyCopilotPatchToProfile(p, { profile: { summaryOp: { text: p.summary } } });
    expect(echo.summary).toBeUndefined();
    // while a genuinely new summary survives the gate
    const real = applyCopilotPatchToProfile(p, { profile: { summaryOp: { text: 'A different summary entirely.' } } });
    expect(real.summary).toBe('A different summary entirely.');
  });
});

describe('chat-tab session undo/redo coherence', () => {
  it('multi-patch command merges into ONE history entry — single undo restores exact pre-state', () => {
    const p = baseProfile();
    let history = createHistoryStack(p);

    // Simulate the chat tab merge: two patches (theme + layout) applied as one entry.
    const patch1: CopilotPatch = { design: { accentColor: '#4F46E5' } };
    const patch2: CopilotPatch = { design: { columns: 'two' } };
    let merged: Partial<ResumeProfile> = {};
    for (const patch of [patch1, patch2]) {
      const step = applyCopilotPatchToProfile({ ...history.present, ...merged } as ResumeProfile, patch);
      merged = { ...merged, ...step };
    }
    const next = { ...history.present, ...merged };
    history = history.push(next);

    const d = history.present.design!;
    expect(d.accentColor).toBe('#4F46E5');
    expect(d.columns).toBe('two');

    // ONE undo reverts BOTH changes — the pre-command state, exactly.
    history = history.undo();
    expect(history.present.design!.accentColor).toBe(p.design!.accentColor);
    expect(history.present.design!.columns).toBe(p.design!.columns);

    // Redo restores the compound edit.
    history = history.redo();
    expect(history.present.design!.accentColor).toBe('#4F46E5');
  });

  it('two independent sessions never share history state', () => {
    const p = baseProfile();
    let sessionA = createHistoryStack(p);
    const sessionB = createHistoryStack(p);

    const step = applyCopilotPatchToProfile(p, { design: { accentColor: '#047857' } });
    sessionA = sessionA.push({ ...p, ...step });

    // B is untouched — nothing to undo, present unchanged.
    expect(sessionB.canUndo).toBe(false);
    expect(sessionB.present.design!.accentColor).toBe(p.design!.accentColor);
    // A holds its own edit.
    expect(sessionA.present.design!.accentColor).toBe('#047857');
  });
});
