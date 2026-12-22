// Human-input answer memory. Answers collected during an unmapped-question
// pause become durable evidence on the workspace profile and are reused by the
// semantic form mapper on later applications.

import { loadWorkspaceState, saveWorkspaceState } from '../state/store.mjs';
import { normalizeQuestionLabel } from '../ai/formIntelligence.mjs';

function normalizeAnswerRows(input) {
  if (!input) return [];
  const rows = Array.isArray(input) ? input : input.answers ?? [input];
  return rows
    .map((row) => ({
      fieldId: row?.fieldId ?? row?.id ?? '',
      label: row?.label ?? row?.question ?? row?.questionLabel ?? '',
      answer: row?.answer ?? row?.value ?? '',
    }))
    .filter((row) => String(row.answer).trim().length > 0);
}

function memoryValue(answer, meta) {
  return {
    answer: String(answer),
    fieldId: meta.fieldId ?? '',
    label: meta.label ?? '',
    updatedAt: new Date().toISOString(),
    source: meta.source ?? 'human-input',
  };
}

/**
 * Store human answers in workspace state under profile.humanInputMemory, keyed
 * by normalized question label. Also mirrors into the active named profile
 * used by the current UI workspace when present.
 */
export async function storeHumanInputAnswers(input, { challenge, source = 'human-input' } = {}) {
  let rows = normalizeAnswerRows(input);
  const questions = challenge?.questions ?? [];
  rows = rows.map((row) => {
    const q = questions.find((item) => item.fieldId === row.fieldId);
    return { ...row, label: row.label || q?.label || row.fieldId };
  });
  if (rows.length === 0) return { ok: false, error: 'answers_required', memoryKeys: [], evidenceNotes: [] };

  const state = (await loadWorkspaceState()) ?? {};
  const profile = { ...(state.profile ?? {}) };
  const memory = { ...(profile.humanInputMemory ?? {}) };
  const evidenceNotes = Array.isArray(profile.evidenceNotes) ? [...profile.evidenceNotes] : [];
  const memoryKeys = [];

  for (const row of rows) {
    const key = normalizeQuestionLabel(row.label || row.fieldId);
    if (!key) continue;
    memory[key] = memoryValue(row.answer, { ...row, source });
    memoryKeys.push(key);
    evidenceNotes.push({
      type: 'human-input-answer',
      questionLabel: row.label || row.fieldId,
      normalizedLabel: key,
      fieldId: row.fieldId ?? '',
      answer: String(row.answer),
      source,
      createdAt: new Date().toISOString(),
    });
  }

  profile.humanInputMemory = memory;
  profile.evidenceNotes = evidenceNotes;
  state.profile = profile;

  if (Array.isArray(state.profiles) && state.profiles.length > 0) {
    const activeId = state.activeProfileId ?? state.profiles[0]?.id;
    state.profiles = state.profiles.map((p) => {
      if (!p || p.id !== activeId) return p;
      return {
        ...p,
        humanInputMemory: { ...(p.humanInputMemory ?? {}), ...memory },
        evidenceNotes: [...(Array.isArray(p.evidenceNotes) ? p.evidenceNotes : []), ...evidenceNotes.slice(-rows.length)],
      };
    });
  }

  await saveWorkspaceState(state);
  return { ok: true, memoryKeys, evidenceNotes: evidenceNotes.slice(-rows.length), humanInputMemory: memory };
}

export { normalizeAnswerRows };
