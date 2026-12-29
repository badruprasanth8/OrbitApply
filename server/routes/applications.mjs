// applications routes + persistApplication helper — moved verbatim from server/index.mjs
// file-size decomposition (#160). pure move, zero behavior change.

import { loadState, saveState } from '../state/workspace.mjs';
import { persistApplicationSnapshot, getApplicationSnapshot, insertApplicationSync } from '../state/store.mjs';

export function persistApplication({ job, profile, accountId, accountLabel, mode, tailoredCoverNote }) {
  const seed = `${job.id}|${accountId}`;
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  const confirmationCode = `ORB-${(hash % 46656).toString(36).toUpperCase().padStart(4, '0')}`;

  const application = {
    id: `app-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`,
    jobId: job.id,
    jobTitle: job.title,
    company: job.company || 'Unknown',
    source: job.source || 'Unknown',
    applyUrl: job.url || '',
    matchScore: job.matchScore ?? 0,
    accountId,
    accountLabel: accountLabel || accountId,
    mode: mode === 'desktop-assisted' ? 'desktop-assisted' : mode === 'manual' ? 'manual' : 'auto',
    status: 'submitted',
    appliedAt: new Date().toISOString(),
    confirmationCode,
    tailoredCoverNote: tailoredCoverNote || job.tailoredCoverNote || '',
  };

  const state = loadState();
  // duplicate guard: the same job applied through the same account within 7
  // days is almost always a retry, race, or double-click — silent dupe rows
  // corrupt the tracker and the funnel math. return the existing row with a
  // duplicate flag instead of writing a second one; past the window a
  // re-application is legitimate and writes fresh.
  const WEEK_MS = 7 * 24 * 3600 * 1000;
  const now = Date.now();
  const existingDupe = (state.applications || []).find((a) => (
    a && typeof a === 'object' && a.jobId === job.id && a.accountId === accountId
    && typeof a.appliedAt === 'string' && (now - new Date(a.appliedAt).getTime()) < WEEK_MS
  ));
  if (existingDupe) {
    return { ...existingDupe, duplicate: true };
  }
  state.applications = [...(state.applications || []), application];
  saveState(state);
  return application;
}


export function registerApplicationRoutes(app) {
  app.post('/api/applications/apply', (req, res) => {
    const { job, profile, accountId, accountLabel, mode, tailoredCoverNote } = req.body || {};
    if (!job || !job.id || !job.title) {
      return res.status(400).json({ ok: false, error: 'Missing or invalid job' });
    }
    if (!profile || !profile.fullName) {
      return res.status(400).json({ ok: false, error: 'Missing or invalid profile' });
    }
    if (!accountId) {
      return res.status(400).json({ ok: false, error: 'Missing accountId' });
    }
    const application = persistApplication({ job, profile, accountId, accountLabel, mode, tailoredCoverNote });
    // Typed-row write for parallel workers (blob save already projects rows, this is belt-and-braces).
    try { insertApplicationSync(application); } catch { /* non-fatal */ }
    res.json({ ok: true, application });
  });
  
  // -------------------------------------------------------------------------
  // Immutable application snapshots.
  // Subagent-DBOS: call POST /api/applications/:id/snapshot (or the store's
  // persistApplicationSnapshot(appRecord, artifacts) directly) when a durable
  // apply workflow reaches a terminal submitted/completed state.
  // -------------------------------------------------------------------------
  app.post('/api/applications/:id/snapshot', async (req, res) => {
    const { pdfBase64, coverLetter, confirmationCode } = req.body || {};
    try {
      const meta = await persistApplicationSnapshot(
        { id: req.params.id, confirmationCode },
        { pdfBase64, coverLetter, confirmationCode }
      );
      res.json({ ok: true, snapshot: meta });
    } catch (err) {
      const status = err?.code === 'quota-exceeded' ? 413 : /invalid application id|escapes the snapshot/.test(String(err?.message)) ? 400 : 500;
      res.status(status).json({ ok: false, error: err instanceof Error ? err.message : 'snapshot failed' });
    }
  });
  
  app.get('/api/applications/:id/snapshot', async (req, res) => {
    const meta = await getApplicationSnapshot(req.params.id);
    if (!meta) return res.status(404).json({ ok: false, error: 'snapshot_not_found' });
    res.json({ ok: true, snapshot: { ...meta, hasPdf: Boolean(meta.pdfPath) } });
  });
  
  app.get('/api/applications/:id/snapshot.pdf', async (req, res) => {
    const meta = await getApplicationSnapshot(req.params.id);
    if (!meta || !meta.pdfPath || !fs.existsSync(meta.pdfPath)) {
      return res.status(404).json({ ok: false, error: 'snapshot_pdf_not_found' });
    }
    res.type('application/pdf').send(fs.readFileSync(meta.pdfPath));
  });
}
