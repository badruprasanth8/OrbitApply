/**
 * AI Editor workflow categories — the 5 specialized sub-tabs of the copilot.
 * The canonical example/chip registry lives in `docs/examples.json` — the
 * SAME data that powers the `/docs` interactive docs portal — so adding or
 * editing an example in one place updates both the in-app chips and the
 * documentation. Category ids mirror COPILOT_CATEGORIES in
 * server/mcp/resumeTools.mjs — a contract test pins all three sides together.
 *
 * The draft working copy, undo/redo stack, and Before/After slider are
 * deliberately NOT per-category: edits accumulate across tabs into the
 * single "Unsaved AI Draft" until the user explicitly saves.
 */
import registry from '../../docs/examples.json';

export type CopilotCategoryId = 'design' | 'content' | 'profile' | 'tailor' | 'interview';

export interface CopilotChip {
  /** chip label shown in the example strip / starter cards */
  label: string;
  /** prompt text used when the chip is activated */
  prompt: string;
  /** send: fire immediately · compose: drop into the composer for editing first */
  behavior: 'send' | 'compose';
  /** anchor of the matching docs-portal section for the Guide ↗ deep-link */
  guide: string;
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

interface RegistryCategory {
  label: string;
  focus: string;
  tools: string[];
  chips: { label: string; prompt: string; behavior: 'send' | 'compose'; guide: string }[];
}

const reg = registry as unknown as Record<CopilotCategoryId, RegistryCategory>;

export const COPILOT_CATEGORY_LIST: CopilotCategory[] = (
  ['design', 'content', 'profile', 'tailor', 'interview'] as CopilotCategoryId[]
).map((id) => ({ id, label: reg[id].label, focus: reg[id].focus, tools: reg[id].tools, chips: reg[id].chips }));

export const DEFAULT_CATEGORY: CopilotCategoryId = 'design';

export function getCategory(id: CopilotCategoryId): CopilotCategory {
  return COPILOT_CATEGORY_LIST.find((c) => c.id === id) ?? COPILOT_CATEGORY_LIST[0];
}
