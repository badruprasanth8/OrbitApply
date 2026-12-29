// moved verbatim from server/index.mjs — file-size decomposition (#160).
// pure move, zero behavior change.

import { loadState, saveState } from '../state/workspace.mjs';

export function registerQaMemoryRoutes(app) {
// ---- ONNX screening Q&A memory bank (Gap-Closer 2) ----
app.post('/api/qa-memory/lookup', async (req, res) => {
  try {
    const question = String(req.body?.question ?? '').trim();
    if (!question) return res.status(400).json({ ok: false, error: 'question required' });
    const { lookupAnswer } = await import('../services/qaMemoryBank.mjs');
    const hit = await lookupAnswer(question);
    res.json({ ok: true, ...hit });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'qa lookup failed' });
  }
});

app.post('/api/qa-memory/save', async (req, res) => {
  try {
    const question = String(req.body?.question ?? '').trim();
    const answer = String(req.body?.answer ?? '').trim();
    if (!question || !answer) return res.status(400).json({ ok: false, error: 'question and answer required' });
    const { saveAnswer } = await import('../services/qaMemoryBank.mjs');
    const result = await saveAnswer(question, answer, { category: req.body?.category ?? null });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'qa save failed' });
  }
});

app.get('/api/qa-memory/bank', async (req, res) => {
  try {
    const { listMemory } = await import('../services/qaMemoryBank.mjs');
    const entries = await listMemory();
    res.json({ ok: true, count: entries.length, entries });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'qa bank list failed' });
  }
});

app.delete('/api/qa-memory/bank/:id', async (req, res) => {
  try {
    const { deleteMemoryEntry } = await import('../services/qaMemoryBank.mjs');
    res.json({ ok: true, ...(await deleteMemoryEntry(req.params.id)) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'qa delete failed' });
  }
});

// ---- Q&A memory bank stats (Gap-Closer 2) ----
app.get('/api/qa-memory', async (req, res) => {
  try {
    const state = loadState();
    const memory = {
      ...(state?.profile?.humanInputMemory ?? {}),
      ...((Array.isArray(state?.profiles) ? state.profiles[0]?.profile?.humanInputMemory : undefined) ?? {}),
    };
    const entries = Object.entries(memory).map(([key, value]) => ({ key, answer: typeof value === 'string' ? value : value?.answer ?? '', uses: value?.uses ?? 1, confidence: value?.confidence ?? 0.95 }));
    res.json({ ok: true, count: entries.length, entries });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'qa-memory failed' });
  }
});
}
