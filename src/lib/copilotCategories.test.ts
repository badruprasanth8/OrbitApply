import { describe, it, expect } from 'vitest';
import { COPILOT_CATEGORY_LIST, getCategory, DEFAULT_CATEGORY } from './copilotCategories';
import { applyCopilotPatchToProfile } from './copilotPatch';
import type { ResumeProfile } from '../types';
// server-side registry — the two sides are contract-pinned by these tests
// @ts-expect-error plain-JS server module, no type declarations
import { TOOL_DEFS, CATEGORY_TOOLS, toolsForCategory, COPILOT_CATEGORIES, routeLocalCommand, executeTool, resetSessions } from '../../server/mcp/resumeTools.mjs';

const serverToolNames = new Set(TOOL_DEFS.map((t: { name: string }) => t.name));

describe('copilot category contract', () => {
  it('exposes exactly the 5 specialized workflow categories', () => {
    expect(COPILOT_CATEGORY_LIST.map((c) => c.id)).toEqual(['design', 'content', 'profile', 'tailor', 'interview']);
    expect(COPILOT_CATEGORIES).toEqual(['design', 'content', 'profile', 'tailor', 'interview']);
  });

  it('client category ids mirror the server category ids exactly', () => {
    expect([...COPILOT_CATEGORY_LIST.map((c) => c.id)].sort()).toEqual([...COPILOT_CATEGORIES].sort());
  });

  it('every client-scoped tool exists in the server registry', () => {
    for (const cat of COPILOT_CATEGORY_LIST) {
      for (const tool of cat.tools) {
        expect(serverToolNames.has(tool), `${cat.id} scopes unknown tool ${tool}`).toBe(true);
      }
    }
  });

  it('client tool subsets mirror the server CATEGORY_TOOLS exactly', () => {
    for (const cat of COPILOT_CATEGORY_LIST) {
      expect([...cat.tools].sort()).toEqual([...CATEGORY_TOOLS[cat.id]].sort());
    }
  });

  it('toolsForCategory scopes to the subset plus undo/redo, and null means unscoped', () => {
    expect(toolsForCategory('design')!.sort()).toEqual([...CATEGORY_TOOLS.design, 'undo_last_change', 'redo_last_change'].sort());
    expect(toolsForCategory('interview')).toContain('generate_interview_prep');
    expect(toolsForCategory('interview')).not.toContain('set_resume_theme');
    expect(toolsForCategory('nonexistent')).toBeNull();
    expect(toolsForCategory(null)).toBeNull();
  });

  it('each category has a non-empty focus line and at least 3 starter chips', () => {
    for (const cat of COPILOT_CATEGORY_LIST) {
      expect(cat.focus.length).toBeGreaterThan(10);
      expect(cat.chips.length).toBeGreaterThanOrEqual(3);
      for (const chip of cat.chips) {
        expect(chip.label.length).toBeGreaterThan(3);
        if (chip.behavior === 'send') expect(chip.prompt.length).toBeGreaterThan(5);
      }
    }
  });

  it('getCategory falls back to the default for unknown ids', () => {
    expect(getCategory(DEFAULT_CATEGORY).id).toBe(DEFAULT_CATEGORY);
    expect(getCategory('bogus' as never).id).toBe(COPILOT_CATEGORY_LIST[0].id);
  });
});

describe('deterministic router covers the generation workflows', () => {
  it('routes cover notes, outreach, interview prep, offer review, followups, and summary tightening', () => {
    expect(routeLocalCommand('write a cover letter for me')!.some((c: { tool: string }) => c.tool === 'generate_cover_note')).toBe(true);
    expect(routeLocalCommand('draft a recruiter outreach note')!.some((c: { tool: string }) => c.tool === 'draft_recruiter_outreach')).toBe(true);
    expect(routeLocalCommand('prep STAR interview stories from my resume')!.some((c: { tool: string }) => c.tool === 'generate_interview_prep')).toBe(true);
    expect(routeLocalCommand('review this offer and expected CTC')!.some((c: { tool: string }) => c.tool === 'analyze_offer_ctc')).toBe(true);
    expect(routeLocalCommand('write a follow-up note')!.some((c: { tool: string }) => c.tool === 'draft_followup_note')).toBe(true);
    expect(routeLocalCommand('make my summary punchier')!.some((c: { tool: string }) => c.tool === 'update_summary')).toBe(true);
  });

  it('routes jd tailoring only when a job description is attached', () => {
    const withJd = routeLocalCommand('tailor my resume\n\n[Attached Job Description]\nHR manager needed');
    expect(withJd!.some((c: { tool: string }) => c.tool === 'tailor_to_jd')).toBe(true);
    const bare = routeLocalCommand('tailor my resume please') ?? [];
    expect(bare.some((c: { tool: string }) => c.tool === 'tailor_to_jd')).toBe(false);
  });
});

describe('new mutation tools execute with validated args', () => {
  it('update_summary tighten + reorder_highlights + update_identity + update_education produce correct patches', () => {
    resetSessions();
    const base = { sessionId: 's1', profileId: 'p1' };
    const sum = executeTool({ ...base, tool: 'update_summary', args: { tighten: true } });
    expect(sum.patch.profile.summaryOp).toEqual({ tighten: true });
    const rh = executeTool({ ...base, tool: 'reorder_highlights', args: { experienceIndex: 0, order: [2, 0, 1] } });
    expect(rh.patch.profile.reorderHighlights).toEqual({ experienceIndex: 0, order: [2, 0, 1] });
    const idt = executeTool({ ...base, tool: 'update_identity', args: { linkedInUrl: 'https://linkedin.com/in/x' } });
    expect(idt.patch.profile.identity.linkedInUrl).toBe('https://linkedin.com/in/x');
    const edu = executeTool({ ...base, tool: 'update_education', args: { education: 'MBA HR, 2020' } });
    expect(edu.patch.profile.education).toBe('MBA HR, 2020');
  });

  it('rejects invalid args honestly', () => {
    resetSessions();
    expect(() => executeTool({ sessionId: 's', profileId: 'p', tool: 'reorder_highlights', args: { experienceIndex: -1, order: [] } })).toThrow();
    expect(() => executeTool({ sessionId: 's', profileId: 'p', tool: 'update_education', args: {} })).toThrow();
  });
});

function baseProfile(): ResumeProfile {
  return {
    fullName: 'Test User', headline: '', email: '', phone: '', location: '', linkedInUrl: '', portfolioUrl: '',
    targetRoles: [], preferredLocations: [], workMode: 'any', minSalary: 0, yearsExperience: 5,
    summary: 'Results-driven HR professional with a proven track record of success in payroll.',
    skills: ['Payroll', 'Onboarding', 'Compliance'],
    experience: [
      { id: 'e1', role: 'HR Ops', company: 'Teva', duration: '2021–', highlights: ['first bullet', 'second bullet', 'third bullet'] },
    ],
    education: '', approved: false,
  } as ResumeProfile;
}

describe('client patch resolver for category mutation ops', () => {
  it('update_summary tighten strips filler without inventing content', () => {
    const out = applyCopilotPatchToProfile(baseProfile(), { profile: { summaryOp: { tighten: true } } } as never);
    expect(out.summary).not.toMatch(/results-driven/i);
    expect(out.summary).not.toMatch(/proven track record/i);
    expect(out.summary).toContain('payroll');
  });

  it('reorder_highlights reorders by index and never drops bullets', () => {
    const out = applyCopilotPatchToProfile(baseProfile(), { profile: { reorderHighlights: { experienceIndex: 0, order: [2, 0] } } } as never);
    expect(out.experience![0].highlights).toEqual(['third bullet', 'first bullet', 'second bullet']);
  });

  it('update_identity only touches supplied fields', () => {
    const out = applyCopilotPatchToProfile(baseProfile(), { profile: { identity: { linkedInUrl: 'https://x', phone: '123' } } } as never);
    expect(out.linkedInUrl).toBe('https://x');
    expect(out.phone).toBe('123');
    expect(out.fullName).toBeUndefined();
  });

  it('skillsReorder can never introduce skills the user does not have', () => {
    const out = applyCopilotPatchToProfile(baseProfile(), { profile: { skillsReorder: ['Compliance', 'INVENTED-SKILL', 'Payroll'] } } as never);
    expect(out.skills).toEqual(['Compliance', 'Payroll', 'Onboarding']);
    expect(out.skills).not.toContain('INVENTED-SKILL');
  });

  it('update_education replaces the section text', () => {
    const out = applyCopilotPatchToProfile(baseProfile(), { profile: { education: 'MBA HR' } } as never);
    expect(out.education).toBe('MBA HR');
  });
});
