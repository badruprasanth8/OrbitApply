// jd analysis + evidence-graph routes — extracted verbatim from
// server/index.mjs as part of the file-size decomposition (#160).
// pure moves, zero behavior change.

import { analyzeJdAgainstProfile, curateResumeFromGraph } from '../ai/jdCurator.mjs';
import { storeHumanInputAnswers } from '../workflows/humanInput.mjs';

export function registerAnalysisRoutes(app) {
app.post('/api/jd/analyze', async (req, res) => {
  try {
    const { jdText = '', jdUrl = '', profile = {} } = req.body || {};
    if (!jdText && !jdUrl) {
      res.status(400).json({ ok: false, error: 'Provide jdText or jdUrl' });
      return;
    }
    const analysis = await analyzeJdAgainstProfile({ jdText, jdUrl, profile });
    res.json({ ok: true, analysis });
  } catch (err) {
    res.status(500).json({ ok: false, error: String(err?.message || err) });
  }
});

app.post('/api/jd/curate-resume', async (req, res) => {
  try {
    const { jdText = '', jdUrl = '', profile = {}, jdAnalysis: providedAnalysis } = req.body || {};
    if (!profile || typeof profile !== 'object') {
      res.status(400).json({ ok: false, error: 'profile is required' });
      return;
    }
    const jdAnalysis = providedAnalysis || (await analyzeJdAgainstProfile({ jdText, jdUrl, profile }));
    const result = curateResumeFromGraph({ profile, jdAnalysis });
    res.json({ ok: true, result });
  } catch (err) {
    res.status(500).json({ ok: false, error: String(err?.message || err) });
  }
});

app.post('/api/graph/evidence', async (req, res) => {
  try {
    const answers = req.body?.answers;
    if (answers != null && !Array.isArray(answers)) {
      return res.status(400).json({ ok: false, error: 'answers must be an array of {question, answer} objects' });
    }
    const result = await storeHumanInputAnswers(req.body ?? {}, { source: 'graph-evidence-endpoint' });
    if (!result.ok) return res.status(400).json(result);
    res.json({
      ok: true,
      memoryKeys: result.memoryKeys,
      evidenceNotes: result.evidenceNotes,
      humanInputMemory: result.humanInputMemory,
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'evidence store failed' });
  }
});
}
