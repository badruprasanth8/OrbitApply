/**
 * Orbit AI workflow categories — the 5 specialized sub-tabs of the copilot.
 * Each category carries its own focus copy, starter chips, and the tool
 * subset the server scopes the LLM schema to (small local models pick tools
 * far more reliably from a focused schema). The category ids mirror
 * COPILOT_CATEGORIES in server/mcp/resumeTools.mjs — a contract test pins
 * the two sides together.
 *
 * The draft working copy, undo/redo stack, and Before/After slider are
 * deliberately NOT per-category: edits accumulate across tabs into the
 * single "Unsaved AI Draft" until the user explicitly saves.
 */

export type CopilotCategoryId = 'design' | 'content' | 'profile' | 'tailor' | 'interview';

export interface CopilotChip {
  /** chip label shown in the empty-state starter cards */
  label: string;
  /** prompt text used when the chip is activated */
  prompt: string;
  /** send: fire immediately · compose: drop into the composer for editing first */
  behavior: 'send' | 'compose';
}

export interface CopilotCategory {
  id: CopilotCategoryId;
  label: string;
  /** short plain-English focus line shown as the context badge */
  focus: string;
  /** server-side tool names this category scopes to (mirrors CATEGORY_TOOLS) */
  tools: string[];
  chips: CopilotChip[];
}

export const COPILOT_CATEGORY_LIST: CopilotCategory[] = [
  {
    id: 'design',
    label: 'Design & UI',
    focus: 'Fonts, colors, layout, page-fit & photo',
    tools: ['set_resume_theme', 'update_layout', 'toggle_ats_photo', 'autofit_single_page'],
    chips: [
      { label: 'Switch to Executive Serif', prompt: 'Switch my resume to an executive serif style', behavior: 'send' },
      { label: 'Emerald accent + 2-column', prompt: 'Use an emerald accent color with a two-column layout', behavior: 'send' },
      { label: 'Fit cleanly on 1 page', prompt: 'Fit my resume cleanly on one page', behavior: 'send' },
      { label: 'Hide photo for strict ATS', prompt: 'Hide the photo for strict ATS compliance', behavior: 'send' },
    ],
  },
  {
    id: 'content',
    label: 'Resume Content',
    focus: 'Bullets, summary & action verbs — verified facts only',
    tools: ['polish_bullets_grounded', 'rewrite_bullets', 'update_summary', 'reorder_highlights'],
    chips: [
      { label: '@quantify-impact polish my bullets', prompt: '@quantify-impact polish my bullets without inventing any metrics', behavior: 'send' },
      { label: 'Make summary punchier for leadership', prompt: 'Make my summary punchier for leadership roles', behavior: 'send' },
      { label: 'Highlight HR operations & payroll impact', prompt: 'Highlight HR operations and payroll impact in my existing bullets', behavior: 'send' },
    ],
  },
  {
    id: 'profile',
    label: 'Profile & Data',
    focus: 'Roles, education, certifications & contact details',
    tools: ['add_or_edit_experience', 'add_skill_with_evidence', 'update_identity', 'update_education'],
    chips: [
      { label: 'Add a new certification', prompt: 'Add this certification to my profile: ', behavior: 'compose' },
      { label: 'Add LinkedIn & portfolio links', prompt: 'Update my contact links — LinkedIn: ', behavior: 'compose' },
      { label: 'Organize skills by HR domain', prompt: 'Organize my skills by HR domain', behavior: 'send' },
    ],
  },
  {
    id: 'tailor',
    label: 'Job Tailor & Cover',
    focus: 'JD alignment, honest gaps, cover & outreach notes',
    tools: ['tailor_to_jd', 'generate_cover_note', 'draft_recruiter_outreach', 'rewrite_bullets', 'polish_bullets_grounded'],
    chips: [
      { label: 'Paste a JD to tailor my resume', prompt: '', behavior: 'compose' },
      { label: 'Draft a 300-char recruiter note', prompt: 'Draft a short recruiter outreach note for me', behavior: 'send' },
      { label: 'Show honest skill gaps for this role', prompt: 'Show my honest skill gaps for this role', behavior: 'send' },
    ],
  },
  {
    id: 'interview',
    label: 'Interview & Offer',
    focus: 'STAR stories, gap defense & offer review',
    tools: ['generate_interview_prep', 'analyze_offer_ctc', 'draft_followup_note'],
    chips: [
      { label: 'Prep STAR stories from my resume', prompt: 'Prep STAR interview stories from my resume', behavior: 'send' },
      { label: 'How do I defend missing skills?', prompt: 'How do I defend my missing skills honestly in interviews?', behavior: 'send' },
      { label: 'Review an offer & expected CTC', prompt: 'Review this offer and my expected CTC: ', behavior: 'compose' },
    ],
  },
];

export const DEFAULT_CATEGORY: CopilotCategoryId = 'design';

export function getCategory(id: CopilotCategoryId): CopilotCategory {
  return COPILOT_CATEGORY_LIST.find((c) => c.id === id) ?? COPILOT_CATEGORY_LIST[0];
}
