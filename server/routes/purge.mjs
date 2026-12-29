// moved verbatim from server/index.mjs — file-size decomposition (#160).
// pure move, zero behavior change.

import { loadState, saveState } from '../state/workspace.mjs';

import { emitEvent } from '../services/eventBus.mjs';

export function registerPurgeRoutes(app) {
// ---- Self-service purge controls. Confirmation-guarded in the UI; these
// endpoints are deliberately narrow so a mistaken click can never touch real
// profile data, real applications, or saved screening answers. ----

// Purge test & sandbox artifacts ONLY: temp-inbox credentials, sandbox
// application rows (test-ats/example.com/localhost targets), cached sandbox
// tailored PDFs. Real user data is structurally untouchable here.
app.post('/api/system/purge-sandbox', async (req, res) => {
  try {
    // destructive actions require an explicit confirmation token — the UI's
    // window.confirm is client-side only and a bare API call must never suffice
    if (req.body?.confirm !== 'PURGE') {
      return res.status(409).json({ ok: false, error: 'confirmation required — POST { confirm: "PURGE" } to proceed', requiresConfirmation: true });
    }
    const { purgeSandboxCredentials } = await import('../state/vault.mjs');
    const credResult = await purgeSandboxCredentials();
    const state = loadState();
    const before = (state.applications ?? []).length;
    const isSandbox = (a) => {
      const url = String(a?.applyUrl ?? '');
      return url.includes('/api/test-ats') || /\bexample\.(com|org|net)\b/.test(url) || url.includes('localhost') || url.includes('127.0.0.1');
    };
    state.applications = (state.applications ?? []).filter((a) => !isSandbox(a));
    const purgedApps = before - state.applications.length;
    saveState(state);
    emitEvent('SANDBOX_PURGED', { credentials: credResult.purged, applications: purgedApps });
    res.json({ ok: true, credentialsPurged: credResult.purged, applicationsPurged: purgedApps });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'purge failed' });
  }
});

// Clear ALL application history + cached tailored PDFs. Profiles, answers,
// and credentials survive — this is the fresh-start button.
app.post('/api/system/purge-applications', async (req, res) => {
  try {
    if (req.body?.confirm !== 'PURGE') {
      return res.status(409).json({ ok: false, error: 'confirmation required — POST { confirm: "PURGE" } to proceed', requiresConfirmation: true });
    }
    const state = loadState();
    const count = (state.applications ?? []).length;
    state.applications = [];
    saveState(state);
    let pdfsPurged = 0;
    try {
      const dir = path.join(DATA_DIR, 'tailored');
      if (fs.existsSync(dir)) {
        for (const f of fs.readdirSync(dir)) {
          if (f.endsWith('.pdf')) { fs.unlinkSync(path.join(dir, f)); pdfsPurged++; }
        }
      }
    } catch { /* best-effort */ }
    // Snapshot artifacts are part of application history too — without this
    // the per-workspace snapshot storage ceiling stays consumed forever and
    // users can't save new snapshots even after clearing everything.
    let snapshotsPurged = 0;
    try {
      const { purgeApplicationSnapshots } = await import('../state/store.mjs');
      snapshotsPurged = await purgeApplicationSnapshots();
    } catch { /* best-effort — rows/files may not exist */ }
    emitEvent('APPLICATIONS_PURGED', { count });
    res.json({ ok: true, applicationsPurged: count, pdfsPurged, snapshotsPurged });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'purge failed' });
  }
});
}
