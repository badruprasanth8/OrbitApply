/**
 * Session-scoped MCP Tool Registry — the only path through which AI may edit
 * a resume. The LLM never mutates state directly; it invokes typed tools whose
 * arguments are Zod-validated, and every execution is scoped to one
 * (sessionId, profileId) pair with optimistic-concurrency revision checking.
 *
 * Isolation guarantee: sessions are keyed `${sessionId}:${profileId}` — a patch
 * computed for one session can never be written into another's undo/redo
 * stack, and a stale expectedRevision is rejected with a conflict instead of
 * silently clobbering newer edits.
 */
import { z } from 'zod';
import { GENERATION_TOOLS, runGenerationTool } from '../ai/copilotGenerators.mjs';

// ---------- argument schemas ----------

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'accent must be a #rrggbb hex color');

const setResumeThemeArgs = z.object({
  accentColor: hexColor.optional(),
  fontFamily: z.string().min(1).max(60).optional(),
  headingFontFamily: z.string().min(1).max(60).optional(),
  templateId: z.string().min(1).max(60).optional(),
});

const updateLayoutArgs = z.object({
  columns: z.enum(['one', 'two', 'mix']).optional(),
  leftColumnPct: z.number().min(20).max(50).optional(),
  marginXMm: z.number().min(8).max(30).optional(),
  marginYMm: z.number().min(8).max(30).optional(),
  lineHeight: z.number().min(1.1).max(1.8).optional(),
  baseFontPt: z.number().min(8).max(13).optional(),
});

const addOrEditExperienceArgs = z.object({
  id: z.string().max(80).optional(),
  role: z.string().min(1).max(120),
  company: z.string().max(120).optional(),
  duration: z.string().max(60).optional(),
  highlights: z.array(z.string().max(300)).max(12).optional(),
});

const addSkillArgs = z.object({
  skill: z.string().min(1).max(80),
  evidence: z.string().max(300).optional(),
});

const polishBulletsArgs = z.object({
  experienceId: z.string().max(80).optional(),
});

const rewriteBulletsArgs = z.object({
  bulletsByExperience: z.record(z.array(z.string().min(1).max(400))),
});

const togglePhotoArgs = z.object({
  show: z.boolean(),
});

const autofitArgs = z.object({}).strict();

const updateSummaryArgs = z.object({
  text: z.string().min(1).max(1200).optional(),
  tighten: z.boolean().optional(),
});

const reorderHighlightsArgs = z.object({
  experienceIndex: z.number().int().min(0).max(30),
  order: z.array(z.number().int().min(0).max(30)).min(1).max(20),
});

const updateIdentityArgs = z.object({
  fullName: z.string().min(1).max(120).optional(),
  headline: z.string().max(160).optional(),
  email: z.string().max(120).optional(),
  phone: z.string().max(40).optional(),
  location: z.string().max(120).optional(),
  linkedInUrl: z.string().max(200).optional(),
  portfolioUrl: z.string().max(200).optional(),
});

const updateEducationArgs = z.object({
  education: z.string().min(1).max(600),
});

const tailorToJdArgs = z.object({
  orderedSkills: z.array(z.string().max(80)).max(60).optional(),
  emphasized: z.array(z.string().max(80)).max(30).optional(),
  missing: z.array(z.string().max(80)).max(30).optional(),
});

const generationArgs = z.object({
  focus: z.string().max(400).optional(),
});

const emptyArgs = z.object({}).strict();

// ---------- tool registry ----------

export const TOOL_DEFS = [
  {
    name: 'set_resume_theme',
    description: 'Change the resume visual theme: accent color, fonts, or template. Styling only — never touches content.',
    schema: setResumeThemeArgs,
    inputSchema: {
      type: 'object',
      properties: {
        accentColor: { type: 'string', description: '#rrggbb hex, e.g. #047857 for emerald' },
        fontFamily: { type: 'string', description: 'body font, e.g. Georgia for serif, DM Sans for sans' },
        headingFontFamily: { type: 'string' },
        templateId: { type: 'string' },
      },
    },
  },
  {
    name: 'update_layout',
    description: 'Change layout structure: one/two-column mix, column width, margins, line height, base font size.',
    schema: updateLayoutArgs,
    inputSchema: {
      type: 'object',
      properties: {
        columns: { type: 'string', enum: ['one', 'two', 'mix'] },
        leftColumnPct: { type: 'number' },
        marginXMm: { type: 'number' },
        marginYMm: { type: 'number' },
        lineHeight: { type: 'number' },
        baseFontPt: { type: 'number' },
      },
    },
  },
  {
    name: 'add_or_edit_experience',
    description: 'Add a new experience entry or edit an existing one by id. STRICT RULE: only user-supplied facts — never invent companies, roles, or metrics.',
    schema: addOrEditExperienceArgs,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        role: { type: 'string' },
        company: { type: 'string' },
        duration: { type: 'string' },
        highlights: { type: 'array', items: { type: 'string' } },
      },
      required: ['role'],
    },
  },
  {
    name: 'add_skill_with_evidence',
    description: 'Add a skill the user explicitly states they have. Evidence text records where the user said it — never add skills the user did not claim.',
    schema: addSkillArgs,
    inputSchema: {
      type: 'object',
      properties: {
        skill: { type: 'string' },
        evidence: { type: 'string' },
      },
      required: ['skill'],
    },
  },
  {
    name: 'polish_bullets_grounded',
    description: 'Tighten grammar and punctuation of existing experience bullets WITHOUT adding facts, numbers, or claims. Purely editorial.',
    schema: polishBulletsArgs,
    inputSchema: {
      type: 'object',
      properties: { experienceId: { type: 'string' } },
    },
  },
  {
    name: 'rewrite_bullets',
    description: 'Apply explicit bullet rewrites produced by the connected LLM from the user\'s own existing bullets. Never invents facts — the anti-fabrication gate validates digit tokens before this tool runs.',
    schema: rewriteBulletsArgs,
    inputSchema: {
      type: 'object',
      properties: { bulletsByExperience: { type: 'object' } },
      required: ['bulletsByExperience'],
    },
  },
  {
    name: 'toggle_ats_photo',
    description: 'Show or hide the resume headshot photo (ATS-safe versions usually hide it).',
    schema: togglePhotoArgs,
    inputSchema: {
      type: 'object',
      properties: { show: { type: 'boolean' } },
      required: ['show'],
    },
  },
  {
    name: 'autofit_single_page',
    description: 'Tighten margins, line height and font one notch to pull an overflowing resume back to one page.',
    schema: autofitArgs,
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'undo_last_change',
    description: 'Revert the most recent AI-applied change in this session.',
    schema: emptyArgs,
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'redo_last_change',
    description: 'Re-apply the most recently undone AI change in this session.',
    schema: emptyArgs,
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'update_summary',
    description: 'Replace the professional summary with user-supplied text, or tighten the existing summary deterministically (no new facts, ever).',
    schema: updateSummaryArgs,
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'explicit replacement text the user supplied or approved' },
        tighten: { type: 'boolean', description: 'strip filler from the existing summary without adding facts' },
      },
    },
  },
  {
    name: 'reorder_highlights',
    description: 'Reorder the bullets of one experience entry by array index — emphasis only, content unchanged.',
    schema: reorderHighlightsArgs,
    inputSchema: {
      type: 'object',
      properties: {
        experienceIndex: { type: 'number' },
        order: { type: 'array', items: { type: 'number' }, description: 'original bullet indices in their new order' },
      },
      required: ['experienceIndex', 'order'],
    },
  },
  {
    name: 'update_identity',
    description: 'Update contact/identity fields (name, headline, email, phone, location, links). Only user-supplied values — never invented.',
    schema: updateIdentityArgs,
    inputSchema: {
      type: 'object',
      properties: {
        fullName: { type: 'string' }, headline: { type: 'string' }, email: { type: 'string' },
        phone: { type: 'string' }, location: { type: 'string' }, linkedInUrl: { type: 'string' }, portfolioUrl: { type: 'string' },
      },
    },
  },
  {
    name: 'update_education',
    description: 'Replace the education section text with user-supplied content.',
    schema: updateEducationArgs,
    inputSchema: {
      type: 'object',
      properties: { education: { type: 'string' } },
      required: ['education'],
    },
  },
  {
    name: 'tailor_to_jd',
    description: 'Align the resume to a job description the user pasted: reorders skills so JD-matching skills lead and reports honest gaps. Never adds skills the user does not have.',
    schema: tailorToJdArgs,
    inputSchema: {
      type: 'object',
      properties: {
        orderedSkills: { type: 'array', items: { type: 'string' } },
        emphasized: { type: 'array', items: { type: 'string' } },
        missing: { type: 'array', items: { type: 'string' } },
      },
    },
  },
  {
    name: 'generate_cover_note',
    description: 'Draft a cover note grounded strictly in verified profile facts. Read-only generation — does not mutate the resume.',
    schema: generationArgs,
    inputSchema: { type: 'object', properties: { focus: { type: 'string' } } },
  },
  {
    name: 'draft_recruiter_outreach',
    description: 'Draft a short recruiter outreach note from verified profile facts. Read-only generation.',
    schema: generationArgs,
    inputSchema: { type: 'object', properties: { focus: { type: 'string' } } },
  },
  {
    name: 'generate_interview_prep',
    description: 'Build STAR interview stories from the user\'s own verified bullets, plus honest gap-defense coaching. Read-only generation.',
    schema: generationArgs,
    inputSchema: { type: 'object', properties: { focus: { type: 'string' } } },
  },
  {
    name: 'analyze_offer_ctc',
    description: 'Review offer compensation against the user\'s stated expectations. Read-only analysis.',
    schema: generationArgs,
    inputSchema: { type: 'object', properties: { focus: { type: 'string' } } },
  },
  {
    name: 'draft_screening_reply',
    description: 'Extract screening questions from a pasted recruiter message and draft answers grounded strictly in verified profile facts — gaps flagged, never filled. Read-only generation.',
    schema: generationArgs,
    inputSchema: { type: 'object', properties: { focus: { type: 'string' } } },
  },
  {
    name: 'draft_followup_note',
    description: 'Draft a post-interview follow-up note grounded in verified profile facts. Read-only generation.',
    schema: generationArgs,
    inputSchema: { type: 'object', properties: { focus: { type: 'string' } } },
  },
  {
    name: 'draft_application_followup',
    description: 'Draft a status-check nudge for an unanswered application — no invented conversation. Read-only generation.',
    schema: generationArgs,
    inputSchema: { type: 'object', properties: { focus: { type: 'string' } } },
  },
];

const toolByName = new Map(TOOL_DEFS.map((t) => [t.name, t]));

// ---------- category scoping ----------
// The AI Editor workspace is organized into 5 focused sub-tabs. Small local
// models perform measurably better when the tool schema they are offered is
// scoped to the active workflow instead of the full registry — so each
// category exposes only its relevant subset. undo/redo are always available.

export const COPILOT_CATEGORIES = ['design', 'content', 'profile', 'tailor', 'interview'];

export const CATEGORY_TOOLS = {
  design: ['set_resume_theme', 'update_layout', 'toggle_ats_photo', 'autofit_single_page'],
  content: ['polish_bullets_grounded', 'rewrite_bullets', 'update_summary', 'reorder_highlights'],
  profile: ['add_or_edit_experience', 'add_skill_with_evidence', 'update_identity', 'update_education'],
  tailor: ['tailor_to_jd', 'generate_cover_note', 'draft_recruiter_outreach', 'rewrite_bullets', 'polish_bullets_grounded'],
  interview: ['generate_interview_prep', 'analyze_offer_ctc', 'draft_followup_note', 'draft_screening_reply', 'draft_application_followup'],
};

const ALWAYS_TOOLS = ['undo_last_change', 'redo_last_change'];

/**
 * Resolve the allowed tool-name subset for a category. Returns null when the
 * category is absent/unknown — meaning no scoping (full registry, legacy).
 */
export function toolsForCategory(category) {
  if (!category || !COPILOT_CATEGORIES.includes(category)) return null;
  return [...CATEGORY_TOOLS[category], ...ALWAYS_TOOLS];
}

// ---------- session store ----------

const sessions = new Map();

function sessionKey(sessionId, profileId) {
  return `${sessionId}:${profileId}`;
}

export function getSession(sessionId, profileId) {
  const key = sessionKey(sessionId, profileId);
  if (!sessions.has(key)) {
    sessions.set(key, { revision: 0, undoStack: [], redoStack: [] });
  }
  return sessions.get(key);
}

/** Test helper — wipe all session state. */
export function resetSessions() {
  sessions.clear();
}

// ---------- patch computation (pure, content-safe) ----------

const SERIF_FONTS = new Set(['georgia', 'playfair display', 'source serif 4', 'merriweather', 'lora', 'times new roman']);

function computePatch(name, args) {
  switch (name) {
    case 'set_resume_theme': {
      const design = {};
      const bits = [];
      if (args.accentColor) { design.accentColor = args.accentColor; bits.push(`accent ${args.accentColor}`); }
      if (args.fontFamily) { design.fontFamily = args.fontFamily; bits.push(`${args.fontFamily} body`); }
      if (args.headingFontFamily) { design.headingFontFamily = args.headingFontFamily; bits.push(`${args.headingFontFamily} headings`); }
      if (args.templateId) { design.templateId = args.templateId; bits.push(`template ${args.templateId}`); }
      return { patch: { design }, summary: `Updated theme: ${bits.join(' + ') || 'no changes'}` };
    }
    case 'update_layout': {
      const design = {};
      const bits = [];
      for (const k of ['columns', 'leftColumnPct', 'marginXMm', 'marginYMm', 'lineHeight', 'baseFontPt']) {
        if (args[k] !== undefined) { design[k] = args[k]; bits.push(`${k}=${args[k]}`); }
      }
      return { patch: { design }, summary: `Updated layout: ${bits.join(', ') || 'no changes'}` };
    }
    case 'add_or_edit_experience': {
      return {
        patch: {
          profile: {
            experienceOp: {
              id: args.id ?? null,
              role: args.role,
              ...(args.company !== undefined ? { company: args.company } : {}),
              ...(args.duration !== undefined ? { duration: args.duration } : {}),
              ...(args.highlights !== undefined ? { highlights: args.highlights } : {}),
            },
          },
        },
        summary: args.id ? `Edited experience: ${args.role}` : `Added experience: ${args.role}`,
      };
    }
    case 'add_skill_with_evidence':
      return { patch: { profile: { addSkill: args.skill } }, summary: `Added skill: ${args.skill}` };
    case 'polish_bullets_grounded':
      return { patch: { profile: { polishBullets: { experienceId: args.experienceId ?? null } } }, summary: 'Polished bullets — grammar only, zero new facts' };
    case 'rewrite_bullets': {
      const count = Object.values(args.bulletsByExperience ?? {}).reduce((n, arr) => n + arr.length, 0);
      return { patch: { profile: { rewriteBullets: args.bulletsByExperience } }, summary: `Rewrote ${count} bullets with the connected model — verified zero new metrics` };
    }
    case 'toggle_ats_photo':
      return { patch: { profile: { showPhoto: args.show } }, summary: args.show ? 'Photo visible on resume' : 'Photo hidden (ATS-safe)' };
    case 'autofit_single_page':
      return { patch: { design: { autofit: true } }, summary: 'Auto-fit applied — tightened toward one page' };
    case 'update_summary': {
      if (args.text) return { patch: { profile: { summaryOp: { text: args.text } } }, summary: 'Summary updated with your text' };
      return { patch: { profile: { summaryOp: { tighten: true } } }, summary: 'Summary editorial pass applied — filler phrases removed where present, zero new facts. If nothing needed stripping, your summary is unchanged.' };
    }
    case 'reorder_highlights':
      return {
        patch: { profile: { reorderHighlights: { experienceIndex: args.experienceIndex, order: args.order } } },
        summary: 'Reordered bullets for emphasis — content unchanged',
      };
    case 'update_identity': {
      const identity = {};
      for (const k of ['fullName', 'headline', 'email', 'phone', 'location', 'linkedInUrl', 'portfolioUrl']) {
        if (args[k] !== undefined) identity[k] = args[k];
      }
      return { patch: { profile: { identity } }, summary: `Updated contact details: ${Object.keys(identity).join(', ') || 'no changes'}` };
    }
    case 'update_education':
      return { patch: { profile: { education: args.education } }, summary: 'Education section updated' };
    case 'tailor_to_jd': {
      const matched = args.emphasized ?? [];
      const missing = args.missing ?? [];
      const bits = [];
      if (matched.length > 0) bits.push(`moved ${matched.length} matching skill${matched.length === 1 ? '' : 's'} to the front`);
      if (missing.length > 0) bits.push(`honest gaps: ${missing.slice(0, 5).join(', ')}`);
      return {
        patch: args.orderedSkills ? { profile: { skillsReorder: args.orderedSkills } } : {},
        summary: `Tailored to the job description — ${bits.join(' · ') || 'profile already aligned'}`,
      };
    }
    default:
      return { patch: {}, summary: 'no-op' };
  }
}

// ---------- execution ----------

export class RevisionConflictError extends Error {
  constructor(expected, actual) {
    super(`revision conflict: client expected ${expected}, session is at ${actual}`);
    this.code = 'REVISION_CONFLICT';
    this.expected = expected;
    this.actual = actual;
  }
}

export class UnknownToolError extends Error {
  constructor(name) {
    super(`unknown tool: ${name}`);
    this.code = 'UNKNOWN_TOOL';
  }
}

export class ValidationError extends Error {
  constructor(toolName, issues) {
    super(`invalid arguments for ${toolName}: ${issues}`);
    this.code = 'VALIDATION_ERROR';
  }
}

/**
 * Execute a tool inside a session. Returns the forward patch the client should
 * apply, plus the new revision. Inverse bookkeeping stays server-side so
 * undo/redo never leaks across sessions.
 */
export function executeTool({ sessionId, profileId, expectedRevision, tool, args = {} }) {
  if (!sessionId || !profileId) {
    throw new ValidationError(tool ?? 'unknown', 'sessionId and profileId are required');
  }
  const def = toolByName.get(tool);
  if (!def) throw new UnknownToolError(tool);

  const session = getSession(sessionId, profileId);
  if (typeof expectedRevision === 'number' && expectedRevision !== session.revision) {
    throw new RevisionConflictError(expectedRevision, session.revision);
  }

  const parsed = def.schema.safeParse(args);
  if (!parsed.success) {
    throw new ValidationError(tool, parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
  }

  if (tool === 'undo_last_change') {
    const entry = session.undoStack.pop();
    if (!entry) return { revision: session.revision, patch: {}, inversePatch: {}, summary: 'Nothing to undo', noOp: true };
    session.redoStack.push(entry);
    session.revision += 1;
    return { revision: session.revision, patch: entry.inversePatch, inversePatch: entry.patch, summary: `Undid: ${entry.summary}` };
  }
  if (tool === 'redo_last_change') {
    const entry = session.redoStack.pop();
    if (!entry) return { revision: session.revision, patch: {}, inversePatch: {}, summary: 'Nothing to redo', noOp: true };
    session.undoStack.push(entry);
    session.revision += 1;
    return { revision: session.revision, patch: entry.patch, inversePatch: entry.inversePatch, summary: `Redid: ${entry.summary}` };
  }

  // read-only generation tools produce grounded text, never patches — they
  // must not enter the mutation machinery (no undo entries, no revision
  // advance, no redo clobbering).
  if (GENERATION_TOOLS.has(tool)) {
    const text = runGenerationTool(tool, args.profile ?? {}, args.message ?? args.focus ?? '');
    return { revision: session.revision, patch: {}, inversePatch: {}, summary: text ?? 'Nothing to draft', noOp: true };
  }

  const { patch, summary } = computePatch(tool, parsed.data);

  // Inverse patch: the server cannot know current values (client owns state),
  // so the client reports the affected current values in `args._current` when available.
  // When absent the inverse is a best-effort semantic undo marker the client resolves
  // against its own history stack — which is session-independent by design.
  const inversePatch = args._current && typeof args._current === 'object' ? structuredClone(args._current) : { clientHistoryUndo: true };
  delete parsed.data._current;

  session.undoStack.push({ tool, patch, inversePatch, summary });
  session.redoStack.length = 0;
  session.revision += 1;

  return { revision: session.revision, patch, inversePatch, summary };
}

// ---------- deterministic local command router (offline fallback) ----------

const COLOR_WORDS = {
  emerald: '#047857', green: '#047857', cobalt: '#0052CC', blue: '#0052CC', navy: '#1E3A8A',
  crimson: '#BE123C', red: '#BE123C', burgundy: '#881337', teal: '#0F766E', orange: '#C2410C',
  terracotta: '#C2410C', purple: '#7C3AED', violet: '#7C3AED', black: '#0F172A', slate: '#334155',
  gold: '#B45309', amber: '#B45309', pink: '#DB2777', indigo: '#4F46E5', royal: '#4F46E5',
};

/**
 * Deterministic offline command router — maps plain-English styling/layout
 * commands to tool calls without any LLM. Returns null when nothing matches
 * so callers can fall back to the model (or report no-understanding honestly).
 */
export function routeLocalCommand(message) {
  const m = message.toLowerCase();
  const calls = [];

  // colors
  for (const [word, hex] of Object.entries(COLOR_WORDS)) {
    if (new RegExp(`\\b${word}\\b`).test(m) && /colou?r|accent|theme/.test(m)) {
      calls.push({ tool: 'set_resume_theme', args: { accentColor: hex } });
      break;
    }
  }
  // fonts
  if (/serif/.test(m)) {
    const serif = /playfair/.test(m) ? 'Playfair Display' : 'Georgia';
    calls.push({ tool: 'set_resume_theme', args: { fontFamily: serif === 'Georgia' ? 'Georgia' : 'Source Serif 4', headingFontFamily: serif } });
  } else if (/sans[- ]serif|dm sans|modern font/.test(m)) {
    calls.push({ tool: 'set_resume_theme', args: { fontFamily: 'DM Sans', headingFontFamily: 'DM Sans' } });
  } else if (/monospace|mono font/.test(m)) {
    calls.push({ tool: 'set_resume_theme', args: { fontFamily: 'JetBrains Mono' } });
  }
  // layout
  if (/2[- ]column|two[- ]column/.test(m)) {
    calls.push({ tool: 'update_layout', args: { columns: 'two' } });
  } else if (/single[- ]column|one[- ]column|1[- ]column/.test(m)) {
    calls.push({ tool: 'update_layout', args: { columns: 'one' } });
  }
  // page fit — explicit page intent always fires, even when the summary is
  // mentioned ('fit to 1 page without touching my summary'). Only bare
  // 'tighten' yields to the summary pass: it belongs to content, not layout.
  // protection clauses invert meaning: in 'shorten my work history, not my
  // summary' or 'leave my summary alone', the summary is EXCLUDED — routing
  // on the bare keyword edits exactly what the user protected. Every
  // summary-targeting decision below derives from the unprotected remainder.
  const mUnprotected = m.replace(/(?:not|without\s+touching|leave|except|excluding|don'?t\s+touch)\s+(?:my\s+|the\s+)?summary\w*[^.,;]*?(?=\s+and\s+(?:make|tighten|shorten|rewrite|improve|polish|fit|emphasi[sz]e)|[.,;]|$)/gi, '');
  const summaryTargeted = /summary/.test(mUnprotected);
  const explicitPageIntent = /fit.*(one|1).*page|single[- ]page|too long|overflow|one page/.test(m) && !/analysis|analy[sz]e|audit|check|review/.test(m);
  // 'my summary is too long' is a content complaint, not a layout one —
  // when the summary is the subject and no layout words appear, resizing
  // the page would answer a question nobody asked
  const summaryIsTheSubject = summaryTargeted && !/page|fit|column|layout|margin/.test(m);
  // bare 'tighten' binds to content when content targets are present —
  // 'tighten my experience bullets' is an editorial request, not a layout one
  // layout words in protection clauses ('without changing spacing') are
  // constraints, not requests — strip them before testing layout intent
  const mLayoutUnprotected = m.replace(/(?:not|without\s+(?:changing|altering|touching)|leave|except)\s+(?:the\s+|my\s+|its\s+)?(?:spacing|margin|padding|gap|layout)\w*[^.,;]*?(?=\s+and\s+(?:make|tighten|shorten|rewrite|improve|polish|fit|adjust|reduce|increase)|[.,;]|$)/gi, '');
  // layout vocabulary overrides the binding: 'tighten spacing in my
  // experience section' mentions a section but asks about layout
  const layoutVocabulary = /spacing|margin|padding|gap|whitespace|white space/.test(mLayoutUnprotected);
  const contentTargeted = !layoutVocabulary && (summaryTargeted || /bullet|experience|highlight/.test(mUnprotected));
  // read-only verbs gate the whole mutation: 'check whether I need to tighten
  // spacing' is a question — answering it with a layout edit is a violation
  const leadsWithImperative = /^\s*(?:please\s+)?(?:tighten|make|fit|rewrite|shorten|polish|improve|fix|adjust|reduce|increase)\b/.test(m) && !/^(?:\s*(?:please\s+)?make\s+(?:a\s+)?(?:recommendation|suggestion)|\s*advise\b)/.test(m);
  const readOnlyIntent = !leadsWithImperative && /analysis|analy[sz]e|audit|whether|should i|do i need|^\s*(check|review)\s|\b(?:check|review|inspect)\b[^.,;]*\b(?:if|whether|need|should)\b/.test(m);
  if (!readOnlyIntent && !summaryIsTheSubject && (explicitPageIntent || (!contentTargeted && /tighten/.test(m)))) {
    calls.push({ tool: 'autofit_single_page', args: {} });
  }
  // bullets — suppressed for generative summary rewrites: 'improve my summary
  // to emphasize X' otherwise polishes experience bullets (which the user did
  // not ask for) while the fallback that could do the real work never runs
  const changeIntentTextEarly = m.replace(/(?:(?:keep(?:ing)?|retain(?:ing)?|maintain(?:ing)?|staying?)\s+(?:its\s+|the\s+|their\s+)?(?:focus|emphasis)|without\s+(?:changing|altering)\s+(?:what|how|the)\s+[^.,;]*?(?:emphasi[sz]e|focus)[^.,;]*?)[^.,;]*?(?=\s+and\s+(?:emphasi[sz]e|oriented|centered|highlight)|[.,;]|$)/gi, '');
  const generativeIntentForBullets = /emphasi[sz]e|focus(?:ing)?\s+on|oriented\s+toward|centered\s+on/.test(changeIntentTextEarly);
  const generativeSummaryRewrite = summaryTargeted && /emphasi[sz]e|focus(?:ing)?\s+on|oriented\s+toward|centered\s+on/.test(m.replace(/(?:(?:keep(?:ing)?|retain(?:ing)?|maintain(?:ing)?|staying?)\s+(?:its\s+|the\s+|their\s+)?(?:focus|emphasis)|without\s+(?:changing|altering)\s+(?:what|how|the)\s+[^.,;]*?(?:emphasi[sz]e|focus)[^.,;]*?)[^.,;]*?(?=\s+and\s+(?:emphasi[sz]e|oriented|centered|highlight)|[.,;]|$)/gi, ''));
  if (!generativeSummaryRewrite && !generativeIntentForBullets && /polish|improve|tighten.*bullet|bullet/.test(m) && !/tighten.*page/.test(m)) {
    if (/polish|improve|bullet/.test(m)) calls.push({ tool: 'polish_bullets_grounded', args: {} });
  }
  // photo
  if (/hide.*photo|remove.*photo|no photo/.test(m)) calls.push({ tool: 'toggle_ats_photo', args: { show: false } });
  else if (/show.*photo|add.*photo|with photo/.test(m)) calls.push({ tool: 'toggle_ats_photo', args: { show: true } });
  // undo/redo
  if (/^undo/.test(m.trim())) return [{ tool: 'undo_last_change', args: {} }];
  if (/^redo/.test(m.trim())) return [{ tool: 'redo_last_change', args: {} }];

  // summary tightening — deterministic editorial pass, never generative.
  // Emphasis/focus requests ('rewrite my summary to emphasize backend scale')
  // ask for content CREATION the deterministic pass structurally cannot do —
  // routing them here and reporting success is a lie. They fall through to
  // the model path, which either does the work honestly or fails honestly.
  // preservation clauses are not change requests: 'make it shorter, keeping
  // its focus on backend scale' asks ONLY for shortening — stripping those
  // clauses first keeps the offline edit available for them
  const changeIntentText = m.replace(/(?:(?:keep(?:ing)?|retain(?:ing)?|maintain(?:ing)?|staying?)\s+(?:its\s+|the\s+|their\s+)?(?:focus|emphasis)|without\s+(?:changing|altering)\s+(?:what|how|the)\s+[^.,;]*?(?:emphasi[sz]e|focus)[^.,;]*?)[^.,;]*?(?=\s+and\s+(?:emphasi[sz]e|oriented|centered|highlight)|[.,;]|$)/gi, '');
  const generativeIntent = /emphasi[sz]e|focus(?:ing)?\s+on|oriented\s+toward|centered\s+on/.test(changeIntentText);
  if (!generativeIntent && summaryTargeted && /punchier|tighten|improve|rewrite|shorten|shorter|concise/.test(m)) {
    calls.push({ tool: 'update_summary', args: { tighten: true } });
  }
  // generation + analysis workflows — grounded deterministically in verified
  // profile facts server-side; never routed through the mutation machinery
  if (/cover (letter|note)|cover letter/.test(m)) calls.push({ tool: 'generate_cover_note', args: {} });
  else if (/screening|(?:reply|respond|answer|get back) to (?:the |this |her |him |them )?recruiter|recruiter (?:messaged|reached out|wrote|asked|sent)/.test(m)) calls.push({ tool: 'draft_screening_reply', args: {} });
  else if (/interview/i.test(m) && /follow.?up|thank/.test(m)) calls.push({ tool: 'draft_followup_note', args: {} });
  else if (/follow.?up|nudge|no response|haven'?t heard|ghost(ed|ing)?/i.test(m) && /application|applied|submission|status/i.test(m)) calls.push({ tool: 'draft_application_followup', args: {} });
  else if (/recruiter|outreach/.test(m)) calls.push({ tool: 'draft_recruiter_outreach', args: {} });
  else if (/star|interview (prep|stories|questions)|prep.*interview/.test(m)) calls.push({ tool: 'generate_interview_prep', args: {} });
  else if (/offer|ctc|compensation|salary review|expected (ctc|salary)/.test(m)) calls.push({ tool: 'analyze_offer_ctc', args: {} });
  else if (/follow.?up/.test(m)) calls.push({ tool: 'draft_followup_note', args: {} });
  // jd tailoring — keyword alignment + honest gap report
  if (/tailor|skill gap|align.*(job|jd|role)|gap.*(role|job)/.test(m) && /\[attached job description\]/.test(m)) {
    calls.push({ tool: 'tailor_to_jd', args: {} });
  }

  return calls.length > 0 ? calls : null;
}
